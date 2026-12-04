/**
 * Contrato comum entre provedores de modelo (Ollama, Anthropic, Gemini, Embedded).
 * O adaptador do runtime e `EmbeddedModels` dependem apenas desta interface,
 * nunca de um provider concreto.
 */

export type ModelProvider = 'ollama' | 'anthropic' | 'gemini' | 'openai' | 'embedded';

export interface ModelChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ModelChatRequest {
  signal?: AbortSignal;
  /** Closed, content-free label for optional local timing diagnostics. */
  diagnosticPurpose?: 'task_effect' | 'task_completion' | 'task_completion_repair' | 'task_review_intent' | 'task_review' | 'task_visual_triage';
  messages: ModelChatMessage[];
  model?: string;
  /** 'json' pede saída JSON estruturada quando o provider suportar. */
  format?: string;
  /** JSON Schema da resposta esperada — providers com structured output usam nativo. */
  schema?: Record<string, unknown>;
  /** Opções específicas do provider (ex.: temperature no Ollama). Ignorado se não suportado. */
  options?: Record<string, unknown>;
  images?: string[];
}

export interface ModelGenerateRequest {
  signal?: AbortSignal;
  prompt: string;
  model?: string;
  format?: string;
  schema?: Record<string, unknown>;
  options?: Record<string, unknown>;
  images?: string[];
}

export interface ModelResult {
  response: string;
}

export interface ModelStreamEvent {
  type: 'delta' | 'complete';
  text: string;
}

export interface ModelClient {
  chat(request: ModelChatRequest): Promise<ModelResult>;
  generate(request: ModelGenerateRequest): Promise<ModelResult>;
  /**
   * Modelos disponíveis segundo o próprio provider — nunca hard-coded.
   * Retorna [] em caso de falha (ex.: chave inválida, sem rede).
   */
  listModels(): Promise<string[]>;
  stream?(request: ModelChatRequest | ModelGenerateRequest): AsyncIterable<ModelStreamEvent>;
  /**
   * Análise de imagem (screenshot base64 PNG) quando o provider tem visão nativa.
   * Ausente = provider sem suporte a visão por este caminho.
   */
  analyzeImage?(base64Png: string, prompt: string, model?: string, options?: { signal?: AbortSignal }): Promise<ModelResult>;
}
