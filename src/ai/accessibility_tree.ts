/**
 * AccessibilityTreeExtractor
 *
 * Extrai, poda e normaliza a árvore de acessibilidade do navegador via CDP (Accessibility.getFullAXTree),
 * resolvendo bounding boxes de nós acionáveis via DOM.getBoxModel para permitir targeting semântico instantâneo.
 */

import { AccessibilityRanking } from './accessibility_ranking';

export interface AXNodeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AXNodeSnapshot {
  nodeId: string;
  role: string;
  name?: string;
  description?: string;
  value?: string;
  backendDOMNodeId?: number;
  disabled?: boolean;
  focused?: boolean;
  bounds?: AXNodeBounds;
  center?: { x: number; y: number };
  isActionable: boolean;
  children?: AXNodeSnapshot[];
}

export interface AccessibilityTreeOptions {
  includeIgnored?: boolean;
  maxDepth?: number;
  resolveBounds?: boolean;
}

export const ACTIONABLE_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'checkbox',
  'combobox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'radio',
  'tab',
  'switch',
  'slider',
  'listbox',
  'option',
  'spinbutton',
  'treeitem',
]);

export const LANDMARK_ROLES = new Set([
  'heading',
  'navigation',
  'main',
  'form',
  'dialog',
  'alert',
  'banner',
  'complementary',
  'contentinfo',
  'region',
]);

export class AccessibilityTreeExtractor {
  private readonly ranking = new AccessibilityRanking();
  /**
   * Extrai e processa a árvore de acessibilidade usando o cliente CDP.
   */
  public async extractTree(
    client: any,
    options: AccessibilityTreeOptions = {},
  ): Promise<AXNodeSnapshot[]> {
    if (!client || !client.Accessibility) {
      throw new Error('[AccessibilityTreeExtractor] Cliente CDP inválido ou sem domínio Accessibility');
    }

    await client.Accessibility.enable().catch(() => {});
    if (options.resolveBounds !== false && client.DOM?.enable) {
      await client.DOM.enable().catch(() => {});
    }

    const axData = await client.Accessibility.getFullAXTree({
      depth: options.maxDepth ?? -1,
    });

    // Tenta extração via JS nativo em < 5ms se o Runtime estiver disponível
    if (client.Runtime?.evaluate) {
      try {
        const { EXTRACT_DOM_SNAPSHOT_JS } = await import('../scripts/extract_dom_snapshot.js');
        const evalResult = await client.Runtime.evaluate({
          expression: EXTRACT_DOM_SNAPSHOT_JS,
          returnByValue: true,
        });

        if (evalResult?.result?.value?.nodes) {
          const fastResult = evalResult.result.value.nodes.map((n: any) => ({
            nodeId: n.node_id,
            role: n.role,
            name: n.name,
            description: n.description,
            value: n.value,
            isActionable: true,
            bounds: n.bounding_box ? {
              x: n.bounding_box.x,
              y: n.bounding_box.y,
              width: n.bounding_box.width,
              height: n.bounding_box.height,
            } : undefined,
            center: n.bounding_box ? {
              x: n.bounding_box.center_x,
              y: n.bounding_box.center_y,
            } : undefined,
          }));

          if (fastResult.length > 0) {
            return fastResult;
          }
        }
      } catch (err) {
        console.warn('[AccessibilityTreeExtractor] Fast DOM eval fallback for CDP:', err);
      }
    }

    const rawNodes = (axData && axData.nodes) || [];
    if (!Array.isArray(rawNodes) || rawNodes.length === 0) {
      return [];
    }

    const nodeMap = new Map<string, AXNodeSnapshot>();
    const childIdMap = new Map<string, string[]>();

    // 1. Mapeia nós crus para snapshots preliminares
    for (const raw of rawNodes) {
      if (raw.ignored && !options.includeIgnored) {
        continue;
      }

      const role = (raw.role?.value || raw.role || 'generic').toLowerCase();
      const name = raw.name?.value ?? raw.name ?? undefined;
      const description = raw.description?.value ?? raw.description ?? undefined;
      const value = raw.value?.value ?? raw.value ?? undefined;
      const backendDOMNodeId = raw.backendDOMNodeId;

      let disabled = false;
      let focused = false;

      if (Array.isArray(raw.properties)) {
        for (const prop of raw.properties) {
          if (prop.name === 'disabled' && prop.value?.value === true) disabled = true;
          if (prop.name === 'focused' && prop.value?.value === true) focused = true;
        }
      }

      const isActionable =
        ACTIONABLE_ROLES.has(role) ||
        Boolean(name && role !== 'generic' && role !== 'none' && role !== 'rootwebarea' && role !== 'webarea');

      const snapshot: AXNodeSnapshot = {
        nodeId: String(raw.nodeId),
        role,
        name: typeof name === 'string' ? name.trim() : undefined,
        description: typeof description === 'string' ? description.trim() : undefined,
        value: typeof value === 'string' ? value.trim() : undefined,
        backendDOMNodeId: typeof backendDOMNodeId === 'number' ? backendDOMNodeId : undefined,
        disabled,
        focused,
        isActionable,
      };

      nodeMap.set(snapshot.nodeId, snapshot);

      if (Array.isArray(raw.childIds)) {
        childIdMap.set(snapshot.nodeId, raw.childIds.map(String));
      }
    }

    // 2. Resolve Bounding Boxes para nós acionáveis com backendDOMNodeId
    if (options.resolveBounds !== false && client.DOM?.getBoxModel) {
      for (const snapshot of nodeMap.values()) {
        if (snapshot.isActionable && snapshot.backendDOMNodeId) {
          try {
            const box = await client.DOM.getBoxModel({ backendNodeId: snapshot.backendDOMNodeId });
            if (box?.model?.content && Array.isArray(box.model.content) && box.model.content.length >= 8) {
              const [x1, y1, x2, y2, x3, y3, x4, y4] = box.model.content;
              const minX = Math.min(x1, x2, x3, x4);
              const minY = Math.min(y1, y2, y3, y4);
              const maxX = Math.max(x1, x2, x3, x4);
              const maxY = Math.max(y1, y2, y3, y4);
              const width = Math.max(0, maxX - minX);
              const height = Math.max(0, maxY - minY);

              if (width > 0 && height > 0) {
                snapshot.bounds = { x: minX, y: minY, width, height };
                snapshot.center = {
                  x: Math.round(minX + width / 2),
                  y: Math.round(minY + height / 2),
                };
              }
            }
          } catch {
            // Se o elemento não tiver box model (ex: display: contents ou desconectado), continua
          }
        }
      }
    }

    // 3. Monta a hierarquia podada
    const rootNodes: AXNodeSnapshot[] = [];
    const referencedChildren = new Set<string>();

    for (const [parentId, childIds] of childIdMap.entries()) {
      const parent = nodeMap.get(parentId);
      if (!parent) continue;

      const children: AXNodeSnapshot[] = [];
      for (const childId of childIds) {
        const child = nodeMap.get(childId);
        if (child) {
          children.push(child);
          referencedChildren.add(childId);
        }
      }
      if (children.length > 0) {
        parent.children = children;
      }
    }

    for (const [id, node] of nodeMap.entries()) {
      if (!referencedChildren.has(id)) {
        rootNodes.push(node);
      }
    }

    return rootNodes;
  }

  /**
   * Coleta todos os nós acionáveis (folhas ou elementos interativos) de forma linear.
   */
  public flattenActionableNodes(nodes: AXNodeSnapshot[]): AXNodeSnapshot[] {
    const result: AXNodeSnapshot[] = [];

    const traverse = (nodeList: AXNodeSnapshot[]) => {
      for (const node of nodeList) {
        if (node.isActionable) {
          result.push(node);
        }
        if (node.children && node.children.length > 0) {
          traverse(node.children);
        }
      }
    };

    traverse(nodes);
    return result;
  }

  /**
   * Localiza um nó acionável por papel e correspondência de nome (string ou RegExp).
   */
  public findNodeByRoleAndName(
    nodes: AXNodeSnapshot[],
    role: string,
    namePattern: string | RegExp,
  ): AXNodeSnapshot | undefined {
    const actionable = this.flattenActionableNodes(nodes);
    const targetRole = role.toLowerCase();

    return actionable.find((node) => {
      if (node.role !== targetRole) return false;
      if (!node.name) return false;
      if (typeof namePattern === 'string') {
        return node.name.toLowerCase().includes(namePattern.toLowerCase());
      }
      return namePattern.test(node.name);
    });
  }

  /**
   * Ranqueia nós acionáveis por relevância semântica usando o motor nativo / fallback.
   */
  public rankNodesByQuery(
    nodes: AXNodeSnapshot[],
    query: string,
    limit = 5,
    minScore = 0.25
  ): Array<{ node: AXNodeSnapshot; score: number; matchReason: string }> {
    const actionable = this.flattenActionableNodes(nodes);
    if (!actionable.length || !query.trim()) return [];

    const nativePayload = actionable.map((n) => ({
      nodeId: n.nodeId,
      role: n.role,
      name: n.name,
      description: n.description,
      value: n.value,
      isActionable: n.isActionable,
    }));

    const ranked = this.ranking.rankAxNodesByRelevance(nativePayload, query, limit, minScore);

    const nodeMap = new Map(actionable.map((n) => [n.nodeId, n]));
    const results: Array<{ node: AXNodeSnapshot; score: number; matchReason: string }> = [];

    for (const r of ranked) {
      const node = nodeMap.get(r.nodeId);
      if (node) {
        results.push({
          node,
          score: r.score,
          matchReason: r.matchReason,
        });
      }
    }

    return results;
  }
}
