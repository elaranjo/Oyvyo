/**
 * PageContextManager (Memória Incremental por Aba)
 *
 * Mantém um snapshot estruturado da árvore semântica e nós acionáveis de cada aba aberta.
 * Permite atualização incremental por mutações de DOM observadas e descarte imediato no fechamento da aba.
 */

import type { AXNodeSnapshot } from '../accessibility_tree';

export interface FormSnapshot {
  id?: string;
  name?: string;
  action?: string;
  fieldNames: string[];
}

export interface PageContext {
  tabId: string;
  url: string;
  title: string;
  tree: AXNodeSnapshot[];
  actionableElements: AXNodeSnapshot[];
  forms: FormSnapshot[];
  updatedAt: number;
}

export class PageContextManager {
  private contexts = new Map<string, PageContext>();

  public getContext(tabId: string): PageContext | undefined {
    return this.contexts.get(tabId);
  }

  public getOrCreateContext(tabId: string, url: string, title = ''): PageContext {
    let ctx = this.contexts.get(tabId);
    if (!ctx) {
      ctx = {
        tabId,
        url,
        title,
        tree: [],
        actionableElements: [],
        forms: [],
        updatedAt: Date.now(),
      };
      this.contexts.set(tabId, ctx);
    }
    return ctx;
  }

  /**
   * Sincroniza a árvore de acessibilidade completa da aba e recalcula nós acionáveis.
   */
  public syncFromAXTree(
    tabId: string,
    tree: AXNodeSnapshot[],
    url: string,
    title = '',
  ): PageContext {
    const actionableElements = this.extractActionable(tree);
    const forms = this.extractForms(tree);

    const ctx: PageContext = {
      tabId,
      url,
      title,
      tree,
      actionableElements,
      forms,
      updatedAt: Date.now(),
    };

    this.contexts.set(tabId, ctx);
    return ctx;
  }

  /**
   * Atualiza incrementalmente uma subárvore dentro do PageContext sem recriar toda a árvore.
   */
  public updateSubtree(
    tabId: string,
    targetNodeId: string,
    newSubtree: AXNodeSnapshot,
  ): boolean {
    const ctx = this.contexts.get(tabId);
    if (!ctx) return false;

    let updated = false;

    const replaceInList = (list: AXNodeSnapshot[]): boolean => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].nodeId === targetNodeId) {
          list[i] = newSubtree;
          return true;
        }
        if (list[i].children && list[i].children!.length > 0) {
          if (replaceInList(list[i].children!)) {
            return true;
          }
        }
      }
      return false;
    };

    updated = replaceInList(ctx.tree);
    if (updated) {
      ctx.actionableElements = this.extractActionable(ctx.tree);
      ctx.forms = this.extractForms(ctx.tree);
      ctx.updatedAt = Date.now();
    }

    return updated;
  }

  /**
   * Remove o contexto associado a uma aba encerrada.
   */
  public onTabClosed(tabId: string): void {
    this.contexts.delete(tabId);
  }

  /**
   * Limpa todos os contextos armazenados.
   */
  public clear(): void {
    this.contexts.clear();
  }

  public get size(): number {
    return this.contexts.size;
  }

  private extractActionable(tree: AXNodeSnapshot[]): AXNodeSnapshot[] {
    const result: AXNodeSnapshot[] = [];
    const traverse = (nodes: AXNodeSnapshot[]) => {
      for (const node of nodes) {
        if (node.isActionable) {
          result.push(node);
        }
        if (node.children && node.children.length > 0) {
          traverse(node.children);
        }
      }
    };
    traverse(tree);
    return result;
  }

  private extractForms(tree: AXNodeSnapshot[]): FormSnapshot[] {
    const forms: FormSnapshot[] = [];
    const traverse = (nodes: AXNodeSnapshot[]) => {
      for (const node of nodes) {
        if (node.role === 'form') {
          const fieldNames: string[] = [];
          if (node.children) {
            for (const child of node.children) {
              if (['textbox', 'searchbox', 'combobox', 'checkbox'].includes(child.role) && child.name) {
                fieldNames.push(child.name);
              }
            }
          }
          forms.push({
            id: node.nodeId,
            name: node.name,
            fieldNames,
          });
        }
        if (node.children && node.children.length > 0) {
          traverse(node.children);
        }
      }
    };
    traverse(tree);
    return forms;
  }
}
