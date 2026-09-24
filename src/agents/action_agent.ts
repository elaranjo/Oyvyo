import type WebSocket from 'ws';
import { AIControl, ControlMode } from '../ai/ai_control_mode';
import { HumanInteraction } from '../ai/human_interaction';
import type { BrowserManager } from '../core/browser_manager';
import type { VisualPerceptionLayer } from '../ai/visual_perception';
import { ActionQueue, type ActionQueueSnapshot } from './action_queue';
import { AccessibilityTreeExtractor, type AXNodeSnapshot } from '../ai/accessibility_tree';
import { CdpInputDispatcher } from '../ai/cdp_input';
import { DecisionGate } from '../ai/decision_gate';
import { t } from '../i18n/i18n';

export type ActionCommand =
  | {
    type: 'click';
    data: {
      x?: number;
      y?: number;
      id?: number;
      axNodeId?: string;
      role?: string;
      name?: string;
      button?: 'left' | 'right' | 'middle';
      selector?: string;
      sensitive?: boolean;
    };
  }
  | {
    type: 'move';
    data:
    | {
      x: number;
      y: number;
      relative?: false;
    }
    | {
      dx: number;
      dy: number;
      relative: true;
    };
  }
  | {
    type: 'hover';
    data: {
      id?: number;
      x?: number;
      y?: number;
    };
  }
  | {
    type: 'selectOption';
    data: {
      id?: number;
      value: string;
    };
  }
  | {
    type: 'keyPress';
    data: {
      key: string;
      modifiers?: number;
    };
  }
  | {
    type: 'scroll';
    data: {
      amount?: number;
      direction?: 'up' | 'down';
    };
  }
  | {
    type: 'replaceText';
    data: {
      id?: number;
      axNodeId?: string;
      role?: string;
      name?: string;
      text: string;
      submit?: boolean;
      x?: number;
      y?: number;
    };
  }
  | {
    type: 'type';
    data: {
      id?: number;
      axNodeId?: string;
      role?: string;
      name?: string;
      text: string;
      submit?: boolean;
      x?: number;
      y?: number;
    };
  }
  | {
    type: 'toggleMode';
    data: {
      mode: ControlMode;
    };
  }
  | {
    type: 'navigate';
    data: {
      url: string;
    };
  }
  | {
    type: 'goBack';
    data?: Record<string, never>;
  }
  | {
    type: 'goForward';
    data?: Record<string, never>;
  }
  | {
    type: 'reload';
    data?: Record<string, never>;
  }
  | {
    type: 'checkCDP';
    data?: Record<string, never>;
  }
  | {
    type: 'clickId';
    data: {
      id: number;
      sensitive?: boolean;
    };
  }
  | {
    type: 'inspectScreen';
    data: {
      query: string;
    };
  }
  | {
    type: 'macroAction';
    data: {
      name: string;
      actions: ActionCommand[];
      stopOnError?: boolean;
    };
  };

export interface ActionAgentOptions {
  aiControl: AIControl;
  humanInteraction: HumanInteraction;
  browserManager?: BrowserManager;
  visualPerception?: VisualPerceptionLayer;
  decisionGate?: DecisionGate;
  statusPublisher?: (payload: ActionAgentStatusPayload) => void;
}

export interface ActionAgentStatusPayload {
  type?: string;
  mode?: ControlMode;
  lastAction?: string;
  busy?: boolean;
  queue?: ActionQueueSnapshot;
  [key: string]: unknown;
}

/**
 * ActionAgent receives high level textual or structured commands and routes them to
 * simulated DOM input via CDP primitives. All mouse and keyboard input executes in
 * viewport coordinates.
 */
export class ActionAgent {
  private readonly aiControl: AIControl;
  private readonly humanInteraction: HumanInteraction;
  private readonly browserManager?: BrowserManager;
  public visualPerception?: VisualPerceptionLayer;
  public decisionGate?: DecisionGate;
  private readonly sockets = new Set<WebSocket>();
  private readonly publishStatus?: (payload: ActionAgentStatusPayload) => void;
  private pointerPosition = { x: 0, y: 0 };
  private readonly actionQueue: ActionQueue;
  public readonly accessibilityExtractor: AccessibilityTreeExtractor = new AccessibilityTreeExtractor();
  public readonly cdpInputDispatcher: CdpInputDispatcher = new CdpInputDispatcher();
  private lastAction?: string;
  private lastQueueSnapshot?: ActionQueueSnapshot;
  private lastEvidence?: { kind: 'cdp' | 'dom'; detail: string; targetCoords?: { x: number; y: number } };

  public getLastEvidence(): { kind: 'cdp' | 'dom'; detail: string; targetCoords?: { x: number; y: number } } | undefined {
    return this.lastEvidence;
  }

  public async invalidateCoordinates(): Promise<void> {
    if (typeof this.visualPerception?.unmarkElements === 'function') {
      await this.visualPerception.unmarkElements();
    }
  }

  constructor(options: ActionAgentOptions) {
    this.aiControl = options.aiControl;
    this.humanInteraction = options.humanInteraction;
    this.browserManager = options.browserManager;
    this.visualPerception = options.visualPerception;
    this.decisionGate = options.decisionGate;
    this.publishStatus = options.statusPublisher;

    this.actionQueue = new ActionQueue(async (command) => this.performCommand(command), {
      maxHistory: 50,
    });
    this.actionQueue.onSnapshot((snapshot) => {
      this.lastQueueSnapshot = snapshot;
      this.emitStatus({ queue: snapshot });
    });
    this.emitStatus();
  }

  public attachWebSocket(socket: WebSocket): void {
    this.sockets.add(socket);
    socket.on('message', async (event) => {
      try {
        const payload = JSON.parse(event.toString());
        if (payload.type === 'chat' && typeof payload.text === 'string') {
          await this.interpret(payload.text);
        } else if (payload.type === 'action' && payload.command) {
          await this.execute(payload.command as ActionCommand);
        }
      } catch (error) {
        console.warn('[ActionAgent] Failed to handle socket message', error);
      }
    });
    socket.on('close', () => this.sockets.delete(socket));
  }

  public async interpret(message: string): Promise<ActionCommand | null> {
    console.warn('[ActionAgent] Programmatic interpretation is disabled. Use the LLM planning flow.', message);
    return null;
  }

  public async execute(command: ActionCommand): Promise<void> {
    await this.actionQueue.enqueue(command);
  }

  /** Executes only independent, read-only probes concurrently. Mutating browser
   * commands intentionally remain on the serial action queue. */
  public async executeParallel(commands: ActionCommand[]): Promise<void> {
    if (commands.some((command) => command.type !== 'checkCDP')) {
      throw new Error('Parallel execution is restricted to read-only checkCDP probes');
    }
    await Promise.all(commands.map((command) => this.performCommand(command)));
  }

  private emitStatus(extra: Partial<ActionAgentStatusPayload> = {}): void {
    const snapshot =
      extra.queue ?? this.lastQueueSnapshot ?? this.actionQueue.snapshot();
    if (snapshot) {
      this.lastQueueSnapshot = snapshot;
    }

    const busy =
      extra.busy ??
      (snapshot ? snapshot.isProcessing || snapshot.pending.length > 0 : false);

    const payload: ActionAgentStatusPayload = {
      type: 'status',
      mode: (extra.mode as ControlMode | undefined) ?? this.aiControl.getMode(),
      lastAction: extra.lastAction ?? this.lastAction,
      busy,
      queue: snapshot,
      ...extra,
    };
    this.publishStatus?.(payload);
  }

  private async updateCursor(x: number, y: number, action: 'move' | 'click' | 'type' = 'move'): Promise<void> {
    if (typeof this.visualPerception?.updateVirtualCursor === 'function') {
      try {
        await this.visualPerception.updateVirtualCursor(x, y, action);
      } catch {
        // ignore cursor visual update errors
      }
    }
  }

  public async setCursorLoading(loading: boolean): Promise<void> {
    if (typeof (this.visualPerception as any)?.setCursorLoading === 'function') {
      try {
        await (this.visualPerception as any).setCursorLoading(loading, this.pointerPosition.x, this.pointerPosition.y);
      } catch {
        // ignore
      }
    }
  }

  public async scheduleCursorDismissal(delayMs = 5000): Promise<void> {
    if (typeof (this.visualPerception as any)?.scheduleCursorDismissal === 'function') {
      try {
        await (this.visualPerception as any).scheduleCursorDismissal(delayMs);
      } catch {
        // ignore
      }
    }
  }

  private async performCommand(command: ActionCommand): Promise<void> {
    let lastAction: string = command.type;

    const forbiddenTypes = ['resize', 'windowResize', 'maximize', 'unmaximize', 'minimize', 'fullscreen'];
    if (forbiddenTypes.includes((command as any).type)) {
      throw new Error('[ActionAgent] Window resizing is strictly forbidden.');
    }

    // Ensure CDP connection is alive before attempting actions
    if (this.browserManager) {
      await this.browserManager.ensureConnection();
    }

    if (this.decisionGate && !this.decisionGate.isCircuitOpen()) {
      try {
        const cmdData = (command as any).data || {};
        const preCheck = await this.decisionGate.evaluatePrecondition({
          actionType: command.type,
          targetName: cmdData.name,
          targetRole: cmdData.role,
        });
        if (!preCheck.proceed) {
          throw new Error(`[ActionAgent] Action blocked by DecisionGate precondition: ${command.type}`);
        }
      } catch (err: any) {
        if (err?.message?.includes('Action blocked by DecisionGate')) {
          throw err;
        }
      }
    }

    switch (command.type) {
      case 'move':
        if ('relative' in command.data && command.data.relative) {
          const { dx, dy } = command.data;
          this.pointerPosition = {
            x: this.pointerPosition.x + dx,
            y: this.pointerPosition.y + dy,
          };
          await this.updateCursor(this.pointerPosition.x, this.pointerPosition.y, 'move');
          await this.humanInteraction.moveMouse(
            this.pointerPosition.x,
            this.pointerPosition.y,
          );
        } else if ('x' in command.data && 'y' in command.data) {
          const { x, y } = command.data as { x: number; y: number };
          this.pointerPosition = { x, y };
          await this.updateCursor(x, y, 'move');
          await this.humanInteraction.moveMouse(x, y);
        }
        break;

      case 'hover': {
        const { id, x, y } = command.data;
        let targetX = x;
        let targetY = y;

        if (typeof id === 'number' && !this.visualPerception) {
          throw new Error(`${t('actionagent.visualperception_unavailable')}; cannot resolve visual element ID ${id}`);
        }
        if (typeof id === 'number' && this.visualPerception) {
          const el = this.visualPerception.getElementById(id);
          if (!el) {
            throw new Error(`[ActionAgent] Visual element ID ${id} is no longer available; use an ID from the current observation`);
          }
          targetX = el.center.x;
          targetY = el.center.y;
        }

        if (typeof targetX !== 'number' || typeof targetY !== 'number') {
          throw new Error('[ActionAgent] Hover requires a visual element ID or explicit coordinates');
        }
        this.pointerPosition = { x: targetX, y: targetY };
        await this.updateCursor(targetX, targetY, 'move');
        await this.humanInteraction.hover(targetX, targetY);
        lastAction = `hover:${targetX},${targetY}`;
        break;
      }

      case 'selectOption': {
        const { id, value } = command.data;
        if (typeof id === 'number' && this.visualPerception) {
          const el = this.visualPerception.getElementById(id);
          if (!el) {
            throw new Error(`[ActionAgent] Visual element ID ${id} is no longer available; use an ID from the current observation`);
          }
          if (el.disabled) {
            throw new Error(`[ActionAgent] Visual element ID ${id} is disabled; choose an enabled element from the current observation`);
          }
          await this.humanInteraction.click(el.center.x, el.center.y, 'left');
        } else if (typeof id === 'number') {
          throw new Error(`${t('actionagent.visualperception_unavailable')}; cannot resolve visual element ID ${id}`);
        }
        const selected = await this.humanInteraction.selectOption(value);
        if (!selected) {
          throw new Error('[ActionAgent] No select element is focused; choose the observed select element before selecting an option');
        }
        lastAction = `selectOption:${value}`;
        break;
      }

      case 'keyPress': {
        const { key, modifiers = 0 } = command.data;
        await this.humanInteraction.pressKey(key, modifiers);
        lastAction = `keyPress:${key}`;
        break;
      }

      case 'click': {
        const { x, y, button = 'left', selector, id, axNodeId, role, name } = command.data;

        if (selector) {
          throw new Error(`Selector-based clicking is forbidden in Visual Mode: ${selector}`);
        }

        // 1. Resolução Semântica Primária via Árvore de Acessibilidade (AX Tree)
        const cdpClient = typeof this.browserManager?.getClient === 'function'
          ? this.browserManager.getClient()
          : undefined;
        if (cdpClient && (axNodeId || (role && name))) {
          try {
            const tree = await this.accessibilityExtractor.extractTree(cdpClient);
            let targetNode: AXNodeSnapshot | undefined;
            if (axNodeId) {
              const actionable = this.accessibilityExtractor.flattenActionableNodes(tree);
              targetNode = actionable.find((n) => n.nodeId === axNodeId);
            } else if (role && name) {
              targetNode = this.accessibilityExtractor.findNodeByRoleAndName(tree, role, name);
            }

            if (targetNode && (targetNode.center || targetNode.bounds)) {
              const result = await this.cdpInputDispatcher.clickNode(cdpClient, targetNode, { button });
              this.pointerPosition = { x: result.x, y: result.y };
              this.lastEvidence = {
                kind: 'cdp',
                detail: `Semantic AX Tree click dispatched on [${targetNode.role} "${targetNode.name || ''}"] at (${result.x}, ${result.y})`,
                targetCoords: { x: result.x, y: result.y },
              };
              await this.invalidateCoordinates();
              await new Promise((resolve) => setTimeout(resolve, 200));
              break;
            }
          } catch (err) {
            console.warn('[ActionAgent] Semantic AX Tree click fallback to visual:', err);
          }
        }

        let targetX: number;
        let targetY: number;

        if (typeof x === 'number' && typeof y === 'number') {
          targetX = x;
          targetY = y;
        } else if (typeof id === 'number' && this.visualPerception) {
          const element = this.visualPerception.getElementById(id);
          if (element) {
            targetX = element.center.x;
            targetY = element.center.y;
          } else {
            throw new Error(t('actionagent.click_missing_coords'));
          }
        } else {
          throw new Error(t('actionagent.click_missing_coords'));
        }

        // Normalização Retina 2x se a coordenada ultrapassar o viewport CSS
        if (typeof id !== 'number' && this.browserManager && typeof this.browserManager.evaluate === 'function') {
          const dims = await this.browserManager.evaluate<{ width: number; height: number; dpr: number }>(`(() => ({
            width: window.innerWidth,
            height: window.innerHeight,
            dpr: window.devicePixelRatio || 1
          }))()`).catch(() => null);

          if (dims && dims.width > 0 && dims.height > 0) {
            if (targetX > dims.width && dims.dpr > 1 && (targetX / dims.dpr) <= dims.width) {
              console.log(`[ActionAgent] 🔍 Normalizando coordenada Retina 2x: (${targetX}, ${targetY}) -> (${Math.round(targetX / dims.dpr)}, ${Math.round(targetY / dims.dpr)})`);
              targetX = Math.round(targetX / dims.dpr);
              targetY = Math.round(targetY / dims.dpr);
            }
          }
        }

        // Snap magnético: alinha coordenadas manuais para o centro do elemento interativo mais próximo
        if (typeof id !== 'number' && this.visualPerception?.findElementNear) {
          const nearEl = this.visualPerception.findElementNear(targetX, targetY, 48);
          if (nearEl?.center && typeof nearEl.center.x === 'number' && typeof nearEl.center.y === 'number') {
            console.log(`[ActionAgent] 🧲 Snap magnético de clique: (${targetX}, ${targetY}) -> (${nearEl.center.x}, ${nearEl.center.y}) [${nearEl.tagName} "${nearEl.text || ''}"]`);
            targetX = nearEl.center.x;
            targetY = nearEl.center.y;
          }
        }

        if (this.visualPerception) {
          await this.visualPerception.visualizeClick(targetX, targetY);
        }

        this.pointerPosition = { x: targetX, y: targetY };
        await this.updateCursor(targetX, targetY, 'click');
        await this.humanInteraction.moveMouse(targetX, targetY);
        // Prioritize hardware mouse event via CDP Input.dispatchMouseEvent
        await this.humanInteraction.click(targetX, targetY, button);

        // Immediate post-click evidence and coordinate invalidation
        this.lastEvidence = {
          kind: 'cdp',
          detail: `Physical CDP click dispatched at (${targetX}, ${targetY}) button=${button}`,
          targetCoords: { x: targetX, y: targetY },
        };
        await this.invalidateCoordinates();

        await new Promise((resolve) => setTimeout(resolve, 350));
        break;
      }

      case 'clickId': {
        const { id } = command.data;

        if (!this.visualPerception) {
          throw new Error(`${t('actionagent.visualperception_unavailable')}; cannot resolve visual element ID ${id}`);
        }

        const element = this.visualPerception.getElementById(id);
        if (!element) {
          console.warn(`[ActionAgent] Could not find element with ID ${id}`);
          throw new Error(`[ActionAgent] Visual element ID ${id} is no longer available; use an ID from the current observation`);
        }

        const targetX = element.center.x;
        const targetY = element.center.y;

        console.log(`[ActionAgent] Clicking ID ${id} (<${element.tagName}>) at (${targetX}, ${targetY})`);

        await this.visualPerception.visualizeClick(targetX, targetY);

        this.pointerPosition = { x: targetX, y: targetY };
        await this.updateCursor(targetX, targetY, 'click');
        await this.humanInteraction.moveMouse(targetX, targetY);
        // Prioritize hardware mouse event via CDP Input.dispatchMouseEvent
        await this.humanInteraction.click(targetX, targetY, 'left');

        // Dispatch direct DOM click on target xpath if present to reliably trigger SPA event listeners
        if (element.xpath && this.browserManager) {
          await this.browserManager.evaluate(`
            (() => {
              try {
                const xpath = ${JSON.stringify(element.xpath)};
                const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
                const node = result.singleNodeValue;
                if (node) {
                  if (typeof node.click === 'function') node.click();
                  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
                }
              } catch {}
            })()
          `).catch(() => {});
        }

        // Immediate post-click evidence and coordinate invalidation
        this.lastEvidence = {
          kind: 'cdp',
          detail: `Physical CDP click dispatched at (${targetX}, ${targetY}) for element ID ${id}`,
          targetCoords: { x: targetX, y: targetY },
        };
        await this.invalidateCoordinates();

        await new Promise((resolve) => setTimeout(resolve, 350));
        break;
      }

      case 'scroll': {
        const rawAmount = typeof command.data?.amount === 'number' ? command.data.amount : 400;
        const direction = command.data?.direction;
        let finalAmount = rawAmount;
        if (direction === 'up') {
          finalAmount = -Math.abs(rawAmount);
        } else if (direction === 'down') {
          finalAmount = Math.abs(rawAmount);
        }
        await this.humanInteraction.scrollSmooth(finalAmount);
        await this.invalidateCoordinates();
        await this.visualPerception?.markInteractiveElements();
        break;
      }

      case 'replaceText': {
        const { text, submit, id, x, y, axNodeId } = command.data;
        console.log(`[ActionAgent] Replacing text with "${text}" (submit: ${submit}${id !== undefined ? `, id: ${id}` : ''}${axNodeId ? `, axNodeId: ${axNodeId}` : ''}${x !== undefined && y !== undefined ? `, at: (${x}, ${y})` : ''}) via CDP`);
        const focused = await this.ensureEditableFocus(id, { x, y }, axNodeId);
        if (!focused) {
          throw new Error('[ActionAgent] No editable element available for text input');
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
        await this.humanInteraction.replaceText(text);
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (submit) {
          await this.humanInteraction.pressEnter();
          lastAction = `${lastAction}:submit`;
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        break;
      }

      case 'type': {
        const { text, submit, id, x, y, axNodeId } = command.data;
        console.log(`[ActionAgent] Typing "${text}" (submit: ${submit}${id !== undefined ? `, id: ${id}` : ''}${axNodeId ? `, axNodeId: ${axNodeId}` : ''}${x !== undefined && y !== undefined ? `, at: (${x}, ${y})` : ''}) via CDP`);
        const focused = await this.ensureEditableFocus(id, { x, y }, axNodeId);
        if (!focused) {
          throw new Error('[ActionAgent] No editable element available for text input');
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
        const hasExisting = await this.hasExistingText();
        if (submit && hasExisting) {
          await this.humanInteraction.replaceText(text);
        } else {
          await this.humanInteraction.typeText(text);
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (submit) {
          await this.humanInteraction.pressEnter();
          lastAction = `${lastAction}:submit`;
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        break;
      }

      case 'toggleMode': {
        const { mode: requestedMode } = command.data;
        this.aiControl.setMode(requestedMode);
        lastAction = `toggleMode:${requestedMode}`;
        break;
      }

      case 'navigate': {
        const { url } = command.data;
        if (this.browserManager) {
          const cdp = await this.browserManager.ensureConnection();
          if (cdp) {
            await cdp.Page.enable();
            await cdp.Page.navigate({ url });
            await this.visualPerception?.markInteractiveElements();
            lastAction = `navigate:${url}`;
          }
        }
        break;
      }

      case 'goBack': {
        if (this.browserManager) {
          const cdp = await this.browserManager.ensureConnection();
          if (cdp) {
            const history = await cdp.Page.getNavigationHistory();
            if (history.currentIndex > 0) {
              await cdp.Page.navigateToHistoryEntry({
                entryId: history.entries[history.currentIndex - 1].id,
              });
              await this.visualPerception?.markInteractiveElements();
              lastAction = 'goBack';
            }
          }
        }
        break;
      }

      case 'goForward': {
        if (this.browserManager) {
          const cdp = await this.browserManager.ensureConnection();
          if (cdp) {
            const history = await cdp.Page.getNavigationHistory();
            if (history.currentIndex < history.entries.length - 1) {
              await cdp.Page.navigateToHistoryEntry({
                entryId: history.entries[history.currentIndex + 1].id,
              });
              await this.visualPerception?.markInteractiveElements();
              lastAction = 'goForward';
            }
          }
        }
        break;
      }

      case 'reload': {
        if (this.browserManager) {
          const cdp = await this.browserManager.ensureConnection();
          if (cdp) {
            await cdp.Page.reload();
            await this.visualPerception?.markInteractiveElements();
            lastAction = 'reload';
          }
        }
        break;
      }

      case 'checkCDP': {
        const connected = this.browserManager ? !!(await this.browserManager.ensureConnection()) : false;
        this.publishStatus?.({ type: 'cdpStatus', connected });
        lastAction = 'checkCDP';
        break;
      }

      case 'inspectScreen': {
        lastAction = `inspectScreen:${command.data.query}`;
        break;
      }

      case 'macroAction': {
        const { actions, stopOnError } = command.data;
        for (const subCmd of actions) {
          try {
            await this.performCommand(subCmd);
          } catch (err) {
            if (stopOnError !== false) {
              throw err;
            }
          }
        }
        lastAction = `macroAction:${command.data.name}`;
        break;
      }

      default:
        console.warn('[ActionAgent] Unknown command received', command);
    }

    this.lastAction = lastAction;
    this.emitStatus();
  }

  private async ensureEditableFocus(id?: number, coords?: { x?: number; y?: number }, axNodeId?: string): Promise<boolean> {
    if (axNodeId && this.browserManager) {
      const cdpClient = typeof this.browserManager.getClient === 'function'
        ? this.browserManager.getClient()
        : undefined;
      if (cdpClient) {
        try {
          const tree = await this.accessibilityExtractor.extractTree(cdpClient);
          const actionable = this.accessibilityExtractor.flattenActionableNodes(tree);
          const targetNode = actionable.find((n) => n.nodeId === axNodeId);
          if (targetNode && (targetNode.center || targetNode.bounds)) {
            const res = await this.cdpInputDispatcher.clickNode(cdpClient, targetNode);
            this.pointerPosition = { x: res.x, y: res.y };
            return true;
          }
        } catch (err) {
          console.warn('[ActionAgent] Semantic AX Tree focus fallback to coordinates:', err);
        }
      }
    }

    if (typeof coords?.x === 'number' && typeof coords?.y === 'number') {
      let targetX = coords.x;
      let targetY = coords.y;

      // Normalização Retina 2x se a coordenada ultrapassar o viewport CSS
      if (this.browserManager && typeof this.browserManager.evaluate === 'function') {
        const dims = await this.browserManager.evaluate<{ width: number; height: number; dpr: number }>(`(() => ({
          width: window.innerWidth,
          height: window.innerHeight,
          dpr: window.devicePixelRatio || 1
        }))()`).catch(() => null);

        if (dims && dims.width > 0 && dims.height > 0) {
          if (targetX > dims.width && dims.dpr > 1 && (targetX / dims.dpr) <= dims.width) {
            console.log(`[ActionAgent] 🔍 Normalizando coordenada Retina 2x para foco: (${targetX}, ${targetY}) -> (${Math.round(targetX / dims.dpr)}, ${Math.round(targetY / dims.dpr)})`);
            targetX = Math.round(targetX / dims.dpr);
            targetY = Math.round(targetY / dims.dpr);
          }
        }
      }

      // Snap magnético para o elemento editável/interativo mais próximo
      if (this.visualPerception?.findElementNear) {
        const nearEl = this.visualPerception.findElementNear(targetX, targetY, 48);
        if (nearEl?.center && typeof nearEl.center.x === 'number' && typeof nearEl.center.y === 'number') {
          targetX = nearEl.center.x;
          targetY = nearEl.center.y;
        }
      }

      this.pointerPosition = { x: targetX, y: targetY };
      await this.updateCursor(targetX, targetY, 'click');
      await this.humanInteraction.moveMouse(targetX, targetY);
      await this.humanInteraction.click(targetX, targetY, 'left');
      if (this.visualPerception) {
        await this.visualPerception.visualizeClick(targetX, targetY);
      }

      if (this.browserManager) {
        try {
          await this.browserManager.evaluate(`(() => {
            const hit = document.elementFromPoint(${targetX}, ${targetY});
            const target = hit && (
              hit.closest?.('[contenteditable]:not([contenteditable="false"]), [role="textbox"], textarea, input, .ql-editor, .editor-content, [data-placeholder]') ||
              hit.querySelector?.('input:not([type="hidden"]), textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]') ||
              hit.closest?.('div, form, [class*="container" i], [class*="field" i], [class*="input" i], [class*="box" i]')?.querySelector?.('input:not([type="hidden"]), textarea, [role="textbox"]') ||
              hit.parentElement?.querySelector?.('input:not([type="hidden"]), textarea, [role="textbox"]') ||
              hit
            );
            if (target) {
              if (typeof target.focus === 'function') {
                target.focus();
              }
              if (typeof target.click === 'function') {
                target.click();
              }
              try {
                target.dispatchEvent(new Event('focus', { bubbles: true }));
                target.dispatchEvent(new Event('focusin', { bubbles: true }));
              } catch {}
              if (target.isContentEditable) {
                try {
                  const range = document.createRange();
                  range.selectNodeContents(target);
                  range.collapse(false);
                  const sel = window.getSelection();
                  if (sel) {
                    sel.removeAllRanges();
                    sel.addRange(range);
                  }
                } catch {}
              }
            }
          })()`);
        } catch (err) {
          console.warn('[ActionAgent] Falha na ativação de foco para coordenadas:', err);
        }
      }

      return true;
    }

    if (typeof id === 'number' && this.visualPerception) {
      const element = this.visualPerception.getElementById(id);
      const nonEditableInputTypes = new Set([
        'hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color',
      ]);
      const tagName = element?.tagName.toLowerCase();
      const isEditable = Boolean(element?.editable ?? (
        element && (
          tagName === 'textarea' ||
          (tagName === 'input' && !nonEditableInputTypes.has(element.inputType ?? ''))
        )
      ));
      if (!element) {
        throw new Error(`[ActionAgent] Visual element ID ${id} is no longer available; use an ID from the current observation`);
      }
      if (element.disabled) {
        throw new Error(`[ActionAgent] Visual element ID ${id} is disabled; choose an enabled element from the current observation`);
      }
      if (!isEditable) {
        const semantic = [element.tagName, element.inputType ? `type=${element.inputType}` : '', element.role ? `role=${element.role}` : '', element.name ? `name=${element.name}` : ''].filter(Boolean).join(' ');
        throw new Error(`[ActionAgent] Visual element ID ${id} is not editable (${semantic}); choose a current editable element for text input`);
      }
      if (element) {
        const targetX = element.center.x;
        const targetY = element.center.y;
        this.pointerPosition = { x: targetX, y: targetY };
        await this.updateCursor(targetX, targetY, 'click');
        await this.humanInteraction.moveMouse(targetX, targetY);
        await this.humanInteraction.click(targetX, targetY, 'left');
        if (this.browserManager && element.xpath) {
          try {
            await this.browserManager.evaluate(`(() => {
              try {
                const el = document.evaluate(${JSON.stringify(element.xpath)}, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                if (el && typeof el.focus === 'function') {
                  el.focus();
                }
              } catch {}
            })()`);
          } catch {
            // ignore evaluate error
          }
        }
        return true;
      }
    }

    if (typeof id === 'number') {
      throw new Error(`[ActionAgent] Visual element ID ${id} cannot be resolved; use an ID from the current observation`);
    }

    if (!this.browserManager) {
      return true;
    }

    try {
      const result = await this.browserManager.evaluate<{ focused: boolean; clickTarget?: { x: number; y: number } }>(`(() => {
        const nonEditableTypes = new Set(['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color']);
        const isEditable = (el) => Boolean(el && (
          (el.tagName === 'INPUT' && !nonEditableTypes.has((el.getAttribute('type') || '').toLowerCase())) ||
          el.tagName === 'TEXTAREA' ||
          el.isContentEditable ||
          el.getAttribute('role') === 'textbox' ||
          (el.hasAttribute('contenteditable') && el.getAttribute('contenteditable') !== 'false') ||
          el.closest?.('[contenteditable]:not([contenteditable="false"]), [role="textbox"], textarea, input')
        ));
        const isDisabled = (el) => Boolean(el && (('disabled' in el && el.disabled) || el.getAttribute('aria-disabled') === 'true'));
        const isVisible = (el) => {
          if (!el) return false;
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return rect.width > 0 && rect.height > 0 && rect.bottom >= 0 && rect.right >= 0 && rect.top <= innerHeight && rect.left <= innerWidth && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
        };

        const active = document.activeElement;
        if (isEditable(active) && !isDisabled(active) && isVisible(active)) {
          return { focused: true };
        }
        if (active && !isEditable(active)) {
          const inner = active.querySelector?.('input:not([type="hidden"]), textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
          if (inner && isEditable(inner) && !isDisabled(inner) && isVisible(inner)) {
            if (typeof inner.focus === 'function') inner.focus();
            return { focused: true };
          }
        }

        return { focused: false };
      })()`);

      if (result?.clickTarget) {
        await this.updateCursor(result.clickTarget.x, result.clickTarget.y, 'click');
        await this.humanInteraction.moveMouse(result.clickTarget.x, result.clickTarget.y);
        await this.humanInteraction.click(result.clickTarget.x, result.clickTarget.y, 'left');
        return true;
      }
      return Boolean(result?.focused);
    } catch {
      return false;
    }
  }

  private async hasExistingText(): Promise<boolean> {
    if (!this.browserManager) {
      return false;
    }
    try {
      const len = await this.browserManager.evaluate<number>(`(() => {
        const active = document.activeElement;
        if (!active) return 0;
        if ('value' in active && typeof active.value === 'string') {
          return active.value.trim().length;
        }
        if (active.isContentEditable) {
          return (active.textContent || '').trim().length;
        }
        return 0;
      })()`);
      return typeof len === 'number' && len > 0;
    } catch {
      return false;
    }
  }

}

export default ActionAgent;
