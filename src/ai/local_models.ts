/**
 * Gerenciador de modelos locais para o navegador Oyvyo
 * Fornece interfaces para carregar e usar modelos de visão e planejamento
 */

import type { ModelClient } from './model_client';
import { t } from '../i18n/i18n';
import type { BrowserManager } from '../core/browser_manager';
import { VisualPerceptionLayer } from './visual_perception';
import type { EmbeddedModels, VisualVerificationResult } from './embedded_models';

export interface LocalModelOptions {
  ollamaClient: ModelClient;
  browserManager?: BrowserManager;
  visualPerception?: VisualPerceptionLayer; // Shared instance from main.ts
  embeddedModels?: EmbeddedModels;
  models?: {
    perception?: string;
    planning?: string;
  };
}

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  viewportHeight: number;
  canScrollDown: boolean;
  canScrollUp: boolean;
  remainingBelowPx: number;
  percentScrolled: number;
}

export interface VisionAnalysisResult {
  description: string;
  scrollInfo?: ScrollMetrics;
  observation: {
    source: 'vision' | 'text-fallback';
    screenshotCaptured: boolean;
    confidence: number;
    visibleText?: string;
  };
  elements: {
    id: number;
    type: string;
    inputType?: string;
    role?: string;
    ariaLabel?: string;
    semanticHint?: string;
    name?: string;
    placeholder?: string;
    editable?: boolean;
    disabled?: boolean;
    text?: string;
    location?: { x: number; y: number; width: number; height: number };
    confidence?: number;
  }[];
  searchResults?: { index: number; title: string }[];
  mainContent?: string;
}

function sanitizeVisualDescription(description: string): string {
  return description
    .replace(/\b(?:marker|marcador)\s*#?\s*\[?\d+\]?/gi, 'controle visual identificado')
    .replace(/\b(?:clickId|visual\s*id)\s*[:=]?\s*\d+/gi, 'referência visual');
}

/**
 * Gerencia modelos locais para visão e planejamento
 */
export class LocalModels {
  private ollamaClient: ModelClient;
  private browserManager?: BrowserManager;
  private visualPerception?: VisualPerceptionLayer;
  private embeddedModels?: EmbeddedModels;
  private visionModel = '';
  private planningModel = '';
  private isInitialized = false;

  constructor(options: LocalModelOptions) {
    this.ollamaClient = options.ollamaClient;
    this.browserManager = options.browserManager;
    this.embeddedModels = options.embeddedModels;

    // CRITICAL: Use shared instance passed from main.ts, DO NOT create new instance!
    if (options.visualPerception) {
      this.visualPerception = options.visualPerception;
      console.log(t('localmodels.using_shared_vp'));
    } else if (this.browserManager) {
      this.visualPerception = new VisualPerceptionLayer(this.browserManager);
      console.warn(t('localmodels.creating_new_vp'));
    }

    if (options.models) {
      if (options.models.perception) this.visionModel = options.models.perception;
      if (options.models.planning) this.planningModel = options.models.planning;
    }
  }

  /**
   * Atualiza os modelos usados pelo gerenciador
   */
  public updateModels(models: { perception?: string; planning?: string }): void {
    if (models.perception) this.visionModel = models.perception;
    if (models.planning) this.planningModel = models.planning;
    console.log(`[LocalModels] Modelos atualizados: visão=${this.visionModel}, planejamento=${this.planningModel}`);
  }

  /**
   * Troca o client subjacente quando o usuário muda de provider nas settings.
   */
  public updateClient(client: ModelClient): void {
    this.ollamaClient = client;
  }

  /**
   * Registra ou atualiza a referência aos modelos embarcados.
   */
  public setEmbeddedModels(embeddedModels: EmbeddedModels): void {
    this.embeddedModels = embeddedModels;
  }

  /**
   * Retorna a instância de modelos embarcados (se presente).
   */
  public getEmbeddedModels(): EmbeddedModels | undefined {
    return this.embeddedModels;
  }

  /**
   * Mantém o modelo visual aquecido na memória durante uma tarefa ativa do agente.
   */
  public pinActiveTask(): void {
    this.embeddedModels?.pinActiveTask();
  }

  /**
   * Libera o modelo visual para o cooldown de inatividade após o término da tarefa.
   */
  public unpinActiveTask(): void {
    this.embeddedModels?.unpinActiveTask();
  }

  /**
   * Notifica se o chat do agente está aberto, mantendo os modelos aquecidos.
   */
  public setChatOpen(open: boolean): void {
    this.embeddedModels?.setChatOpen(open);
  }

  /**
   * Inspeciona uma região ou elemento específico na tela usando o scout visual (Qwen3-VL).
   */
  public async inspectScreen(query: string): Promise<any> {
    if (!this.browserManager) return null;
    const screenshot = await this.captureScreenshot();
    if (!screenshot) return null;

    const viewport = await this.browserManager.evaluate<{ width: number; height: number }>(`(() => ({
      width: window.innerWidth,
      height: window.innerHeight
    }))()`) || { width: 1280, height: 800 };

    if (this.embeddedModels && typeof this.embeddedModels.inspectScreen === 'function') {
      if (typeof (this.embeddedModels as any).getIsInitialized === 'function' && !(this.embeddedModels as any).getIsInitialized()) {
        await this.embeddedModels.initialize().catch(() => false);
      }
      console.log(`[LocalModels] 👁️ Inspecionando tela via Qwen3-VL para query: "${query}"`);
      return this.embeddedModels.inspectScreen(screenshot, query, viewport);
    }
    return null;
  }

  /**
   * Avalia visualmente o resultado de uma ação usando o scout visual.
   * Se houver modelo embarcado com GPU (Metal/CUDA), usa Qwen2-VL local.
   * Se for uma máquina sem GPU (ex: notebook de trabalho), usa o provedor
   * remoto/cloud configurado (Ollama, Gemini, Claude) ou cai graciosamente
   * para a verificação por DOM sem sobrecarregar a CPU.
   */
  public async verifyVisualOutcome(options: {
    expectedOutcome: string;
    previousAction?: string;
  }): Promise<VisualVerificationResult | null> {
    if (!this.browserManager) return null;
    const screenshot = await this.captureScreenshot();
    if (!screenshot) return null;

    // 1. Modelo embarcado local (Qwen3-VL) tem prioridade máxima se estiver pronto
    if (this.embeddedModels && typeof this.embeddedModels.verifyActionOutcome === 'function') {
      const isInit = typeof (this.embeddedModels as any).getIsInitialized === 'function'
        ? (this.embeddedModels as any).getIsInitialized()
        : (this.embeddedModels as any).isInitialized;
      if (isInit) {
        return this.embeddedModels.verifyActionOutcome({
          screenshotBase64: screenshot,
          expectedOutcome: options.expectedOutcome,
          previousAction: options.previousAction,
        });
      }
    }

    // 2. Tenta provedor multimodal com visão remota (ex.: Ollama / Cloud) se disponível
    if (this.ollamaClient && typeof this.ollamaClient.analyzeImage === 'function') {
      try {
        const prompt = `Você é o verificador visual de automação web.
Ação executada: "${options.previousAction ?? 'Ação de interação'}"
Critério / Resultado esperado: "${options.expectedOutcome}"

Analise objetivamente o screenshot e responda se o critério foi atendido.
Retorne APENAS um JSON no formato:
{"success": true|false, "observation": "<descrição concisa>", "pageChanged": true|false}`;

        const res = await this.ollamaClient.analyzeImage(screenshot, prompt);
        const match = res.response.match(/\{[\s\S]*?\}/);
        if (match) {
          const parsed = JSON.parse(match[0]);
          if (typeof parsed.success === 'boolean') {
            return {
              success: parsed.success,
              observation: parsed.observation || res.response,
              pageChanged: Boolean(parsed.pageChanged),
            };
          }
        }
      } catch (err) {
        console.warn('[LocalModels] Verificação visual com visão falhou:', err);
      }
    }

    // 3. Em máquinas sem GPU e sem visão remota, retorna null para que a
    // verificação determinística por DOM (0ms, 0% GPU) valide o resultado.
    return null;
  }

  /**
   * Verifica se os modelos necessários estão disponíveis localmente
   */
  public async initialize(): Promise<boolean> {
    try {
      if (!this.ollamaClient) {
        console.warn(t('localmodels.ollama_not_available_simulated'));
        this.isInitialized = true;
        return true;
      }

      this.isInitialized = true;
      return true;
    } catch (error) {
      console.error(t('localmodels.initializing_error'), error);
      this.isInitialized = true;
      return true;
    }
  }

  /**
   * Analisa o conteúdo visual da página atual
   */
  public async analyzePageContent(): Promise<VisionAnalysisResult | null> {
    if (!this.isInitialized || !this.browserManager) {
      return null;
    }

    try {
      if (typeof this.browserManager.waitForStability === 'function') {
        try {
          await this.browserManager.waitForStability();
        } catch {
          // prosseguir se estabilização falhar
        }
      }

      const visibleText = await this.extractVisibleText();
      const title = await this.browserManager.evaluate<string>('document.title');
      const url = await this.browserManager.evaluate<string>('window.location.href');

      const scrollInfo = await this.browserManager.evaluate<ScrollMetrics>(`(() => {
        const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
        const scrollHeight = document.documentElement.scrollHeight || document.body.scrollHeight || 0;
        const viewportHeight = window.innerHeight || 0;
        const remainingBelowPx = Math.max(0, scrollHeight - (scrollTop + viewportHeight));
        const canScrollDown = remainingBelowPx > 15;
        const canScrollUp = scrollTop > 15;
        const percentScrolled = scrollHeight > 0 ? Math.min(100, Math.round(((scrollTop + viewportHeight) / scrollHeight) * 100)) : 100;
        return {
          scrollTop,
          scrollHeight,
          viewportHeight,
          canScrollDown,
          canScrollUp,
          remainingBelowPx,
          percentScrolled
        };
      })()`);

      if (this.visualPerception && typeof this.visualPerception.unmarkElements === 'function') {
        await this.visualPerception.unmarkElements();
      }
      const screenshot = await this.captureScreenshot();
      console.log(`[LocalModels] Screenshot capturado: ${screenshot ? `${Math.round(screenshot.length / 1024)} KB base64` : 'nenhum (fallback texto)'}`);

      // Se tivermos modelo embarcado (Qwen3-VL), garantir inicialização sob demanda se necessário
      if (screenshot && this.embeddedModels) {
        const isInit = typeof (this.embeddedModels as any).getIsInitialized === 'function'
          ? (this.embeddedModels as any).getIsInitialized()
          : (this.embeddedModels as any).isInitialized;
        if (!isInit && typeof this.embeddedModels.initialize === 'function') {
          await this.embeddedModels.initialize().catch((err) => {
            console.warn('[LocalModels] Falha ao inicializar modelo embarcado sob demanda:', err);
            return false;
          });
        }
      }

      const isEmbeddedReady = Boolean(
        screenshot &&
        this.embeddedModels &&
        (typeof (this.embeddedModels as any).getIsInitialized === 'function'
          ? (this.embeddedModels as any).getIsInitialized()
          : (this.embeddedModels as any).isInitialized) &&
        typeof this.embeddedModels.analyzeImage === 'function'
      );

      // Prioridade: O scout visual embarcado (Qwen3-VL) é o motor primário de visão computacional!
      let visionClient: ModelClient | null = null;
      if (isEmbeddedReady) {
        visionClient = this.embeddedModels!;
        console.log('[LocalModels] 👁️ Usando scout visual embarcado (Qwen3-VL) como provedor primário de visão');
      } else if (screenshot && typeof this.ollamaClient?.analyzeImage === 'function') {
        visionClient = this.ollamaClient;
        console.log('[LocalModels] Usando cliente secundário de visão para análise da página');
      }

      const hasNativeVision = Boolean(visionClient);

      let markedElements: any[] = [];
      if (this.visualPerception) {
        markedElements = await this.visualPerception.markInteractiveElements({
          renderMarkers: !hasNativeVision,
        });
      }

      const prompt = `
        Analise esta página web:
        
        Título: ${title}
        URL: ${url}
        
        ESTADO DE NAVEGAÇÃO:
        - Scroll Atual: ${scrollInfo?.scrollTop ?? 0}px
        - Altura Total: ${scrollInfo?.scrollHeight ?? 0}px
        - Altura da Janela: ${scrollInfo?.viewportHeight ?? 0}px
        - Porcentagem Vista: ${scrollInfo ? Math.round(((scrollInfo.scrollTop + scrollInfo.viewportHeight) / scrollInfo.scrollHeight) * 100) : 0}%
        
        Texto visível: ${visibleText.substring(0, 1000)}...
        
        Descreva o conteúdo principal da página e LISTE os elementos interativos relevantes.
        
        IMPORTANTE (REGRAS DO AGENTE VISUAL):
        1. Analise primeiro a imagem limpa e o texto visível; descreva o que realmente está na tela.
        2. Não invente seletores, estados ou intenções. Use atributos apenas como evidência corroboradora.
        3. A lista de elementos será usada separadamente pelo controlador para grounding executável.
        4. Se a informação desejada NÃO estiver visível, use o comando "scroll".
      `;

      let description = '';

      if (visionClient) {
        try {
          const result = await visionClient.analyzeImage!(
            screenshot!,
            prompt,
            this.visionModel || undefined,
          );
          description = result.response;
          console.log(`[LocalModels] ✅ Percepção visual gerada (${description.length} caracteres)`);
        } catch (modelError) {
          console.warn('[LocalModels] Falha na análise de visão com o cliente primário:', modelError);
          // Se o modelo embarcado falhou e existe outro cliente com visão, tentar fallback
          if (
            visionClient === this.embeddedModels &&
            this.ollamaClient &&
            typeof this.ollamaClient.analyzeImage === 'function'
          ) {
            try {
              console.log('[LocalModels] Tentando fallback para cliente de visão alternativo...');
              const fallbackResult = await this.ollamaClient.analyzeImage(
                screenshot!,
                prompt,
                this.visionModel || undefined,
              );
              description = fallbackResult.response;
            } catch (fallbackError) {
              console.warn(t('localmodels.ollama_error_fallback'), fallbackError);
              description = `Página "${title}" com conteúdo visível extraído.`;
            }
          } else {
            console.warn(t('localmodels.ollama_error_fallback'), modelError);
            description = `Página "${title}" com conteúdo visível extraído.`;
          }
        }
      } else {
        description = `Página "${title}" analisada pelo conteúdo renderizado; provider sem suporte a visão. Use o texto e a estrutura da página como fallback.`;
      }

      return {
        description: sanitizeVisualDescription(description),
        observation: {
          source: hasNativeVision ? 'vision' : 'text-fallback',
          screenshotCaptured: Boolean(screenshot),
          confidence: hasNativeVision ? 0.8 : 0.25,
          visibleText,
        },
        elements: markedElements.map((el: any) => ({
          id: Number(el.id),
          type: el.tagName || 'unknown',
          inputType: el.inputType,
          role: el.role,
          ariaLabel: el.ariaLabel,
          semanticHint: el.semanticHint,
          name: el.name,
          placeholder: el.placeholder,
          editable: el.editable,
          disabled: el.disabled,
          text: el.text || '',
          location: el.rect ? {
            x: el.rect.x,
            y: el.rect.y,
            width: el.rect.width,
            height: el.rect.height
          } : undefined
        })),
        searchResults: [],
        mainContent: visibleText.substring(0, 500),
        scrollInfo: scrollInfo ?? undefined,
      };
    } catch (error) {
      console.error(t('localmodels.analyzing_error'), error);
      return null;
    }
  }

  private async captureScreenshot(): Promise<string | null> {
    if (!this.browserManager) return null;
    const data = await this.browserManager.captureScreenshot();
    return data ?? null;
  }

  private async extractVisibleText(): Promise<string> {
    if (!this.browserManager) return '';

    try {
      const text = await this.browserManager.evaluate<string>(`(() => {
        const bodyContent = document.body.innerText || '';
        return bodyContent.replace(/\\s+/g, ' ').trim().substring(0, 5000);
      })()`);
      return text || '';
    } catch (error) {
      console.error(t('localmodels.extract_text_error'), error);
      return '';
    }
  }
}

export default LocalModels;
