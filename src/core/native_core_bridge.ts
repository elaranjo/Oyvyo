/**
 * NativeCoreBridge
 *
 * Ponte de integração de alta performance entre o Node/Electron e o módulo nativo em Rust (`crates/oyvyo-core`).
 * Inclui o binding para `NativeAgenticRuntime` e fallback automático em TypeScript para ambientes sem o addon compilado.
 */

import path from 'path';

export interface NativeAXNodePayload {
  nodeId: string;
  role: string;
  name?: string;
  description?: string;
  value?: string;
  isActionable: boolean;
}

export interface ScoredAXNodeResult {
  nodeId: string;
  score: number;
  matchReason: string;
}

export interface NativeAction {
  actionId: string;
  actionType: string;
  targetId?: number;
  x?: number;
  y?: number;
  value?: string;
  thought?: string;
}
export interface NativeDOMNode extends NativeAXNodePayload {
  targetId: number;
  boundingBox?: { x: number; y: number; width: number; height: number; centerX: number; centerY: number };
}
export interface NativeRuntime {
  classifyInstruction(instruction: string): 'DirectLocalAction' | 'ComplexCloudEscalation' | 'DirectChat';
  processDomNodes(nodes: NativeDOMNode[]): NativeDOMNode[];
  pushAction(action: NativeAction): void;
  popAction(): NativeAction | null;
  transitionState(state: string): void;
  getState(): { taskId: string; status: string; stepCount: number; activeUrl: string; errorMessage?: string };
  recordResult(action: NativeAction, summary: string, url: string): void;
  getHistory(): string;
  getL1StepCount(): number;
  saveSessionCheckpoint(sessionId: string, url: string, title: string, summary: string): number;
  openSessionMemory(dbPath: string): void;
}

export interface INativeCore {
  normalizeAxNode(role: string, name?: string): boolean;
  calculateSemanticRelevance(text: string, query: string): number;
  rankAxNodesByRelevance(
    nodes: NativeAXNodePayload[],
    query: string,
    limit?: number,
    minScore?: number
  ): ScoredAXNodeResult[];
  NativeAgenticRuntime?: new (taskId: string, maxSteps: number, cloud: boolean) => NativeRuntime;
}

class TypeScriptFallbackCore implements INativeCore {
  private readonly actionableRoles = new Set([
    'button',
    'link',
    'textbox',
    'searchbox',
    'checkbox',
    'combobox',
    'menuitem',
    'radio',
    'tab',
    'switch',
    'slider',
  ]);

  public normalizeAxNode(role: string, name?: string): boolean {
    const lowerRole = role.toLowerCase();
    return (
      this.actionableRoles.has(lowerRole) ||
      Boolean(name && lowerRole !== 'generic' && lowerRole !== 'none')
    );
  }

  public calculateSemanticRelevance(text: string, query: string): number {
    const textLower = text.trim().toLowerCase();
    const queryLower = query.trim().toLowerCase();
    if (!textLower || !queryLower) return 0.0;
    if (textLower === queryLower) return 1.0;
    if (textLower.includes(queryLower)) return 0.8;
    if (queryLower.includes(textLower)) return 0.8;

    const tWords = textLower.split(/[^a-zA-Z0-9]+/).filter(w => w.length >= 2);
    const qWords = queryLower.split(/[^a-zA-Z0-9]+/).filter(w => w.length >= 2);
    if (!tWords.length || !qWords.length) return 0.0;

    const matches = qWords.filter(q => tWords.includes(q)).length;
    return matches / qWords.length;
  }

  public rankAxNodesByRelevance(
    nodes: NativeAXNodePayload[],
    query: string,
    limit = 10,
    minScore = 0.25
  ): ScoredAXNodeResult[] {
    const results: ScoredAXNodeResult[] = [];
    for (const node of nodes) {
      let highestScore = 0;
      let reason = 'none';

      if (node.name) {
        const score = this.calculateSemanticRelevance(node.name, query);
        if (score > highestScore) {
          highestScore = score;
          reason = `name_match: ${node.name}`;
        }
      }
      if (node.description) {
        const score = this.calculateSemanticRelevance(node.description, query) * 0.95;
        if (score > highestScore) {
          highestScore = score;
          reason = `description_match: ${node.description}`;
        }
      }
      if (node.value) {
        const score = this.calculateSemanticRelevance(node.value, query) * 0.85;
        if (score > highestScore) {
          highestScore = score;
          reason = `value_match: ${node.value}`;
        }
      }
      const roleScore = this.calculateSemanticRelevance(node.role, query) * 0.7;
      if (roleScore > highestScore) {
        highestScore = roleScore;
        reason = `role_match: ${node.role}`;
      }

      if (node.isActionable && highestScore > 0.3) {
        highestScore = Math.min(1.0, highestScore + 0.05);
      }

      if (highestScore >= minScore) {
        results.push({
          nodeId: node.nodeId,
          score: Math.round(highestScore * 1000) / 1000,
          matchReason: reason,
        });
      }
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, limit);
  }
}

export class NativeCoreBridge {
  private static instance: INativeCore | null = null;
  private static isNative = false;

  public static getCore(): INativeCore {
    if (!this.instance) {
      try {
        const nativePath = path.resolve(__dirname, '../../crates/oyvyo-core/oyvyo-core.node');
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const nativeModule = require(nativePath);
        this.instance = nativeModule;
        this.isNative = true;
      } catch {
        this.instance = new TypeScriptFallbackCore();
        this.isNative = false;
      }
    }
    return this.instance ?? new TypeScriptFallbackCore();
  }

  public static isNativeAvailable(): boolean {
    this.getCore();
    return this.isNative;
  }

  public static createNativeRuntime(taskId: string, maxSteps = 25, isCloudEnabled = true): NativeRuntime | null {
    const core = this.getCore();
    if (core.NativeAgenticRuntime) {
      const runtime = new core.NativeAgenticRuntime(taskId, maxSteps, isCloudEnabled);
      if (typeof runtime.recordResult !== 'function') throw new Error('Core Rust desatualizado. Execute npm run build:native e reinicie o navegador.');
      return runtime;
    }
    return null;
  }
}
