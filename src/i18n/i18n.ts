import EN_BUNDLE from './en.json';
import PT_BUNDLE from './pt-BR.json';

export type Locale = 'en' | 'pt-BR';

const EN = EN_BUNDLE as Record<string, string>;
const PT = PT_BUNDLE as Record<string, string>;

const bundles: Record<Locale, Record<string, string>> = {
  en: EN,
  'pt-BR': PT,
};

const formatTemplate = (template: string, params?: Record<string, string | number>) => {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`));
};

export const t = (key: string, params?: Record<string, string | number>, locale: Locale = 'en') => {
  const template = bundles[locale]?.[key] ?? bundles.en?.[key] ?? key;
  return formatTemplate(template, params);
};

export const availableLocales = (): Locale[] => ['en', 'pt-BR'];
