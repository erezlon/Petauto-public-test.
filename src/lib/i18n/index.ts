import { z } from 'zod';

export const LOCALES = ['he', 'en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'he';

export const LocaleSchema = z.enum(LOCALES).meta({ id: 'Locale', description: 'UI language. he and ar are RTL.' });

const RTL: ReadonlySet<Locale> = new Set(['he', 'ar']);
export const textDirection = (locale: Locale): 'rtl' | 'ltr' => (RTL.has(locale) ? 'rtl' : 'ltr');

/** Stored as JSONB. Hebrew is the primary language and always required. */
export const LocalizedTextSchema = z
  .object({
    he: z.string().trim().min(1).max(5000),
    en: z.string().trim().min(1).max(5000).optional(),
    ar: z.string().trim().min(1).max(5000).optional(),
  })
  .strict()
  .meta({
    id: 'LocalizedText',
    description: 'Text per locale. `he` is required; `en`/`ar` optional.',
  });
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

/** Picks the best translation for a reader, falling back to Hebrew. */
export function pickText(text: LocalizedText, locale: Locale): { value: string; locale: Locale; dir: 'rtl' | 'ltr' } {
  const chosen: Locale = text[locale] ? locale : 'he';
  return {
    value: text[chosen] as string,
    locale: chosen,
    dir: textDirection(chosen),
  };
}

/**
 * Resolves the response language from Accept-Language (RFC 9110 q-values),
 * matching on the primary subtag (he-IL -> he). `iw` is the legacy code for Hebrew.
 * A reader who asks only for languages the server doesn't speak (the app has
 * many more) gets English; no header at all gets the default (Hebrew).
 */
export function resolveLocale(acceptLanguage: string | undefined, fallback: Locale = DEFAULT_LOCALE): Locale {
  if (!acceptLanguage) return fallback;
  const ranked = acceptLanguage
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { tag: tag.toLowerCase(), q: q ? Number(q.slice(2)) : 1, index };
    })
    .filter((x) => x.tag && Number.isFinite(x.q) && x.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { tag } of ranked) {
    const primary = tag.split('-')[0];
    const normalized = primary === 'iw' ? 'he' : primary;
    if ((LOCALES as readonly string[]).includes(normalized ?? '')) return normalized as Locale;
  }
  return ranked.length ? 'en' : fallback;
}

/**
 * Direction of user-written text from its first strongly directional letter
 * (Unicode bidi "first strong" rule): Hebrew/Arabic → rtl, Latin etc. → ltr.
 * Neutral-only text (digits, emoji) falls back to the given default.
 */
export function detectDirection(text: string, fallback: 'rtl' | 'ltr' = 'rtl'): 'rtl' | 'ltr' {
  const m = /[\p{Script=Hebrew}\p{Script=Arabic}]|[\p{L}]/u.exec(text);
  if (!m) return fallback;
  return /[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(m[0]) ? 'rtl' : 'ltr';
}
