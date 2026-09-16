/**
 * Gerenciador de modelos locais para o navegador Ybytu
 * Fornece interfaces para carregar e usar modelos Gemma3 e Qwen3 localmente
 */

import type { ModelClient } from './model_client';
import { t } from '../i18n/i18n';
import type { BrowserManager } from '../core/browser_manager';
import { VisualPerceptionLayer } from './visual_perception';

export interface LocalModelOptions {
  ollamaClient: ModelClient;
  browserManager?: BrowserManager;
  visualPerception?: VisualPerceptionLayer; // Shared instance from main.ts
  models?: {
    perception?: string;
    planning?: string;
  };
}

export interface VisionAnalysisResult {
  description: string;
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
  // Os modelos efetivos vêm da configuração; vazio significa usar o default
  // do client somente em testes/compatibilidade, nunca um modelo inventado.
  private visionModel = '';
  private planningModel = '';
  private isInitialized = false;

  constructor(options: LocalModelOptions) {
    this.ollamaClient = options.ollamaClient;
    this.browserManager = options.browserManager;

    // CRITICAL: Use shared instance passed from main.ts, DO NOT create new instance!
    // Creating multiple instances breaks getElementById because marks are stored per-instance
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
   * Verifica se os modelos necessários estão disponíveis localmente
   */
  public async initialize(): Promise<boolean> {
    try {
      // Verificar se o Ollama está disponível e tem os modelos necessários
      if (!this.ollamaClient) {
          console.warn(t('localmodels.ollama_not_available_simulated'));
        this.isInitialized = true;
        return true;
      }

      this.isInitialized = true;
      return true;
    } catch (error) {
        console.error(t('localmodels.initializing_error'), error);
      // Mesmo com erro, marcamos como inicializado para usar modo simulado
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
      // Garantir estabilização da página antes da captura e marcação
      if (typeof this.browserManager.waitForStability === 'function') {
        try {
          await this.browserManager.waitForStability();
        } catch {
          // prosseguir se estabilização falhar
        }
      }

      // Extrair texto visível da página
      const visibleText = await this.extractVisibleText();

      // Obter título e URL da página
      const title = await this.browserManager.evaluate<string>('document.title');
      const url = await this.browserManager.evaluate<string>('window.location.href');

      // Obter dimensões de scroll
      const scrollInfo = await this.browserManager.evaluate<{
        scrollTop: number;
        scrollHeight: number;
        viewportHeight: number;
      }>(`(() => ({
        scrollTop: window.scrollY,
        scrollHeight: document.documentElement.scrollHeight,
        viewportHeight: window.innerHeight
      }))()`);

      // A primeira evidência precisa ser limpa. Marcadores são uma camada de
      // grounding para execução, não devem contaminar a leitura da página.
      if (this.visualPerception && typeof this.visualPerception.unmarkElements === 'function') {
        await this.visualPerception.unmarkElements();
      }
      const screenshot = await this.captureScreenshot();
      console.log(`[LocalModels] Screenshot capturado: ${screenshot ? `${Math.round(screenshot.length / 1024)} KB base64` : 'nenhum (fallback texto)'}`);

      // Só depois da captura limpa criamos referências executáveis efêmeras.
      // Quando há visão nativa, os IDs ficam internos e não poluem a imagem; os
      // marcadores vermelhos visíveis são fallback para providers sem visão.
      let markedElements: any[] = [];
      const hasNativeVision = Boolean(screenshot && typeof this.ollamaClient?.analyzeImage === 'function');
      if (this.visualPerception) {
        markedElements = await this.visualPerception.markInteractiveElements({
          renderMarkers: !hasNativeVision,
        });
      }

      // Construir prompt para o modelo de visão com contexto visual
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

      if (this.ollamaClient) {
        try {
          // Provider com visão nativa (Claude/Gemini/Ollama multimodal) recebe a imagem;
          // senão, cai no fluxo texto-só.
          if (screenshot && typeof this.ollamaClient.analyzeImage === 'function') {
            const result = await this.ollamaClient.analyzeImage(
              screenshot,
              prompt,
              this.visionModel || undefined,
            );
            description = result.response;
          } else {
            // Um provider texto-só não pode receber um prompt de visão: isso
            // causa inferência longa/bloqueante e não produz evidência visual.
            // O PageUnderstanding já extrai o texto de forma determinística.
            description = `Página "${title}" analisada pelo conteúdo renderizado; provider sem suporte a visão. Use o texto e a estrutura da página como fallback.`;
          }
        } catch (modelError) {
            console.warn(t('localmodels.ollama_error_fallback'), modelError);
          description = `Página "${title}" com conteúdo visível extraído.`;
        }
      } else {
        description = `Página "${title}" com conteúdo visível extraído.`;
      }

      // Processar e estruturar a resposta
      return {
        description: sanitizeVisualDescription(description),
        observation: {
          source: screenshot && typeof this.ollamaClient?.analyzeImage === 'function' ? 'vision' : 'text-fallback',
          screenshotCaptured: Boolean(screenshot),
          confidence: screenshot && typeof this.ollamaClient?.analyzeImage === 'function' ? 0.8 : 0.25,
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
        searchResults: [], // Legacy field kept empty to satisfy interface for now, or remove if interface allows
        mainContent: visibleText.substring(0, 500)
      };
    } catch (error) {
        console.error(t('localmodels.analyzing_error'), error);
      return null;
    }
  }

  /**
   * Captura screenshot da página atual (PNG base64, sem prefixo data:).
   */
  private async captureScreenshot(): Promise<string | null> {
    if (!this.browserManager) return null;
    const data = await this.browserManager.captureScreenshot();
    return data ?? null;
  }

  /**
   * Extrai texto visível da página atual
   */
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
