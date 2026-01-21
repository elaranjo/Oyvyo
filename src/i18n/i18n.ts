import fs from 'fs';
import path from 'path';

export type Locale = 'en' | 'pt-BR';

const loadJson = (file: string) => {
  try {
    const content = fs.readFileSync(file, 'utf-8');
    return JSON.parse(content) as Record<string, string>;
  } catch (e) {
    return {} as Record<string, string>;
  }
};

const BUNDLE_DIR = path.join(__dirname, 'i18n');
const EN = loadJson(path.join(BUNDLE_DIR, 'en.json'));
const PT = loadJson(path.join(BUNDLE_DIR, 'pt-BR.json'));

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
