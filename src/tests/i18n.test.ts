import { describe, it, expect } from 'vitest';
import { t, availableLocales } from '../i18n/i18n';

describe('i18n translator', () => {
  it('returns the English translation by default', () => {
    expect(t('app.title')).toBe('Oyvyo — AI-Powered Web Browser');
    expect(t('ui.ok')).toBe('OK');
    expect(t('nav.back')).toBe('Back');
  });

  it('returns the pt-BR translation when the locale is passed', () => {
    expect(t('app.title', undefined, 'pt-BR')).toBe('Oyvyo — Navegador Web com IA');
    expect(t('ui.ok', undefined, 'pt-BR')).toBe('OK');
    expect(t('nav.back', undefined, 'pt-BR')).toBe('Voltar');
  });

  it('interpolates params in the template', () => {
    expect(t('main.model_not_found', { model: 'llama3.2', available: 'llama3.1' })).toBe(
      '⚠️ Configured model "llama3.2" not found. Available: llama3.1',
    );
    expect(
      t('error.provider_not_configured', { provider: 'OpenAI' }, 'pt-BR'),
    ).toBe('Provedor "OpenAI" não configurado. Adicione a chave de API nas Configurações.');
  });

  it('falls back to English when the key is missing in the requested locale', () => {
    expect(t('app.title', undefined, 'pt-BR')).toBe('Oyvyo — Navegador Web com IA');
  });

  it('falls back to the key itself when missing in both locales', () => {
    expect(t('missing.key.entirely')).toBe('missing.key.entirely');
    expect(t('missing.key.entirely', undefined, 'pt-BR')).toBe('missing.key.entirely');
  });

  it('returns the available locales', () => {
    expect(availableLocales()).toEqual(['en', 'pt-BR']);
  });
});
