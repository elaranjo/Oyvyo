import { describe, expect, it } from 'vitest';
import { providerCredentialEnvironment } from '../security/provider_credentials';

describe('private provider credential destination', () => {
  it('passes the OpenAI credential only through the private worker environment', () => {
    expect(providerCredentialEnvironment({ ollamaUrl: 'http://localhost:11434', openaiApiKey: 'synthetic-openai-key' }).OYVYO_OPENAI_API_KEY).toBe('synthetic-openai-key');
  });
  it('keeps an ambient cloud key scoped to the official origin even with a loopback or arbitrary configured server', () => {
    for (const ollamaUrl of ['http://localhost:11434', 'https://other.example/api']) {
      expect(providerCredentialEnvironment({ ollamaUrl }, 'synthetic-cloud-key')).toMatchObject({
        OYVYO_OLLAMA_API_KEY: 'synthetic-cloud-key', OYVYO_OLLAMA_CREDENTIAL_ORIGIN: 'https://ollama.com',
      });
    }
  });
  it('scopes an explicitly configured self-hosted credential to scheme, host and port', () => {
    expect(providerCredentialEnvironment({ ollamaUrl: 'https://server.example:8443/prefix/api', apiKey: 'synthetic-private-key' }, 'ambient'))
      .toMatchObject({ OYVYO_OLLAMA_API_KEY: 'synthetic-private-key', OYVYO_OLLAMA_CREDENTIAL_ORIGIN: 'https://server.example:8443' });
  });
  it.each(['file:///tmp/model', 'invalid', 'https://user:secret@example.test/api'])('does not grant an invalid credential scope for %s', ollamaUrl => {
    expect(providerCredentialEnvironment({ ollamaUrl, apiKey: 'synthetic-private-key' }).OYVYO_OLLAMA_CREDENTIAL_ORIGIN).toBe('invalid');
  });
});
