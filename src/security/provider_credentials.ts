import type { SettingsState } from '../ui/SettingsPanel';

/** Private worker environment only. No keys or credential scope enter prompts. */
export function providerCredentialEnvironment(
  settings: Pick<SettingsState, 'apiKey' | 'anthropicApiKey' | 'geminiApiKey' | 'openaiApiKey' | 'ollamaUrl'>,
  ambientOllamaKey: string | undefined = process.env.OLLAMA_API_KEY,
): Record<string, string | undefined> {
  let origin = 'invalid';
  try {
    const destination = new URL(settings.apiKey ? settings.ollamaUrl : 'https://ollama.com');
    if (['http:', 'https:'].includes(destination.protocol) && !destination.username && !destination.password) origin = destination.origin;
  } catch { /* Invalid scope cannot authorize credential delivery. */ }
  return {
    OYVYO_OLLAMA_API_KEY: settings.apiKey || ambientOllamaKey,
    OYVYO_OLLAMA_CREDENTIAL_ORIGIN: origin,
    OYVYO_ANTHROPIC_API_KEY: settings.anthropicApiKey,
    OYVYO_GEMINI_API_KEY: settings.geminiApiKey,
    OYVYO_OPENAI_API_KEY: settings.openaiApiKey,
  };
}
