import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { perIpLimit } from '../../lib/rate-limit.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { IsraeliPhoneSchema } from '../auth/schemas.js';
import { SpeciesSchema } from '../pets/schemas.js';
import { Money } from '../rewards/schemas.js';
import { createStoreService } from './service.js';

const CategorySchema = z
  .enum(['FOOD', 'TREATS', 'TOYS', 'HEALTH', 'GROOMING', 'ACCESSORIES', 'BEDS'])
  .meta({ id: 'ProductCategory' });

const ProductSchema = z
  .object({
    id: z.uuid(),
    sku: z.string(),
    name: z.string().meta({ description: 'In the request language, falling back to Hebrew' }),
    description: z.string(),
    dir: z.enum(['rtl', 'ltr']),
    category: CategorySchema,
    species: z.array(SpeciesSchema).meta({ description: 'Empty: suits every pet' }),
    price: Money.meta({ description: 'Including VAT' }),
    inStock: z.boolean(),
    stock: z.number().int().meta({ description: 'Available, capped at 20' }),
  })
  .meta({ id: 'Product' });

const ShippingSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    phone: IsraeliPhoneSchema,
    street: z.string().trim().min(2).max(120),
    city: z.string().trim().min(2).max(60),
    notes: z.string().trim().max(300).optional(),
  })
  .meta({ id: 'ShippingAddress' });

const OrderSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(['PENDING_PAYMENT', 'PAID', 'CANCELLED']),
    items: z.array(z.object({ productId: z.uuid(), name: z.string(), unitPrice: Money, quantity: z.number().int() })),
    subtotal: Money,
    shippingFee: Money,
    total: Money,
    vatIncluded: Money,
    shipping: ShippingSchema,
    createdAt: Timestamp,
    paidAt: Timestamp.nullable(),
  })
  .meta({ id: 'StoreOrder' });

export function registerStoreRoutes(api: ApiRouter, deps: Deps) {
  const store = createStoreService(deps);
  const tags = ['store'];
  const orderLimiter = perIpLimit(deps, 'store-orders', 10);
  const Params = z.object({ orderId: z.uuid() });

  api.route({
    method: 'get',
    path: '/v1/store/products',
    tags,
    summary: 'Products, by pet and by category',
    description: '`species` also includes products that suit every pet. `q` searches the names in all languages.',
    auth: 'public',
    query: z.object({
      species: SpeciesSchema.optional(),
      category: CategorySchema.optional(),
      q: z.string().trim().min(1).max(60).optional(),
    }),
    status: 200,
    response: z.object({
      items: z.array(ProductSchema),
      freeShippingFrom: Money,
      shippingFee: Money,
      testMode: z.boolean().meta({ description: 'Payments are simulated (demo server)' }),
    }),
    handler: ({ query, req }) => store.products(query, req.ctx.locale),
  });

  api.route({
    method: 'get',
    path: '/v1/store/products/:productId',
    tags,
    summary: 'One product',
    auth: 'public',
    params: z.object({ productId: z.uuid() }),
    status: 200,
    response: ProductSchema,
    errors: [404],
    handler: ({ params, req }) => store.product(params.productId, req.ctx.locale),
  });

  api.route({
    method: 'post',
    path: '/v1/store/orders',
    tags,
    summary: 'Place an order',
    description:
      'Reserves stock and creates a payment. Prices include 18% VAT; shipping is free from ₪199, otherwise ₪29.90. ' +
      'In test mode (no real payment provider), complete it with `/test-pay`.',
    auth: 'user',
    body: z
      .object({
        items: z
          .array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(20) }))
          .min(1)
          .max(30),
        shipping: ShippingSchema,
      })
      .meta({ id: 'PlaceOrderRequest' }),
    status: 201,
    response: z.object({
      order: OrderSchema,
      clientSecret: z.string().meta({ description: 'For the payment sheet' }),
      testMode: z.boolean(),
    }),
    errors: [400, 409],
    middleware: [orderLimiter],
    handler: ({ actor, body, req }) => store.placeOrder(actor, body, req.ctx.locale),
  });

  api.route({
    method: 'get',
    path: '/v1/me/orders',
    tags,
    summary: 'My orders, newest first',
    auth: 'user',
    status: 200,
    response: z.object({ items: z.array(OrderSchema) }),
    handler: ({ actor, req }) => store.orders(actor, req.ctx.locale),
  });

  api.route({
    method: 'get',
    path: '/v1/store/orders/:orderId',
    tags,
    summary: 'One of my orders',
    auth: 'user',
    params: Params,
    status: 200,
    response: OrderSchema,
    errors: [404],
    handler: ({ actor, params, req }) => store.order(actor, params.orderId, req.ctx.locale),
  });

  api.route({
    method: 'post',
    path: '/v1/store/orders/:orderId/test-pay',
    tags,
    summary: 'Complete the payment without a card (test mode only)',
    description: 'Not found unless the server runs without a real payment provider.',
    auth: 'user',
    params: Params,
    status: 200,
    response: OrderSchema,
    errors: [404, 409],
    handler: ({ actor, params, req }) => store.testPay(actor, params.orderId, req.ctx.locale),
  });

  api.route({
    method: 'post',
    path: '/v1/store/orders/:orderId/cancel',
    tags,
    summary: 'Cancel an unpaid order',
    auth: 'user',
    params: Params,
    status: 200,
    response: OrderSchema,
    errors: [404, 409],
    handler: ({ actor, params, req }) => store.cancel(actor, params.orderId, req.ctx.locale),
  });
}
