/**
 * LlmGateway
 *
 * Gateway centralizado para orquestração de provedores de IA (Embedded GGUF, Ollama, Anthropic, Gemini, OpenAI).
 * Inclui medição de latência, contagem aproximada de tokens, streaming e integração nativa com o portão
 * de decisão System-1 (Laya) para triagem rápida de intenção.
 */

import type {
  ModelChatRequest,
  ModelClient,
  ModelGenerateRequest,
  ModelResult,
  ModelStreamEvent,
} from './model_client';
import type { DecisionGate } from './decision_gate';

export interface GatewayExecutionResult extends ModelResult {
  provider: string;
  latencyMs: number;
  tokensUsed?: number;
}

export interface IntentRouteResult {
  route: 'chat' | 'automation';
  confidence?: number;
  system1Applied: boolean;
  directResponse?: string;
}

export class LlmGateway {
  private providers = new Map<string, ModelClient>();
  private activeProviderName = 'embedded';
  private decisionGate?: DecisionGate;

  constructor(decisionGate?: DecisionGate) {
    this.decisionGate = decisionGate;
  }

  public registerProvider(name: string, client: ModelClient): void {
    this.providers.set(name.toLowerCase(), client);
  }

  public setActiveProvider(name: string): void {
    const key = name.toLowerCase();
    if (!this.providers.has(key)) {
      console.warn(`[LlmGateway] Provedor "${name}" não registrado. Provedor ativo mantido em "${this.activeProviderName}".`);
      return;
    }
    this.activeProviderName = key;
  }

  public getActiveProviderName(): string {
    return this.activeProviderName;
  }

  public getActiveProvider(): ModelClient | undefined {
    return this.providers.get(this.activeProviderName);
  }

  public getProvider(name: string): ModelClient | undefined {
    return this.providers.get(name.toLowerCase());
  }

  public setDecisionGate(gate: DecisionGate): void {
    this.decisionGate = gate;
  }

  /**
   * Faz a triagem System-1 (via Laya) da mensagem do usuário.
   * Se for intenção de conversação pura, pode responder diretamente via chat sem disparar automação.
   */
  public async routeUserMessage(
    message: string,
    options: { executeDirectChatIfChat?: boolean; model?: string } = {},
  ): Promise<IntentRouteResult> {
    let route: 'chat' | 'automation' = 'automation';
    let confidence: number | undefined;
    let system1Applied = false;

    if (this.decisionGate) {
      try {
        const triage = await this.decisionGate.routeIntent({ message });
        route = triage.route;
        confidence = triage.confidence;
        system1Applied = triage.applied;
      } catch (err) {
        console.warn('[LlmGateway] Erro no portão System-1 Laya; usando fallback "automation":', err);
      }
    }

    let directResponse: string | undefined;

    if (route === 'chat' && options.executeDirectChatIfChat) {
      const res = await this.chat({
        messages: [{ role: 'user', content: message }],
        model: options.model,
      });
      directResponse = res.response;
    }

    return {
      route,
      confidence,
      system1Applied,
      directResponse,
    };
  }

  public async chat(
    request: ModelChatRequest,
    providerOverride?: string,
  ): Promise<GatewayExecutionResult> {
    const providerName = (providerOverride || this.activeProviderName).toLowerCase();
    const client = this.providers.get(providerName);

    if (!client) {
      throw new Error(`[LlmGateway] Nenhum cliente de IA disponível para o provedor "${providerName}"`);
    }

    const start = Date.now();
    const result = await client.chat(request);
    const latencyMs = Date.now() - start;

    const inputTokens = request.messages.reduce(
      (acc, m) => acc + this.countTokens(m.content),
      0,
    );
    const outputTokens = this.countTokens(result.response);

    return {
      ...result,
      provider: providerName,
      latencyMs,
      tokensUsed: inputTokens + outputTokens,
    };
  }

  public async generate(
    request: ModelGenerateRequest,
    providerOverride?: string,
  ): Promise<GatewayExecutionResult> {
    const providerName = (providerOverride || this.activeProviderName).toLowerCase();
    const client = this.providers.get(providerName);

    if (!client) {
      throw new Error(`[LlmGateway] Nenhum cliente de IA disponível para o provedor "${providerName}"`);
    }

    const start = Date.now();
    const result = await client.generate(request);
    const latencyMs = Date.now() - start;

    const inputTokens = this.countTokens(request.prompt);
    const outputTokens = this.countTokens(result.response);

    return {
      ...result,
      provider: providerName,
      latencyMs,
      tokensUsed: inputTokens + outputTokens,
    };
  }

  public async *stream(
    request: ModelChatRequest | ModelGenerateRequest,
    providerOverride?: string,
  ): AsyncIterable<ModelStreamEvent> {
    const providerName = (providerOverride || this.activeProviderName).toLowerCase();
    const client = this.providers.get(providerName);

    if (!client) {
      throw new Error(`[LlmGateway] Nenhum cliente de IA disponível para o provedor "${providerName}"`);
    }

    if (typeof client.stream === 'function') {
      yield* client.stream(request);
    } else {
      // Fallback em bloco caso o provedor não tenha stream nativo
      const res = 'messages' in request
        ? await client.chat(request as ModelChatRequest)
        : await client.generate(request as ModelGenerateRequest);

      yield { type: 'complete', text: res.response };
    }
  }

  /**
   * Estimativa heurística leve e rápida de tokens (~4 caracteres por token)
   * sem introduzir peso de WASM ou modelos pesados na thread principal.
   */
  public countTokens(text: string): number {
    if (!text) return 0;
    return Math.max(1, Math.ceil(text.length / 4));
  }
}
