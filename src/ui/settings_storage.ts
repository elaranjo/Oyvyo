import type { SettingsState } from './SettingsPanel';
import { isValidOllamaEndpoint } from '../security/ollama_endpoint';

const credentialFields = ['apiKey', 'anthropicApiKey', 'geminiApiKey', 'openaiApiKey'] as const;

/** Remove an old copy only when main confirms an identical protected copy. */
export function rendererSettingsJson(settings: SettingsState, previous: string | null,
  verified?: { settings: Partial<SettingsState>; fields: readonly string[]; cleared?: Partial<Record<(typeof credentialFields)[number], string>> }): string {
  const { apiKey, anthropicApiKey, geminiApiKey, openaiApiKey, ...publicSettings } = settings;
  void apiKey; void anthropicApiKey; void geminiApiKey; void openaiApiKey;
  let legacy: Partial<SettingsState> = {};
  try {
    const parsed: unknown = previous ? JSON.parse(previous) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) legacy = parsed as Partial<SettingsState>;
  } catch { /* Invalid old storage has no recoverable credential. */ }
  const stored: Record<string, unknown> = { ...publicSettings };
  if (typeof legacy.ollamaUrl === 'string' && !isValidOllamaEndpoint(legacy.ollamaUrl)) {
    // An old URL can be the only surviving copy of embedded credentials.
    stored.ollamaUrl = legacy.ollamaUrl;
  } else if (!isValidOllamaEndpoint(settings.ollamaUrl)) {
    if (typeof legacy.ollamaUrl === 'string') stored.ollamaUrl = legacy.ollamaUrl;
    else delete stored.ollamaUrl;
  }
  for (const field of credentialFields) {
    const value = legacy[field];
    if (typeof value === 'string' && value &&
        !(verified?.fields.includes(field) && verified.settings[field] === value) && verified?.cleared?.[field] !== value) stored[field] = value;
  }
  return JSON.stringify(stored);
}
