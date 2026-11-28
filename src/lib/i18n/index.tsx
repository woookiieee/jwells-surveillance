import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { id, type Dictionary } from './id';
import { en } from './en';

export type { Dictionary } from './id';

export type Lang = 'id' | 'en';
const DICTS: Record<Lang, Dictionary> = { id, en };
const LOCALES: Record<Lang, string> = { id: 'id-ID', en: 'en-US' };

export function t(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );
}

export function getDict(lang: Lang): Dictionary {
  return DICTS[lang];
}

interface I18nContextValue {
  lang: Lang;
  d: Dictionary;
  setLang: (l: Lang) => void;
  t: typeof t;
  fmtNum: (v: number, decimals?: number) => string;
  fmtDate: (isoDate: string) => string;
  locale: string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const LANG_KEY = 'jw-lang';

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_KEY) : null;
    return saved === 'en' ? 'en' : 'id';
  });

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem(LANG_KEY, l);
    document.documentElement.lang = l;
  }, []);

  const locale = LOCALES[lang];

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      d: DICTS[lang],
      setLang,
      t,
      locale,
      fmtNum: (v: number, decimals = 2) =>
        new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: decimals }).format(v),
      fmtDate: (isoDate: string) => {
        const dt = new Date(`${isoDate}T00:00:00`);
        return Number.isNaN(dt.getTime())
          ? isoDate
          : new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }).format(dt);
      },
    }),
    [lang, setLang, locale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
