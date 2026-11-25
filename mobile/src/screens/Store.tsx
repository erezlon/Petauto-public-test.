import { useState, useSyncExternalStore, type FormEvent } from 'react';
import {
  api,
  type Money,
  type Product,
  type ProductCategory,
  type Shipping,
  type Species,
  type StoreOrder,
} from '../api';
import { useApp } from '../ctx';
import { Icon, type IconName } from '../icons';
import { fmt } from '../i18nExtra';
import { Empty, ErrorBox, Field, formatDate, Loading, money, Notice, SectionTitle, useAction, useLoad } from '../ui';

const CATEGORIES: { id: ProductCategory; icon: IconName; tint: string }[] = [
  { id: 'FOOD', icon: 'bowl', tint: '#fff1dc' },
  { id: 'TREATS', icon: 'bone', tint: '#fde8e4' },
  { id: 'TOYS', icon: 'ball', tint: '#e6f4ea' },
  { id: 'HEALTH', icon: 'pill', tint: '#e3f0fb' },
  { id: 'GROOMING', icon: 'scissors', tint: '#f1e9fb' },
  { id: 'ACCESSORIES', icon: 'tag', tint: '#e8f3f5' },
  { id: 'BEDS', icon: 'bed', tint: '#f6efe6' },
];
const catOf = (id: ProductCategory) => CATEGORIES.find((c) => c.id === id)!;
const SPECIES: Species[] = ['DOG', 'CAT', 'RABBIT', 'BIRD', 'RODENT', 'REPTILE'];
const FREE_SHIPPING_FROM = 19_900;
const SHIPPING_FEE = 2_990;
const ils = (amountAgorot: number): Money => ({ amountAgorot, currency: 'ILS' });

// ---- Cart: kept for the session, shared by every store page ----
interface Line {
  product: Product;
  qty: number;
}
let cart: Line[] = [];
/** Whether the server simulates payments; learned from the product list. */
let testMode = false;
const listeners = new Set<() => void>();
const cartStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => cart,
  set(next: Line[]) {
    cart = next.filter((l) => l.qty > 0);
    listeners.forEach((fn) => fn());
  },
  add(p: Product, delta: number) {
    const cur = cart.find((l) => l.product.id === p.id);
    const qty = Math.max(0, Math.min((cur?.qty ?? 0) + delta, Math.min(20, p.stock)));
    cartStore.set(cur ? cart.map((l) => (l.product.id === p.id ? { ...l, qty } : l)) : [...cart, { product: p, qty }]);
  },
};
const useCart = () => useSyncExternalStore(cartStore.subscribe, cartStore.get);
const subtotalOf = (lines: Line[]) => lines.reduce((n, l) => n + l.product.price.amountAgorot * l.qty, 0);
const countOf = (lines: Line[]) => lines.reduce((n, l) => n + l.qty, 0);

/** The shop: filter by pet and category, a product grid and a cart bar. */
export function Store() {
  const { t, locale, pet, push, me } = useApp();
  const [species, setSpecies] = useState<Species | null>(pet?.species ?? null);
  const [category, setCategory] = useState<ProductCategory | null>(null);
  const [q, setQ] = useState('');
  const lines = useCart();
  const list = useLoad(
    () => api.products({ ...(species ? { species } : {}), ...(category ? { category } : {}) }),
    [species, category],
  );
  if (list.data) testMode = list.data.testMode;
  const needle = q.trim().toLocaleLowerCase();
  const products = list.data?.items.filter((p) => !needle || p.name.toLocaleLowerCase().includes(needle));

  return (
    <div className={lines.length ? 'pad with-cart-bar' : 'pad'}>
      <div className="store-head">
        <input
          className="search-input"
          type="search"
          dir="auto"
          placeholder={t.searchProducts}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          className="icon-btn outline"
          onClick={() => push({ title: t.myOrders, render: () => <Orders /> })}
          aria-label={t.myOrders}
        >
          <Icon name="bag" />
        </button>
      </div>

      <div className="chips scroll-x">
        <button className={species === null ? 'chip active' : 'chip'} onClick={() => setSpecies(null)}>
          {t.allPets}
        </button>
        {SPECIES.map((s) => (
          <button key={s} className={species === s ? 'chip active' : 'chip'} onClick={() => setSpecies(s)}>
            {t[s]}
          </button>
        ))}
      </div>

      <div className="cat-strip scroll-x">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            className={category === c.id ? 'cat-btn active' : 'cat-btn'}
            onClick={() => setCategory(category === c.id ? null : c.id)}
          >
            <span className="cat-ico" style={{ background: c.tint }}>
              <Icon name={c.icon} size={22} />
            </span>
            <span>{t.categories[c.id]}</span>
          </button>
        ))}
      </div>

      {me?.country && me.country !== 'IL' && <p className="notice small">{t.shipsIsraelOnly}</p>}
      <p className="ship-note small">
        <Icon name="bag" size={14} /> {fmt(t.freeShippingFrom, { amount: money(ils(FREE_SHIPPING_FROM), locale) })}
      </p>

      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      {products?.length === 0 && <Empty icon="bag" text={t.noProducts} />}
      <div className="product-grid">
        {products?.map((p) => (
          <ProductCard key={p.id} p={p} qty={lines.find((l) => l.product.id === p.id)?.qty ?? 0} />
        ))}
      </div>

      {lines.length > 0 && (
        <button className="cart-bar" onClick={() => push({ title: t.cart, render: () => <Cart /> })}>
          <span className="cart-count">{countOf(lines)}</span>
          <span>{t.cart}</span>
          <strong>{money(ils(subtotalOf(lines)), locale)}</strong>
        </button>
      )}
    </div>
  );
}

function ProductCard({ p, qty }: { p: Product; qty: number }) {
  const { t, locale } = useApp();
  const c = catOf(p.category);
  return (
    <div className="card product">
      <div className="product-art" style={{ background: c.tint }}>
        <Icon name={c.icon} size={40} />
      </div>
      <div className="product-body">
        <strong className="product-name" dir={p.dir}>
          {p.name}
        </strong>
        <span className="muted tiny" dir="auto">
          {p.description}
        </span>
        <span className="muted tiny">{p.species.length ? p.species.map((s) => t[s]).join(' · ') : t.suitsAll}</span>
        <div className="product-foot">
          <strong>{money(p.price, locale)}</strong>
          {!p.inStock ? (
            <span className="muted tiny">{t.outOfStock}</span>
          ) : qty === 0 ? (
            <button className="btn small primary" onClick={() => cartStore.add(p, 1)}>
              <Icon name="plus" size={16} /> {t.addToCart}
            </button>
          ) : (
            <Stepper qty={qty} onChange={(d) => cartStore.add(p, d)} max={Math.min(20, p.stock)} />
          )}
        </div>
        {p.inStock && p.stock <= 5 && <span className="warn-text tiny">{fmt(t.onlyLeft, { n: p.stock })}</span>}
      </div>
    </div>
  );
}

function Stepper({ qty, onChange, max }: { qty: number; onChange: (delta: number) => void; max: number }) {
  return (
    <span className="stepper">
      <button onClick={() => onChange(-1)} aria-label="-">
        <Icon name={qty === 1 ? 'trash' : 'minus'} size={16} />
      </button>
      <span>{qty}</span>
      <button onClick={() => onChange(1)} disabled={qty >= max} aria-label="+">
        <Icon name="plus" size={16} />
      </button>
    </span>
  );
}

function Totals({
  subtotal,
  shipping,
  total,
  vat,
}: {
  subtotal: number;
  shipping: number;
  total: number;
  vat?: number;
}) {
  const { t, locale } = useApp();
  return (
    <div className="totals">
      <div>
        <span>{t.subtotal}</span>
        <span>{money(ils(subtotal), locale)}</span>
      </div>
      <div>
        <span>{t.shippingFee}</span>
        <span>{shipping ? money(ils(shipping), locale) : t.free}</span>
      </div>
      <div className="grand">
        <span>{t.total}</span>
        <span>{money(ils(total), locale)}</span>
      </div>
      {vat !== undefined && <p className="muted tiny">{fmt(t.vatIncluded, { amount: money(ils(vat), locale) })}</p>}
    </div>
  );
}

function Cart() {
  const { t, locale, push } = useApp();
  const lines = useCart();
  const subtotal = subtotalOf(lines);
  const shipping = subtotal >= FREE_SHIPPING_FROM || subtotal === 0 ? 0 : SHIPPING_FEE;
  if (!lines.length) return <Empty icon="cart" text={t.cartEmpty} />;
  return (
    <div className="pad">
      <div className="card list-card">
        {lines.map(({ product: p, qty }) => (
          <div key={p.id} className="cart-line">
            <span className="cat-ico" style={{ background: catOf(p.category).tint }}>
              <Icon name={catOf(p.category).icon} size={20} />
            </span>
            <span className="row-text">
              <span className="row-title" dir={p.dir}>
                {p.name}
              </span>
              <span className="row-sub">{money(p.price, locale)}</span>
            </span>
            <Stepper qty={qty} onChange={(d) => cartStore.add(p, d)} max={Math.min(20, p.stock)} />
          </div>
        ))}
      </div>
      {subtotal < FREE_SHIPPING_FROM && (
        <div className="free-ship">
          <div className="bar">
            <span style={{ width: `${Math.round((subtotal / FREE_SHIPPING_FROM) * 100)}%` }} />
          </div>
          <span className="small">
            {fmt(t.addForFreeShipping, { amount: money(ils(FREE_SHIPPING_FROM - subtotal), locale) })}
          </span>
        </div>
      )}
      <Totals subtotal={subtotal} shipping={shipping} total={subtotal + shipping} />
      <button className="btn primary block" onClick={() => push({ title: t.checkout, render: () => <Checkout /> })}>
        {t.checkout}
      </button>
    </div>
  );
}

function Checkout() {
  const { t, me, push } = useApp();
  const lines = useCart();
  const [form, setForm] = useState<Shipping>({
    name: me ? `${me.firstName} ${me.lastName}` : '',
    phone: me?.phone ?? '',
    street: '',
    city: '',
    notes: '',
  });
  const action = useAction();
  const set = (k: keyof Shipping) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await action.run(() =>
      api.placeOrder(
        lines.map((l) => ({ productId: l.product.id, quantity: l.qty })),
        { ...form, ...(form.notes?.trim() ? {} : { notes: undefined }) },
      ),
    );
    if (res) {
      cartStore.set([]);
      push({ title: t.checkout, render: () => <Payment initial={res.order} testMode={res.testMode} /> });
    }
  }

  if (!lines.length) return <Empty icon="cart" text={t.cartEmpty} />;
  return (
    <form className="pad form" onSubmit={submit}>
      <SectionTitle>{t.shippingAddress}</SectionTitle>
      <Field label={t.fullName}>
        <input
          dir="auto"
          required
          minLength={2}
          maxLength={80}
          autoComplete="name"
          value={form.name}
          onChange={set('name')}
        />
      </Field>
      <Field label={t.phoneRequired} hint={t.phoneIntlHint}>
        <input type="tel" dir="ltr" required autoComplete="tel" value={form.phone} onChange={set('phone')} />
      </Field>
      <Field label={t.street}>
        <input
          dir="auto"
          required
          minLength={2}
          maxLength={120}
          autoComplete="street-address"
          value={form.street}
          onChange={set('street')}
        />
      </Field>
      <Field label={t.city}>
        <input
          dir="auto"
          required
          minLength={2}
          maxLength={60}
          autoComplete="address-level2"
          value={form.city}
          onChange={set('city')}
        />
      </Field>
      <Field label={t.deliveryNotes}>
        <input dir="auto" maxLength={300} value={form.notes} onChange={set('notes')} />
      </Field>
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy}>
        {action.busy ? t.loading : t.placeOrder}
      </button>
    </form>
  );
}

function Payment({ initial, testMode }: { initial: StoreOrder; testMode: boolean }) {
  const { t, locale, setTab } = useApp();
  const [order, setOrder] = useState(initial);
  const action = useAction();
  const pay = async () => {
    const o = await action.run(() => api.testPay(order.id));
    if (o) setOrder(o);
  };
  return (
    <div className="pad">
      {order.status === 'PAID' ? (
        <div className="card success-card">
          <span className="success-ico">
            <Icon name="check" size={32} />
          </span>
          <p>{t.orderPaid}</p>
          <button className="btn primary" onClick={() => setTab('store')}>
            {t.done}
          </button>
        </div>
      ) : (
        <>
          <OrderSummary order={order} />
          {testMode ? (
            <>
              <p className="notice small">{t.testPaymentHint}</p>
              <ErrorBox error={action.error} />
              <button className="btn primary block" disabled={action.busy} onClick={() => void pay()}>
                <Icon name="card" size={18} /> {fmt(t.payNow, { amount: money(order.total, locale) })}
              </button>
            </>
          ) : (
            <>
              <Notice tone="warn" icon="info">
                {t.payOnlineUnavailableOrder}
              </Notice>
              <button className="btn primary block" onClick={() => setTab('store')}>
                {t.done}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function OrderSummary({ order: o }: { order: StoreOrder }) {
  const { t, locale } = useApp();
  return (
    <div className="card order">
      <div className="order-top">
        <strong>{fmt(t.orderNo, { n: o.id.slice(-6).toUpperCase() })}</strong>
        <span className={`status-pill ${o.status.toLowerCase()}`}>{t[o.status]}</span>
      </div>
      <span className="muted tiny">{formatDate(o.createdAt, locale)}</span>
      <ul className="order-items">
        {o.items.map((i) => (
          <li key={i.productId}>
            <span dir="auto">
              {i.quantity} × {i.name}
            </span>
            <span>{money(ils(i.unitPrice.amountAgorot * i.quantity), locale)}</span>
          </li>
        ))}
      </ul>
      <Totals
        subtotal={o.subtotal.amountAgorot}
        shipping={o.shippingFee.amountAgorot}
        total={o.total.amountAgorot}
        vat={o.vatIncluded.amountAgorot}
      />
      <p className="muted tiny" dir="auto">
        {o.shipping.name} · {o.shipping.street}, {o.shipping.city}
      </p>
    </div>
  );
}

export function Orders() {
  const { t, config } = useApp();
  const list = useLoad(() => api.myOrders());
  const action = useAction();
  // AppConfig.demo means simulated payments; the Store tab's flag is only a fallback for older servers.
  const canTestPay = config.demo ?? testMode;
  const cancel = async (o: StoreOrder) => {
    if (!confirm(`${t.cancelOrder}?`)) return;
    if (await action.run(() => api.cancelOrder(o.id))) list.reload();
  };
  const pay = async (o: StoreOrder) => {
    if (await action.run(() => api.testPay(o.id))) list.reload();
  };
  return (
    <div className="pad">
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error ?? action.error} onRetry={list.reload} />
      {list.data?.length === 0 && <Empty icon="bag" text={t.noOrders} />}
      {!canTestPay && list.data?.some((o) => o.status === 'PENDING_PAYMENT') && (
        <Notice tone="warn" icon="info">
          {t.payOnlineUnavailableOrder}
        </Notice>
      )}
      {list.data?.map((o) => (
        <div key={o.id}>
          <OrderSummary order={o} />
          {o.status === 'PENDING_PAYMENT' && (
            <div className="row-actions">
              {canTestPay && (
                <button className="btn small primary" disabled={action.busy} onClick={() => void pay(o)}>
                  {t.testPayment}
                </button>
              )}
              <button className="btn small ghost" disabled={action.busy} onClick={() => void cancel(o)}>
                {t.cancelOrder}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
