import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ProductCategory, Species } from '../../generated/prisma/enums.js';
import { AppError, notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import { pickText, type Locale, type LocalizedText } from '../../lib/i18n/index.js';
import type { Actor } from '../../middleware/authenticate.js';

/** Orders at or above this subtotal ship free. */
export const FREE_SHIPPING_FROM_AGOROT = 19_900;
export const SHIPPING_AGOROT = 2_990;
/** Israeli VAT, included in every price. */
const VAT_RATE = 0.18;

type Tx = Prisma.TransactionClient;
const ils = (amountAgorot: number) => ({ amountAgorot, currency: 'ILS' as const });

export interface Shipping {
  name: string;
  phone: string;
  street: string;
  city: string;
  notes?: string | undefined;
}

type ProductRow = {
  id: string;
  sku: string;
  name: unknown;
  description: unknown;
  category: ProductCategory;
  species: Species[];
  priceAgorot: number;
  stock: number;
};

const productDto = (p: ProductRow, locale: Locale) => {
  const name = pickText(p.name as LocalizedText, locale);
  return {
    id: p.id,
    sku: p.sku,
    name: name.value,
    description: pickText(p.description as LocalizedText, locale).value,
    dir: name.dir,
    category: p.category,
    species: p.species,
    price: ils(p.priceAgorot),
    inStock: p.stock > 0,
    stock: Math.min(p.stock, 20),
  };
};

const orderInclude = { items: { orderBy: { id: 'asc' } } } satisfies Prisma.StoreOrderInclude;
type OrderRow = Prisma.StoreOrderGetPayload<{ include: typeof orderInclude }>;

const orderDto = (o: OrderRow, locale: Locale) => ({
  id: o.id,
  status: o.status,
  items: o.items.map((i) => ({
    productId: i.productId,
    name: pickText(i.name as LocalizedText, locale).value,
    unitPrice: ils(i.unitPriceAgorot),
    quantity: i.quantity,
  })),
  subtotal: ils(o.subtotalAgorot),
  shippingFee: ils(o.shippingAgorot),
  total: ils(o.totalAgorot),
  vatIncluded: ils(o.vatAgorot),
  shipping: o.shipping as unknown as Shipping,
  createdAt: o.createdAt.toISOString(),
  paidAt: o.paidAt?.toISOString() ?? null,
});

/** Marks a store order paid once its payment succeeds. Idempotent. */
export async function markStoreOrderPaid(db: Deps['db'] | Tx, paymentId: string): Promise<boolean> {
  const res = await db.storeOrder.updateMany({
    where: { paymentId, status: 'PENDING_PAYMENT' },
    data: { status: 'PAID', paidAt: new Date() },
  });
  return res.count > 0;
}

/**
 * A small pet shop: products filtered by pet and by category, orders with
 * shipping, paid through the same payments provider as rewards. Stock is
 * reserved when the order is placed and returned if it's cancelled.
 */
export function createStoreService({ db, payments, logger }: Pick<Deps, 'db' | 'payments' | 'logger'>) {
  async function loadOrder(actor: Actor, id: string) {
    const o = await db.storeOrder.findUnique({ where: { id }, include: orderInclude });
    if (!o || o.userId !== actor.id) throw notFound();
    return o;
  }

  return {
    testMode: payments.name === 'fake',

    async products(
      q: { species?: Species | undefined; category?: ProductCategory | undefined; q?: string | undefined },
      locale: Locale,
    ) {
      const rows = await db.product.findMany({
        where: {
          active: true,
          ...(q.category ? { category: q.category } : {}),
          ...(q.species ? { OR: [{ species: { has: q.species } }, { species: { isEmpty: true } }] } : {}),
        },
        orderBy: [{ category: 'asc' }, { priceAgorot: 'asc' }],
      });
      const needle = q.q?.toLocaleLowerCase();
      const items = rows
        .filter(
          (p) => !needle || Object.values(p.name as LocalizedText).some((n) => n?.toLocaleLowerCase().includes(needle)),
        )
        .map((p) => productDto(p, locale));
      return {
        items,
        freeShippingFrom: ils(FREE_SHIPPING_FROM_AGOROT),
        shippingFee: ils(SHIPPING_AGOROT),
        testMode: payments.name === 'fake',
      };
    },

    async product(id: string, locale: Locale) {
      const p = await db.product.findUnique({ where: { id } });
      if (!p || !p.active) throw notFound();
      return productDto(p, locale);
    },

    async placeOrder(
      actor: Actor,
      body: { items: { productId: string; quantity: number }[]; shipping: Shipping },
      locale: Locale,
    ) {
      // Merge repeated lines for the same product.
      const wanted = new Map<string, number>();
      for (const i of body.items) wanted.set(i.productId, (wanted.get(i.productId) ?? 0) + i.quantity);
      const id = newId();
      const order = await db.$transaction(async (tx) => {
        const products = await tx.product.findMany({ where: { id: { in: [...wanted.keys()] }, active: true } });
        if (products.length !== wanted.size)
          throw new AppError(400, 'validation_failed', 'One of the products is not available');
        let subtotal = 0;
        for (const p of products) {
          const qty = wanted.get(p.id)!;
          if (qty > 20) throw new AppError(400, 'validation_failed', 'At most 20 of each product');
          // Reserve stock; fails if someone else took the last ones.
          const taken = await tx.product.updateMany({
            where: { id: p.id, stock: { gte: qty } },
            data: { stock: { decrement: qty } },
          });
          if (!taken.count) throw new AppError(409, 'out_of_stock');
          subtotal += p.priceAgorot * qty;
        }
        const shipping = subtotal >= FREE_SHIPPING_FROM_AGOROT ? 0 : SHIPPING_AGOROT;
        const total = subtotal + shipping;
        return tx.storeOrder.create({
          data: {
            id,
            userId: actor.id,
            subtotalAgorot: subtotal,
            shippingAgorot: shipping,
            totalAgorot: total,
            vatAgorot: Math.round((total * VAT_RATE) / (1 + VAT_RATE)),
            shipping: JSON.parse(JSON.stringify(body.shipping)),
            items: {
              create: products.map((p) => ({
                id: newId(),
                productId: p.id,
                name: p.name as Prisma.InputJsonValue,
                unitPriceAgorot: p.priceAgorot,
                quantity: wanted.get(p.id)!,
              })),
            },
          },
          include: orderInclude,
        });
      });
      const payment = await payments.createPayment({
        amountAgorot: order.totalAgorot,
        currency: 'ILS',
        description: `PetAuto store order ${id.slice(-8)}`,
        metadata: { kind: 'store_order', orderId: id, userId: actor.id },
        idempotencyKey: `store-order-${id}`,
      });
      const withPayment = await db.storeOrder.update({
        where: { id },
        data: { paymentId: payment.paymentId },
        include: orderInclude,
      });
      return {
        order: orderDto(withPayment, locale),
        clientSecret: payment.clientSecret,
        testMode: payments.name === 'fake',
      };
    },

    async orders(actor: Actor, locale: Locale) {
      const rows = await db.storeOrder.findMany({
        where: { userId: actor.id },
        orderBy: { createdAt: 'desc' },
        include: orderInclude,
        take: 50,
      });
      return { items: rows.map((o) => orderDto(o, locale)) };
    },

    async order(actor: Actor, id: string, locale: Locale) {
      return orderDto(await loadOrder(actor, id), locale);
    },

    /** Demo only: completes the payment without a card when no real provider is configured. */
    async testPay(actor: Actor, id: string, locale: Locale) {
      if (payments.name !== 'fake') throw notFound();
      const o = await loadOrder(actor, id);
      if (o.status !== 'PENDING_PAYMENT' || !o.paymentId)
        throw new AppError(409, 'conflict', 'The order is not awaiting payment');
      await markStoreOrderPaid(db, o.paymentId);
      return orderDto(await loadOrder(actor, id), locale);
    },

    async cancel(actor: Actor, id: string, locale: Locale) {
      const o = await loadOrder(actor, id);
      if (o.status !== 'PENDING_PAYMENT')
        throw new AppError(409, 'conflict', 'Only unpaid orders can be cancelled here');
      const done = await db.$transaction(async (tx) => {
        const res = await tx.storeOrder.updateMany({
          where: { id, status: 'PENDING_PAYMENT' },
          data: { status: 'CANCELLED' },
        });
        if (!res.count) return false;
        for (const i of o.items)
          await tx.product.update({ where: { id: i.productId }, data: { stock: { increment: i.quantity } } });
        return true;
      });
      if (done && o.paymentId)
        await payments
          .cancelPayment({ paymentId: o.paymentId })
          .catch((err) => logger.warn({ err, orderId: id }, 'could not cancel payment'));
      return orderDto(await loadOrder(actor, id), locale);
    },
  };
}
