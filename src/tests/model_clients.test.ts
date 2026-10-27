import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The three provider clients must all satisfy the shared ModelClient contract
 * (chat/generate/listModels). We mock the underlying vendor SDKs so no live
 * network or API keys are required, and assert that listModels() resolves to
 * an array of model names for each provider.
 */

const { ollamaListMock, ollamaGenerateMock, ollamaChatMock } = vi.hoisted(() => ({
  ollamaListMock: vi.fn(),
  ollamaGenerateMock: vi.fn(),
  ollamaChatMock: vi.fn(),
}));

vi.mock('ollama', () => ({
  Ollama: class MockOllama {
    list = ollamaListMock;
    generate = ollamaGenerateMock;
    chat = ollamaChatMock;
  },
}));

const { anthropicListMock, anthropicCreateMock } = vi.hoisted(() => ({
  anthropicListMock: vi.fn(),
  anthropicCreateMock: vi.fn(),
}));

vi.mock('@anthropic-ai/sdk', () => {
  class Anthropic {
    static BadRequestError = class BadRequestError extends Error {};
    static APIError = class APIError extends Error {
      status = 500;
    };
    static AuthenticationError = class AuthenticationError extends Error {};
    static RateLimitError = class RateLimitError extends Error {};
    messages = { create: anthropicCreateMock };
    models = { list: anthropicListMock };
  }
  return { default: Anthropic };
});

const { geminiListMock, geminiGenerateMock } = vi.hoisted(() => ({
  geminiListMock: vi.fn(),
  geminiGenerateMock: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      list: geminiListMock,
      generateContent: geminiGenerateMock,
    };
  },
}));

import { OllamaClient } from '../ai/ollama_client';
import { AnthropicClient } from '../ai/anthropic_client';
import { GeminiClient } from '../ai/gemini_client';

describe('OllamaClient', () => {
  beforeEach(() => {
    ollamaListMock.mockReset();
    ollamaGenerateMock.mockReset();
    ollamaChatMock.mockReset();
  });

  it('implements the ModelClient interface', () => {
    const client = new OllamaClient({ baseUrl: 'http://localhost:11434', defaultModel: 'qwen3:0.6b' });
    expect(typeof client.chat).toBe('function');
    expect(typeof client.generate).toBe('function');
    expect(typeof client.listModels).toBe('function');
  });

  it('listModels() maps the raw list to an array of names', async () => {
    ollamaListMock.mockResolvedValue({
      models: [{ name: 'gemma3:270m' }, { name: 'qwen3:0.6b' }],
    });
    const client = new OllamaClient({ baseUrl: 'http://localhost:11434', defaultModel: 'x' });
    await expect(client.listModels()).resolves.toEqual(['gemma3:270m', 'qwen3:0.6b']);
  });

  it('generate() returns the trimmed response', async () => {
    ollamaGenerateMock.mockResolvedValue({ response: '  hello world  ' });
    const client = new OllamaClient({ baseUrl: 'http://localhost:11434', defaultModel: 'qwen3:0.6b' });
    const result = await client.generate({ prompt: 'hi' });
    expect(result.response).toBe('hello world');
  });

  it('chat() returns the message content', async () => {
    ollamaChatMock.mockResolvedValue({ message: { role: 'assistant', content: '  answer  ' } });
    const client = new OllamaClient({ baseUrl: 'http://localhost:11434', defaultModel: 'qwen3:0.6b' });
    const result = await client.chat({
      messages: [{ role: 'user', content: 'what?' }],
    });
    expect(result.response).toBe('answer');
  });
});

describe('AnthropicClient', () => {
  beforeEach(() => {
    anthropicCreateMock.mockReset();
    anthropicListMock.mockReset();
  });

  it('implements the ModelClient interface', () => {
    const client = new AnthropicClient({ apiKey: 'test-key' });
    expect(typeof client.chat).toBe('function');
    expect(typeof client.generate).toBe('function');
    expect(typeof client.listModels).toBe('function');
  });

  it('listModels() resolves to an array of ids', async () => {
    anthropicListMock.mockReturnValue(async function* () {
      yield { id: 'claude-3-5-haiku' };
      yield { id: 'claude-3-5-sonnet' };
    }());
    const client = new AnthropicClient({ apiKey: 'test-key', defaultModel: 'claude-3-5-sonnet' });
    const models = await client.listModels();
    expect(Array.isArray(models)).toBe(true);
    expect(models).toEqual(['claude-3-5-haiku', 'claude-3-5-sonnet']);
  });

  it('chat() extracts text blocks from the response', async () => {
    anthropicCreateMock.mockResolvedValue({
      content: [{ type: 'text', text: 'the answer' }],
    });
    const client = new AnthropicClient({ apiKey: 'test-key', defaultModel: 'claude-3-5-sonnet' });
    const result = await client.chat({ messages: [{ role: 'user', content: 'hi' }] });
    expect(result.response).toBe('the answer');
  });
});

describe('GeminiClient', () => {
  beforeEach(() => {
    geminiListMock.mockReset();
    geminiGenerateMock.mockReset();
  });

  it('implements the ModelClient interface', () => {
    const client = new GeminiClient({ apiKey: 'test-key' });
    expect(typeof client.chat).toBe('function');
    expect(typeof client.generate).toBe('function');
    expect(typeof client.listModels).toBe('function');
  });

  it('listModels() resolves to an array of short ids', async () => {
    geminiListMock.mockReturnValue(async function* () {
      yield { name: 'models/gemini-2.0-flash', supportedActions: ['generateContent'] };
      yield { name: 'models/gemini-2.5-pro', supportedActions: ['generateContent'] };
      yield { name: 'models/some-unsupported', supportedActions: [] };
    }());
    const client = new GeminiClient({ apiKey: 'test-key', defaultModel: 'gemini-2.0-flash' });
    const models = await client.listModels();
    expect(Array.isArray(models)).toBe(true);
    expect(models).toEqual(['gemini-2.0-flash', 'gemini-2.5-pro']);
  });

  it('chat() returns the trimmed text', async () => {
    geminiGenerateMock.mockResolvedValue({ text: '  gemini answer  ' });
    const client = new GeminiClient({ apiKey: 'test-key', defaultModel: 'gemini-2.0-flash' });
    const result = await client.chat({ messages: [{ role: 'user', content: 'hi' }] });
    expect(result.response).toBe('gemini answer');
  });
});
