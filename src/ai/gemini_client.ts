import type {
  ModelClient,
  ModelChatRequest,
  ModelGenerateRequest,
  ModelResult,
} from './model_client';

type GoogleGenAIModule = typeof import('@google/genai', {
  with: { 'resolution-mode': 'import' }
});
type GoogleGenAIClient = InstanceType<GoogleGenAIModule['GoogleGenAI']>;

export interface GeminiClientOptions {
  apiKey: string;
  defaultModel?: string;
}

export class GeminiClient implements ModelClient {
  private apiKey: string;
  private clientPromise?: Promise<GoogleGenAIClient>;
  private defaultModel?: string;

  constructor(options: GeminiClientOptions) {
    this.apiKey = options.apiKey;
    this.defaultModel = options.defaultModel;
  }

  public updateDefaults(options: Partial<GeminiClientOptions>): void {
    if (options.apiKey && options.apiKey !== this.apiKey) {
      this.apiKey = options.apiKey;
      this.clientPromise = undefined;
    }
    if (options.defaultModel) {
      this.defaultModel = options.defaultModel;
    }
  }

  public async chat(request: ModelChatRequest): Promise<ModelResult> {
    const model = this.resolveModel(request.model);

    const systemParts: string[] = [];
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> }> = [];
    const nonSystemMsgs = request.messages.filter((m) => m.role !== 'system');
    for (let i = 0; i < request.messages.length; i++) {
      const msg = request.messages[i];
      if (msg.role === 'system') {
        systemParts.push(msg.content);
      } else {
        const isLastNonSystem = msg === nonSystemMsgs[nonSystemMsgs.length - 1];
        const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
        if (isLastNonSystem && request.images?.length) {
          for (const img of request.images) {
            parts.push({ inlineData: { mimeType: 'image/png', data: img } });
          }
        }
        parts.push({ text: msg.content });
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts,
        });
      }
    }
    if (contents.length === 0) {
      throw new Error('[GeminiClient] chat requires at least one non-system message');
    }

    const wantsJson = request.format === 'json';
    const client = await this.getClient();
    const baseConfig = {
      systemInstruction: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
      responseMimeType: wantsJson ? 'application/json' : undefined,
    };

    // responseSchema garante JSON válido; se o provider rejeitar o schema,
    // refaz só com responseMimeType.
    if (wantsJson && request.schema) {
      try {
        const response = await client.models.generateContent({
          model,
          contents,
          config: {
            ...baseConfig,
            responseSchema: this.toGeminiSchema(request.schema),
          },
        });
        return { response: (response.text ?? '').trim() };
      } catch (error) {
        console.warn(
          '[GeminiClient] responseSchema rejected; falling back to plain JSON mode.',
          error instanceof Error ? error.message : error,
        );
      }
    }

    try {
      const response = await client.models.generateContent({
        model,
        contents,
        config: baseConfig,
      });
      return { response: (response.text ?? '').trim() };
    } catch (error) {
      throw this.wrapError(error);
    }
  }

  /**
   * Gemini usa subset OpenAPI: sem additionalProperties. Remove recursivamente.
   */
  private toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
    const strip = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(strip);
      if (node && typeof node === 'object') {
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(node)) {
          if (key === 'additionalProperties') continue;
          out[key] = strip(value);
        }
        return out;
      }
      return node;
    };
    return strip(schema) as Record<string, unknown>;
  }

  public async generate(request: ModelGenerateRequest): Promise<ModelResult> {
    return this.chat({
      messages: [{ role: 'user', content: request.prompt }],
      model: request.model,
      format: request.format,
    });
  }

  public async listModels(): Promise<string[]> {
    try {
      const ids: string[] = [];
      const client = await this.getClient();
      const pager = await client.models.list();
      for await (const model of pager) {
        // API devolve "models/gemini-..."; UI usa só o id curto.
        const name = model.name ?? '';
        const supportsGenerate = model.supportedActions?.includes('generateContent') ?? true;
        if (name && supportsGenerate) {
          ids.push(name.replace(/^models\//, ''));
        }
      }
      return ids;
    } catch (error) {
      console.error('[GeminiClient] Failed to list models:', error);
      return [];
    }
  }

  public async analyzeImage(
    base64Png: string,
    prompt: string,
    model?: string,
  ): Promise<ModelResult> {
    try {
      const client = await this.getClient();
      const response = await client.models.generateContent({
        model: this.resolveModel(model),
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: 'image/png', data: base64Png } },
              { text: prompt },
            ],
          },
        ],
      });
      return { response: (response.text ?? '').trim() };
    } catch (error) {
      throw this.wrapError(error);
    }
  }

  private resolveModel(requested?: string): string {
    const model = requested ?? this.defaultModel;
    if (!model) {
      throw new Error(
        '[GeminiClient] No model selected. Pick one from the provider model list in Settings.',
      );
    }
    return model;
  }

  private getClient(): Promise<GoogleGenAIClient> {
    if (!this.clientPromise) {
      const apiKey = this.apiKey;
      this.clientPromise = import('@google/genai')
        .then(({ GoogleGenAI }) => new GoogleGenAI({ apiKey }));
    }
    return this.clientPromise;
  }

  private wrapError(error: unknown): Error {
    const message = error instanceof Error ? error.message : String(error);
    if (/API key|401|403|PERMISSION_DENIED|UNAUTHENTICATED/i.test(message)) {
      return new Error('[GeminiClient] Invalid API key. Check Settings.');
    }
    if (/429|RESOURCE_EXHAUSTED/i.test(message)) {
      return new Error('[GeminiClient] Rate limited. Try again shortly.');
    }
    return new Error(`[GeminiClient] ${message}`);
  }
}

export default GeminiClient;
