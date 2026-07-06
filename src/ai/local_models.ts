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
  elements: {
    type: string;
    text?: string;
    location?: { x: number; y: number; width: number; height: number };
    confidence?: number;
  }[];
  searchResults?: { index: number; title: string }[];
  mainContent?: string;
}

export interface PlanningResult {
  plan: {
    steps: string[];
    reasoning: string;
  };
  commands: any[];
}

/**
 * Gerencia modelos locais para visão e planejamento
 */
export class LocalModels {
  private ollamaClient: ModelClient;
  private browserManager?: BrowserManager;
  private visualPerception?: VisualPerceptionLayer;
  private visionModel = 'gemma3:270m';
  private planningModel = 'qwen3:0.6b';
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

      // 1. Mark interactive elements using SoM (visual grounding)
      let markedElements: any[] = [];
      let visualContext = '';

      if (this.visualPerception) {
        markedElements = await this.visualPerception.markInteractiveElements();
        visualContext = this.visualPerception.getContextPrompt(markedElements);
      }

      // Screenshot DEPOIS das marcas visuais, pra elas aparecerem na imagem
      // que vai pro modelo de visão.
      const screenshot = await this.captureScreenshot();

      // Construir prompt para o modelo de visão com contexto visual
      const prompt = `
        Analise esta página web:
        
        Título: ${title}
        URL: ${url}
        
        CONTEXTO VISUAL (Set-of-Marks):
        ${visualContext}

        ESTADO DE NAVEGAÇÃO:
        - Scroll Atual: ${scrollInfo?.scrollTop ?? 0}px
        - Altura Total: ${scrollInfo?.scrollHeight ?? 0}px
        - Altura da Janela: ${scrollInfo?.viewportHeight ?? 0}px
        - Porcentagem Vista: ${scrollInfo ? Math.round(((scrollInfo.scrollTop + scrollInfo.viewportHeight) / scrollInfo.scrollHeight) * 100) : 0}%
        
        Texto visível: ${visibleText.substring(0, 1000)}...
        
        Descreva o conteúdo principal da página e LISTE os elementos interativos relevantes.
        
        IMPORTANTE (REGRAS DO AGENTE VISUAL):
        1. Você é um AGENTE PURAMENTE VISUAL. IGNORE COMPLETAMENTE o código HTML e seletores CSS.
        2. TODOS os elementos clicáveis estão marcados em vermelho com um ID [N].
        3. PARA CLICAR, use APENAS o comando "clickId" com o número da etiqueta. Exemplo: {"type": "clickId", "data": {"id": 42}}
        4. PROIBIDO: NUNCA use o comando "click" com "selector". Seletores CSS (ex: input[name='btnK']) NÃO FUNCIONAM.
        5. AO DIGITAR EM CAMPOS DE BUSCA: OBRIGATÓRIO usar "submit": true no comando "type" para enviar. NÃO tente clicar no botão de "Pesquisar" se ele não tiver uma etiqueta [N].
        6. Se a informação desejada NÃO estiver visível, use o comando "scroll".
        
        Se você tentar usar um seletor CSS, a ação falhará. Use APENAS o que você VÊ.
      `;

      let description = '';

      if (this.ollamaClient) {
        try {
          // Provider com visão nativa (Claude/Gemini) recebe a imagem com as
          // marcas Set-of-Marks; senão, cai no fluxo texto-só.
          if (screenshot && typeof this.ollamaClient.analyzeImage === 'function') {
            const result = await this.ollamaClient.analyzeImage(
              screenshot,
              prompt,
              this.visionModel,
            );
            description = result.response;
          } else {
            const result = await this.ollamaClient.generate({
              prompt,
              model: this.visionModel,
              options: {
                temperature: 0.2,
              },
            });
            description = result.response;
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
        description,
        elements: markedElements.map((el: any) => ({
          type: el.tagName || 'unknown',
          text: String(el.id), // Use the ID number as text
          location: el.bounds ? {
            x: el.bounds.x,
            y: el.bounds.y,
            width: el.bounds.width,
            height: el.bounds.height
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

  /**
   * Planeja ações com base na análise da página e na intenção do usuário
   */
  public async planActions(
    userIntent: string,
    pageAnalysis: VisionAnalysisResult
  ): Promise<PlanningResult | null> {
    if (!this.isInitialized) {
      return null;
    }

    try {
      // O prompt já deve conter as instruções de sistema via buildSystemPrompt()
      // Aqui apenas enviamos o contexto específico para o modelo.
      const prompt = `
        Intenção do usuário: "${userIntent}"
        
        Análise da página atual:
        ${JSON.stringify(pageAnalysis, null, 2)}
      `;

      const result = await this.ollamaClient.generate({
        prompt,
        model: this.planningModel,
        format: 'json',
        options: {
          temperature: 0.1,
        },
      });

      return this.parsePlanningResponse(result.response);
    } catch (error) {
      console.error(t('localmodels.planning_error'), error);
      return null;
    }
  }



  /**
   * Processa a resposta do modelo de planejamento
   */
  private parsePlanningResponse(response: string): PlanningResult {
    try {
      return JSON.parse(response);
    } catch (error) {
      return {
        plan: {
          steps: ["Analisar página", "Executar ação"],
          reasoning: "Plano simplificado devido a erro de parsing"
        },
        commands: []
      };
    }
  }
}

export default LocalModels;
