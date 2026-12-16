import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { langFromPath } from '../shared/paths.ts';
import type { Lang } from '../shared/types.ts';
import { en } from './locales/en.ts';
import { fil } from './locales/fil.ts';

/** English at the main address, Filipino under /fil. The URL decides; nothing is guessed. */
void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fil: { translation: fil } },
  lng: langFromPath(window.location.pathname),
  fallbackLng: 'en',
  supportedLngs: ['en', 'fil'],
  returnObjects: true,
  interpolation: { escapeValue: false },
});

export default i18n;

export function useLang(): Lang {
  return langFromPath(useLocation().pathname);
}

/** Translations for the language in the current URL. */
export function useT() {
  const lang = useLang();
  const { t } = useTranslation('translation', { lng: lang });
  return { t, lang };
}

export const LANG_KEY = 'alitaptap-lang';

export function rememberLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // Private browsing: the choice just isn't remembered.
  }
}

export function rememberedLang(): Lang | null {
  try {
    const value = localStorage.getItem(LANG_KEY);
    return value === 'en' || value === 'fil' ? value : null;
  } catch {
    return null;
  }
}

/** Dates and numbers in the visitor's language, always in Manila time. */
export function locale(lang: Lang): string {
  return lang === 'fil' ? 'fil-PH' : 'en-PH';
}
