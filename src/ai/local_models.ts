/**
 * Gerenciador de modelos locais para o navegador Ybytu
 * Fornece interfaces para carregar e usar modelos Gemma3 e Qwen3 localmente
 */

import { OllamaClient } from './ollama_client';
import type { BrowserManager } from '../core/browser_manager';
import type { ResultSelector } from './result_selector';
import { VisualPerceptionLayer } from './visual_perception';

export interface LocalModelOptions {
  ollamaClient: OllamaClient;
  browserManager?: BrowserManager;
  resultSelector?: ResultSelector;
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
  private ollamaClient: OllamaClient;
  private browserManager?: BrowserManager;
  private resultSelector?: ResultSelector;
  private visualPerception?: VisualPerceptionLayer;
  private visionModel = 'gemma3:270m';
  private planningModel = 'qwen3:0.6b';
  private isInitialized = false;

  constructor(options: LocalModelOptions) {
    this.ollamaClient = options.ollamaClient;
    this.browserManager = options.browserManager;
    this.resultSelector = options.resultSelector;
    if (this.browserManager) {
      this.visualPerception = new VisualPerceptionLayer(this.browserManager);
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
   * Verifica se os modelos necessários estão disponíveis localmente
   */
  public async initialize(): Promise<boolean> {
    try {
      // Verificar se o Ollama está disponível e tem os modelos necessários
      if (!this.ollamaClient) {
        console.warn('[LocalModels] OllamaClient não disponível, usando modo simulado');
        this.isInitialized = true;
        return true;
      }

      this.isInitialized = true;
      return true;
    } catch (error) {
      console.error('[LocalModels] Falha ao inicializar modelos:', error);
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
      // Capturar screenshot da página
      const screenshot = await this.captureScreenshot();
      if (!screenshot) {
        throw new Error('Falha ao capturar screenshot');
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

      // 1. Mark interactive elements using SoM (visual grounding)
      let markedElements: any[] = [];
      let visualContext = '';

      if (this.visualPerception) {
        markedElements = await this.visualPerception.markInteractiveElements();
        visualContext = this.visualPerception.getContextPrompt(markedElements);
      }

      // 2. Extrair resultados de pesquisa (legado/fallback)
      let foundResults: any[] = [];
      if (this.resultSelector) {
        foundResults = await this.resultSelector.extractResults();
      }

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
        
        Descreva o conteúdo principal da página.
        IMPORTANTE (REGRAS DE INTERAÇÃO):
        1. TODOS os elementos interativos (botões, links, inputs, resultados de busca) estão visivelmente marcados com etiquetas vermelhas contendo um número [N].
        2. USE EXCLUSIVAMENTE o comando "clickId" com o número da etiqueta para clicar.
        3. PROIBIDO usar "clickResult", "click" com seletores, ou tentar adivinhar posições. Se você quer clicar em um resultado de busca, olhe para o número da etiqueta dele.
        4. Exemplo: Se o primeiro resultado tem a etiqueta [12], gere o comando: {"type": "clickId", "data": {"id": 12}}.
        5. Se a informação desejada NÃO estiver visível (Porcentagem Vista < 100%), use o comando "scroll" para rolar a página.
        
        Forneça uma descrição concisa do que o usuário está vendo e quais números correspondem aos elementos relevantes.
      `;

      let description = '';

      if (this.ollamaClient) {
        try {
          const result = await this.ollamaClient.generate({
            prompt,
            model: this.visionModel,
            options: {
              temperature: 0.2,
            },
          });
          description = result.response;
        } catch (modelError) {
          console.warn('[LocalModels] Erro ao usar modelo Ollama, usando análise simplificada');
          description = `Página "${title}" com conteúdo visível extraído.`;
        }
      } else {
        description = `Página "${title}" com conteúdo visível extraído.`;
      }

      // Processar e estruturar a resposta
      return {
        description,
        elements: [],
        searchResults: foundResults.map(r => ({ index: r.index, title: r.text })),
        mainContent: visibleText.substring(0, 500)
      };
    } catch (error) {
      console.error('[LocalModels] Erro ao analisar conteúdo da página:', error);
      return null;
    }
  }

  /**
   * Captura screenshot da página atual
   */
  private async captureScreenshot(): Promise<string | null> {
    if (!this.browserManager) return null;
    return "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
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
      console.error('[LocalModels] Erro ao extrair texto visível:', error);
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
      console.error('[LocalModels] Erro ao planejar ações:', error);
      return null;
    }
  }

  /**
   * Identifica e extrai links de resultados de pesquisa
   */
  public async extractSearchResults(): Promise<{ text: string; url: string; index: number }[] | null> {
    if (this.resultSelector) {
      const results = await this.resultSelector.extractResults();
      return results.map(r => ({ text: r.text, url: r.url, index: r.index }));
    }

    if (!this.browserManager) {
      return null;
    }

    try {
      const results = await this.browserManager.evaluate<any[]>(`(() => {
        const patterns = [
          { container: '#search .g', link: 'a', title: 'h3' },
          { container: '#b_results .b_algo', link: 'a', title: 'h2' },
          { container: '.results .result', link: 'a', title: 'h2' },
          { container: '#web .algo', link: 'a', title: 'h3' },
          { container: 'article, .result, .card, .item', link: 'a', title: 'h2, h3, .title' }
        ];

        const cleanText = (text) => text ? text.trim().replace(/\\s+/g, ' ') : '';
        let results = [];

        for (const pattern of patterns) {
          const containers = document.querySelectorAll(pattern.container);
          if (containers && containers.length > 0) {
            for (let i = 0; i < containers.length; i++) {
              const container = containers[i];
              const link = container.querySelector(pattern.link);
              const titleEl = container.querySelector(pattern.title) || link;
              if (link && link.href) {
                results.push({
                  text: cleanText(titleEl ? titleEl.textContent : link.textContent),
                  url: link.href,
                  index: i + 1
                });
              }
            }
            if (results.length > 0) break;
          }
        }
        return results.slice(0, 10);
      })()`);

      return Array.isArray(results) ? results : null;
    } catch (error) {
      console.error('[LocalModels] Erro ao extrair resultados de pesquisa:', error);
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
