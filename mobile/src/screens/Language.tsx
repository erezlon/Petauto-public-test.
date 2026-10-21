import { useState } from 'react';
import { useApp } from '../ctx';
import { Icon } from '../icons';
import { LANGUAGES } from '../languages';

/** All 120 languages, searchable by their own name or the English one. */
export function LanguagePicker() {
  const { t, locale, setLocale, pop } = useApp();
  const [q, setQ] = useState('');
  const needle = q.trim().toLocaleLowerCase();
  const shown = needle
    ? LANGUAGES.filter(([code, native, english]) =>
        [code, native, english].some((x) => x.toLocaleLowerCase().includes(needle)),
      )
    : LANGUAGES;
  return (
    <div className="pad">
      <input
        className="search-input"
        type="search"
        dir="auto"
        placeholder={t.searchLanguages}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="card list-card">
        {shown.map(([code, native, english]) => (
          <button
            key={code}
            className="row"
            lang={code}
            onClick={() => {
              setLocale(code);
              pop();
            }}
          >
            <span className="row-text">
              <span className="row-title">{native}</span>
              {native !== english && <span className="row-sub">{english}</span>}
            </span>
            {code === locale && <Icon name="check" size={18} className="ok-text" />}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Shown under machine-translated languages, so readers know why a phrase may read oddly. */
export function TranslationNote() {
  const { t, locale } = useApp();
  if (locale === 'he' || locale === 'en' || locale === 'ar') return null;
  return <p className="muted tiny center">{t.machineTranslated}</p>;
}
