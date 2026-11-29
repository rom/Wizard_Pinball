/**
 * Minimal i18n: flat key → string dictionaries with {param} placeholders.
 * English is the reference language; other languages fall back to English for
 * any missing key. Numbers passed as parameters are formatted for the locale.
 */
import { en } from './en';
import type { Dict } from './en';
import { sv } from './sv';

export type Lang = 'en' | 'sv';
export type TKey = keyof Dict;

export const LANGUAGES: { id: Lang; label: string; locale: string }[] = [
  { id: 'en', label: 'English', locale: 'en-US' },
  { id: 'sv', label: 'Svenska', locale: 'sv-SE' },
];

const DICTS: Record<Lang, Partial<Dict>> = { en, sv };

let current: Lang = 'en';

export function setLang(lang: Lang): void {
  current = DICTS[lang] ? lang : 'en';
  if (typeof document !== 'undefined') document.documentElement.lang = current;
}

export function getLang(): Lang {
  return current;
}

/** The browser's preferred supported language. */
export function detectLang(): Lang {
  try {
    const prefs = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
    for (const p of prefs) {
      const base = p.toLowerCase().split('-')[0];
      if (base === 'sv' || base === 'en') return base;
    }
  } catch {
    /* ignore */
  }
  return 'en';
}

export function locale(): string {
  return LANGUAGES.find((l) => l.id === current)?.locale ?? 'en-US';
}

/** Format a number for the current language (1,234,567 / 1 234 567). */
export function fmt(n: number): string {
  return n.toLocaleString(locale());
}

export type Params = Record<string, string | number>;

function fill(s: string, params?: Params): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = params[k];
    if (v === undefined) return '';
    return typeof v === 'number' ? fmt(v) : v;
  });
}

/** Translate a key. */
export function t(key: TKey, params?: Params): string {
  const s = DICTS[current][key] ?? en[key] ?? key;
  return fill(s, params);
}

/** Translate a key that is only known at runtime; returns undefined when no language has it. */
export function tMaybe(key: string, params?: Params): string | undefined {
  const s = (DICTS[current] as Record<string, string | undefined>)[key] ?? (en as Record<string, string | undefined>)[key];
  return s === undefined ? undefined : fill(s, params);
}
