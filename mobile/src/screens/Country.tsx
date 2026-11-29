import { useMemo, useState } from 'react';
import { api } from '../api';
import { COUNTRIES } from '../countries';
import { useApp } from '../ctx';
import { Icon } from '../icons';
import { ErrorBox, SectionTitle, useAction } from '../ui';
import { countryName } from './Clinics';

const currencyNames = new Map<string, Intl.DisplayNames>();
function currencyName(code: string, locale: string) {
  let names = currencyNames.get(locale);
  if (!names) {
    try {
      names = new Intl.DisplayNames([locale, 'en'], { type: 'currency' });
    } catch {
      names = new Intl.DisplayNames(['en'], { type: 'currency' });
    }
    currencyNames.set(locale, names);
  }
  return names.of(code) ?? code;
}
const CURRENCIES = [...new Set(COUNTRIES.map((c) => c[1]))].sort();

/** Where the user lives: drives the currency prices are estimated in, and city chips. */
export function CountryCurrency() {
  const { t, me, locale, reloadMe } = useApp();
  const [q, setQ] = useState('');
  const [country, setCountry] = useState(me?.country ?? 'IL');
  const [currency, setCurrency] = useState(me?.currency ?? 'ILS');
  const action = useAction();

  const countries = useMemo(
    () =>
      COUNTRIES.map(([code, cur]) => ({ code, cur, name: countryName(code, locale) })).sort((a, b) =>
        a.name.localeCompare(b.name, locale),
      ),
    [locale],
  );
  const needle = q.trim().toLocaleLowerCase(locale);
  const shown = needle
    ? countries.filter((c) => c.name.toLocaleLowerCase(locale).includes(needle) || c.code.toLowerCase() === needle)
    : countries;

  // The tick and the title follow the server: a failed save leaves the old choice in place.
  async function save(nextCountry: string, nextCurrency: string) {
    if (await action.run(() => api.updateMe({ country: nextCountry, currency: nextCurrency }))) {
      setCountry(nextCountry);
      setCurrency(nextCurrency);
      reloadMe();
    }
  }

  return (
    <div className="pad">
      <p className="muted small">{t.currencyHint}</p>
      <SectionTitle>{t.currencyLabel}</SectionTitle>
      <select
        className="search-input"
        value={currency}
        onChange={(e) => void save(country, e.target.value)}
        aria-label={t.currencyLabel}
      >
        {CURRENCIES.map((c) => (
          <option key={c} value={c}>
            {c} · {currencyName(c, locale)}
          </option>
        ))}
      </select>
      <ErrorBox error={action.error} />
      <SectionTitle>
        {t.countryLabel}: {countryName(country, locale)}
      </SectionTitle>
      <input
        className="search-input"
        type="search"
        dir="auto"
        placeholder={t.searchCountry}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="card list-card">
        {shown.map((c) => (
          <button
            key={c.code}
            className="row"
            disabled={action.busy}
            // Choosing a country also picks its currency; it can be changed above.
            onClick={() => void save(c.code, c.cur)}
          >
            <span className="row-text">
              <span className="row-title">{c.name}</span>
              <span className="row-sub">{c.cur}</span>
            </span>
            {c.code === country && <Icon name="check" size={18} className="ok-text" />}
          </button>
        ))}
      </div>
      {/* Again under the list: the one above it is off-screen once the user has scrolled to their country. */}
      <ErrorBox error={action.error} />
    </div>
  );
}
