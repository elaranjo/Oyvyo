/**
 * Módulo para seleção e interação com resultados de pesquisa
 * Permite identificar, selecionar e clicar em links de resultados
 */

import type { BrowserManager } from '../core/browser_manager';
import type { ActionAgent } from '../agents/action_agent';
import type { ActionCommand } from '../agents/action_agent';

export interface ResultSelectorOptions {
  browserManager: BrowserManager;
  actionAgent: ActionAgent;
}

export interface SearchResult {
  text: string;
  url: string;
  index: number;
  selector?: string;
  position?: { x: number; y: number };
}

/**
 * Gerencia a seleção e interação com resultados de pesquisa
 */
export class ResultSelector {
  private browserManager: BrowserManager;
  private actionAgent: ActionAgent;

  constructor(options: ResultSelectorOptions) {
    this.browserManager = options.browserManager;
    this.actionAgent = options.actionAgent;
  }

  /**
   * Extrai resultados de pesquisa da página atual
   */
  public async extractResults(): Promise<SearchResult[]> {
    try {
      const results = await this.browserManager.evaluate<any[]>(`(() => {
        // Padrões de seletores para resultados de pesquisa em diferentes motores
        const patterns = [
          // Google (Modern & Classic)
          { container: '#search .g', link: 'a', title: 'h3' },
          { container: 'div[data-header-feature="0"]', link: 'a', title: 'h3' },
          { container: '#rso > div', link: 'a', title: 'h3' },
          // Bing
          { container: '#b_results .b_algo', link: 'a', title: 'h2' },
          // DuckDuckGo
          { container: '.results .result', link: 'a', title: 'h2' },
          // Yahoo
          { container: '#web .algo', link: 'a', title: 'h3' },
          // Genérico (Catch-all)
          { container: 'article', link: 'a', title: 'h2, h3' },
          { container: '.result', link: 'a', title: 'h2, h3' },
          { container: '[role="main"] a > h3', link: '..', title: 'h3' }
        ];
        
        // Função para limpar texto
        const cleanText = (text) => text ? text.trim().replace(/\\s+/g, ' ') : '';
        
        // Função para gerar seletor único
        const generateSelector = (element) => {
          if (!element) return null;
          
          // Tentar usar ID
          if (element.id) {
            return '#' + CSS.escape(element.id);
          }
          
          // Tentar usar classes
          if (element.classList && element.classList.length) {
            const classSelector = '.' + Array.from(element.classList).map(c => CSS.escape(c)).join('.');
            // Verificar se o seletor é único
            if (document.querySelectorAll(classSelector).length === 1) {
              return classSelector;
            }
          }
          
          // Usar seletor de caminho
          let current = element;
          let path = [];
          while (current && current !== document.body) {
            let selector = current.tagName.toLowerCase();
            if (current.id) {
              selector += '#' + CSS.escape(current.id);
              path.unshift(selector);
              break;
            } else {
              const parent = current.parentElement;
              if (!parent) break;
              
              const siblings = Array.from(parent.children).filter(child => 
                child.tagName === current.tagName
              );
              
              if (siblings.length > 1) {
                const index = siblings.indexOf(current) + 1;
                selector += ':nth-child(' + index + ')';
              }
              
              path.unshift(selector);
              current = parent;
            }
          }
          
          return path.join(' > ');
        };
        
        // Função para obter posição de um elemento
        const getElementPosition = (element) => {
          if (!element) return null;
          
          const rect = element.getBoundingClientRect();
          return {
            x: Math.round(rect.left + rect.width / 2),
            y: Math.round(rect.top + rect.height / 2)
          };
        };
        
        // Procurar resultados usando os padrões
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
                  index: i + 1,
                  selector: generateSelector(link),
                  position: getElementPosition(link)
                });
              }
            }
            
            // Se encontramos resultados com este padrão, não precisamos continuar
            if (results.length > 0) {
              break;
            }
          }
        }
        
        return results.slice(0, 10); // Limitar a 10 resultados
      })()`);

      return Array.isArray(results) ? results : [];
    } catch (error) {
      console.error('[ResultSelector] Erro ao extrair resultados:', error);
      return [];
    }
  }

  /**
   * Seleciona um resultado por índice (1-based)
   */
  public async selectResultByIndex(index: number): Promise<SearchResult | null> {
    const results = await this.extractResults();
    return results.find(r => r.index === index) || null;
  }

  /**
   * Seleciona um resultado por texto (correspondência parcial)
   */
  public async selectResultByText(text: string): Promise<SearchResult | null> {
    const results = await this.extractResults();
    const normalizedText = text.toLowerCase().trim();

    return results.find(r => r.text.toLowerCase().includes(normalizedText)) || null;
  }

  /**
   * Clica em um resultado específico
   */
  public async clickResult(result: SearchResult): Promise<boolean> {
    try {
      if (result.selector) {
        // Tentar clicar usando seletor
        const clicked = await this.browserManager.evaluate<boolean>(`(() => {
          const element = document.querySelector(${JSON.stringify(result.selector)});
          if (element) {
            element.click();
            return true;
          }
          return false;
        })()`);

        if (clicked) return true;
      }

      if (result.position) {
        // Tentar clicar usando posição
        const command: ActionCommand = {
          type: 'click',
          data: {
            x: result.position.x,
            y: result.position.y
          }
        };

        await this.actionAgent.execute(command);
        return true;
      }

      // Última tentativa: navegar diretamente para a URL
      if (result.url) {
        const command: ActionCommand = {
          type: 'navigate',
          data: {
            url: result.url
          }
        };

        await this.actionAgent.execute(command);
        return true;
      }

      return false;
    } catch (error) {
      console.error('[ResultSelector] Erro ao clicar no resultado:', error);
      return false;
    }
  }

  /**
   * Clica no resultado de pesquisa pelo índice (1-based)
   */
  public async clickResultByIndex(index: number): Promise<boolean> {
    const result = await this.selectResultByIndex(index);
    if (!result) return false;

    return this.clickResult(result);
  }

  /**
   * Clica no resultado de pesquisa pelo texto (correspondência parcial)
   */
  public async clickResultByText(text: string): Promise<boolean> {
    const result = await this.selectResultByText(text);
    if (!result) return false;

    return this.clickResult(result);
  }
}

export default ResultSelector;
