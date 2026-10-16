import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from './api';
import { useI18n } from './App';
import type { Strings } from './i18n';

export function errorText(err: unknown, t: Strings): string {
  if (err instanceof ApiError) {
    if (err.status === 0) return t.wakingUp;
    const fields = err.fieldErrors.map((f) => f.message).join(' · ');
    return fields ? `${err.message}: ${fields}` : err.message;
  }
  return String(err);
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  if (!error) return null;
  return (
    <div className="error" role="alert">
      <p>{errorText(error, t)}</p>
      {onRetry && (
        <button className="link" onClick={onRetry}>
          {t.retry}
        </button>
      )}
    </div>
  );
}

/** Loading hint that mentions the free server's cold start once a request is slow. */
export function Loading() {
  const { t } = useI18n();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(id);
  }, []);
  return (
    <div className="loading">
      <div className="spinner" />
      <p>{t.loading}</p>
      {slow && <p className="muted">{t.wakingUp}</p>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="muted small">{hint}</span>}
    </label>
  );
}

/** Loads data with loading/error states; `reload` re-runs the loader. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(undefined);
    loader()
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [...deps, n]);
  return { data, error, loading, reload: () => setN((x) => x + 1) };
}

export const formatDate = (iso: string, locale: string) =>
  new Date(iso).toLocaleDateString(locale === 'en' ? 'en-IL' : `${locale}-IL`, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
