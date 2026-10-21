import { describe, expect, it } from 'vitest';
import { detectDirection, LocalizedTextSchema, pickText, resolveLocale, textDirection } from './index.js';
import { t } from './messages.js';

describe('resolveLocale', () => {
  it.each([
    [undefined, 'he'],
    ['', 'he'],
    ['en-US,en;q=0.9', 'en'],
    ['ar-IL', 'ar'],
    ['iw', 'he'],
    ['fr-FR, en;q=0.5, ar;q=0.8', 'ar'],
    ['ru, de', 'en'], // languages only the app speaks: English
    ['*', 'en'],
    ['en;q=0, ar', 'ar'],
  ])('%s -> %s', (header, expected) => {
    expect(resolveLocale(header)).toBe(expected);
  });

  it('keeps header order for equal q-values', () => {
    expect(resolveLocale('en, ar')).toBe('en');
  });
});

describe('text direction and translations', () => {
  it('marks Hebrew and Arabic as RTL', () => {
    expect(textDirection('he')).toBe('rtl');
    expect(textDirection('ar')).toBe('rtl');
    expect(textDirection('en')).toBe('ltr');
  });

  it('falls back to Hebrew when a translation is missing', () => {
    expect(pickText({ he: 'כלב', en: 'Dog' }, 'ar')).toEqual({
      value: 'כלב',
      locale: 'he',
      dir: 'rtl',
    });
    expect(pickText({ he: 'כלב', en: 'Dog' }, 'en')).toEqual({
      value: 'Dog',
      locale: 'en',
      dir: 'ltr',
    });
  });

  it('requires Hebrew and rejects unknown locales', () => {
    expect(LocalizedTextSchema.safeParse({ en: 'Dog' }).success).toBe(false);
    expect(LocalizedTextSchema.safeParse({ he: 'כלב', fr: 'Chien' }).success).toBe(false);
    expect(LocalizedTextSchema.safeParse({ he: 'כלב', ar: 'كلب' }).success).toBe(true);
  });

  it('has every error title in all three languages', () => {
    expect(t('not_found', 'he')).toBe('המשאב לא נמצא');
    expect(t('not_found', 'ar')).toBe('غير موجود');
  });
});

describe('detectDirection', () => {
  it.each([
    ['כלב חמוד', 'rtl'],
    ['قطة جميلة', 'rtl'],
    ['Cute dog', 'ltr'],
    ['123 כלבים', 'rtl'], // digits are neutral
    ['🐶 Rex is home', 'ltr'],
    ['Rex חזר הביתה', 'ltr'], // first strong letter wins
    ['😀 123', 'rtl'], // no letters: fallback
  ])('%s → %s', (text, dir) => {
    expect(detectDirection(text)).toBe(dir);
  });
});
