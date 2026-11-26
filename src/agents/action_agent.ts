import type { AgentNodeGraphReference } from '../core/agent_node_graph';
import type { BrowserToolCommand } from '../tools/browser_task_contracts';
import type { TargetOperation } from '../ai/actionability';
import { FOCUSED_CONTROL_SOURCE } from '../ai/focused_control';
import { AIControl, ControlMode } from '../ai/ai_control_mode';
import { HumanInteraction, type TextInputOptions, type ClickInputOptions, type KeyboardInputOptions, type SelectInputOptions } from '../ai/human_interaction';
import type { BrowserManager, AgentDocumentReference } from '../core/browser_manager';
import type { VisualPerceptionLayer } from '../ai/visual_perception';
import { ActionQueue, actionCommandKind, type ActionQueueSnapshot } from './action_queue';
import { AccessibilityTreeExtractor, type AXNodeSnapshot } from '../ai/accessibility_tree';
import { CdpInputDispatcher } from '../ai/cdp_input';
import { DecisionGate } from '../ai/decision_gate';
import { t } from '../i18n/i18n';
import { getNavigableUrl, resolveOmniboxInput } from '../navigation/input_resolver';

export type ActionCommand = (
  | { type: 'nativeTool'; data: BrowserToolCommand }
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
  }) & { targetObservation?: string; groundingScopeRevision?: number; groundingNodeGraph?: AgentNodeGraphReference };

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

  public async interpret(message: string): Promise<ActionCommand | null> {
    void message;
    console.warn('[ActionAgent] Programmatic interpretation is disabled. Use the LLM planning flow.');
    return null;
  }

  public async execute(command: ActionCommand): Promise<void> {
    await this.actionQueue.enqueue(command, { maxAttempts: 1 });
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
    if (actionCommandKind(command) === 'unknown') throw new Error('Unsupported action command');
    if (command.type === 'nativeTool') throw new Error('Native tools require the scoped Rust task executor');
    if (command.groundingScopeRevision !== undefined && (command.type !== 'click' || command.data.id !== undefined || command.data.axNodeId !== undefined ||
        !Number.isSafeInteger(command.groundingScopeRevision) || command.groundingScopeRevision < 0 ||
        command.groundingScopeRevision !== this.browserManager?.getAgentScopeRevision?.())) {
      throw new Error('[ActionAgent] Grounding scope lineage expired before queued execution');
    }
    const referenceId = command.data && 'id' in command.data ? command.data.id : undefined;
    if (command.targetObservation && typeof referenceId === 'number' && this.visualPerception?.getElementById(referenceId)?.observationId !== command.targetObservation) {
      throw new Error('[ActionAgent] Target observation expired before queued execution');
    }
    if (command.groundingNodeGraph !== undefined && (command.type !== 'click' || command.data.id !== undefined || command.data.axNodeId !== undefined ||
        command.groundingScopeRevision === undefined || !await this.browserManager?.isAgentNodeGraphCurrent?.(command.groundingNodeGraph))) {
      throw new Error('[ActionAgent] Grounding node identities changed before queued execution');
    }
    let lastAction: string = command.type;
    const navigationTarget = command.type === 'navigate'
      ? (typeof command.data.url === 'string' ? getNavigableUrl(resolveOmniboxInput(command.data.url)) : null)
      : undefined;
    if (command.type === 'navigate' && !navigationTarget) {
      throw new Error('O agente forneceu um destino de navegação vazio, inválido ou bloqueado.');
    }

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
        lastAction = 'hover';
        break;
      }

      case 'selectOption': {
        const { id, value } = command.data;
        let selectOptions: SelectInputOptions | undefined;
        if (typeof id === 'number' && this.visualPerception) {
          const el = this.visualPerception.getElementById(id);
          if (!el) {
            throw new Error(`[ActionAgent] Visual element ID ${id} is no longer available; use an ID from the current observation`);
          }
          if (el.disabled) {
            throw new Error(`[ActionAgent] Visual element ID ${id} is disabled; choose an enabled element from the current observation`);
          }
          const observationId = command.targetObservation ?? el.observationId;
          if (!observationId) throw new Error('[ActionAgent] Select observation is unavailable');
          const browser = this.browserManager;
          const client = browser?.getClient();
          const document = client ? await browser?.captureAgentDocument(client) : undefined;
          if (browser && (!client || !document)) throw new Error('[ActionAgent] Select document is unavailable');
          const options: SelectInputOptions = { target: { id, observationId, point: { ...el.center } } };
          if (browser && client && document) options.evaluateAgent = expression => browser.evaluateInAgentDocument(client, document, expression);
          selectOptions = options;
          const clickOptions = await this.pointerGuardOptions(id, command.targetObservation, 'select');
          if (this.visualPerception.isElementCurrent && !await this.visualPerception.isElementCurrent(id, 'select', command.targetObservation)) throw new Error('[ActionAgent] Select target is no longer actionable');
          await this.humanInteraction.click(el.center.x, el.center.y, 'left', ...clickOptions);
        } else if (typeof id === 'number') {
          throw new Error(`${t('actionagent.visualperception_unavailable')}; cannot resolve visual element ID ${id}`);
        }
        const selected = selectOptions
          ? await this.humanInteraction.selectOption(value, undefined, selectOptions)
          : await this.humanInteraction.selectOption(value);
        if (!selected) {
          throw new Error('[ActionAgent] No select element is focused; choose the observed select element before selecting an option');
        }
        lastAction = 'selectOption';
        break;
      }

      case 'keyPress': {
        const { key, modifiers = 0 } = command.data;
        const keyboardOptions = await this.keyboardGuardOptions(command.targetObservation);
        await this.humanInteraction.pressKey(key, modifiers, ...keyboardOptions);
        lastAction = 'keyPress';
        break;
      }

      case 'click': {
        const { x, y, button = 'left', selector, id, axNodeId, role, name } = command.data;

        if (selector) {
          throw new Error(`Selector-based clicking is forbidden in Visual Mode: ${selector}`);
        }

        if (axNodeId || (role && name)) {
          const { client, node, document } = await this.resolveAxTarget(axNodeId, role, name);
          const result = await this.cdpInputDispatcher.clickNode(client, node, { button, beforePress: () => this.assertAxTargetCurrent(client, node, document) });
          this.pointerPosition = { x: result.x, y: result.y };
          this.lastEvidence = { kind: 'cdp', detail: 'Semantic AX Tree click dispatched', targetCoords: { x: result.x, y: result.y } };
          await this.invalidateCoordinates();
          await new Promise(resolve => setTimeout(resolve, 200));
          break;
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

        if (typeof id !== 'number') await this.validatePoint(targetX, targetY);
        const clickOptions = await this.pointerGuardOptions(id, command.targetObservation, 'click', { x: targetX, y: targetY }, command.groundingScopeRevision, command.groundingNodeGraph);
        if (this.visualPerception) {
          await this.visualPerception.visualizeClick(targetX, targetY);
        }

        this.pointerPosition = { x: targetX, y: targetY };
        await this.updateCursor(targetX, targetY, 'click');
        await this.humanInteraction.moveMouse(targetX, targetY);
        // Prioritize hardware mouse event via CDP Input.dispatchMouseEvent
        if (typeof id === 'number' && this.visualPerception?.isElementCurrent && !await this.visualPerception.isElementCurrent(id, 'click', command.targetObservation)) {
          throw new Error('[ActionAgent] Observed target is no longer actionable');
        }
        await this.humanInteraction.click(targetX, targetY, button, ...clickOptions);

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
          console.warn('[ActionAgent] Could not find the observed element');
          throw new Error(`[ActionAgent] Visual element ID ${id} is no longer available; use an ID from the current observation`);
        }

        const targetX = element.center.x;
        const targetY = element.center.y;

        console.log('[ActionAgent] Clicking an observed element via CDP');
        const clickOptions = await this.pointerGuardOptions(id, command.targetObservation, 'click');

        await this.visualPerception.visualizeClick(targetX, targetY);

        this.pointerPosition = { x: targetX, y: targetY };
        await this.updateCursor(targetX, targetY, 'click');
        await this.humanInteraction.moveMouse(targetX, targetY);
        // Prioritize clean hardware mouse event via CDP Input.dispatchMouseEvent
        if (this.visualPerception.isElementCurrent && !await this.visualPerception.isElementCurrent(id, 'click', command.targetObservation)) {
          throw new Error('[ActionAgent] Observed target is no longer actionable');
        }
        await this.humanInteraction.click(targetX, targetY, 'left', ...clickOptions);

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
        console.log('[ActionAgent] Replacing text via CDP');
        const prepared = await this.prepareTextFocus(id, { x, y }, axNodeId, command.targetObservation);
        const beforeInput = prepared?.beforeInput;
        const inputOptions: [] | [TextInputOptions] = prepared ? [prepared] : [];
        await new Promise((resolve) => setTimeout(resolve, 200));
        await this.assertTextTargetCurrent(id, command.targetObservation);
        await beforeInput?.('prepare');
        if (!await this.humanInteraction.replaceText(text, ...inputOptions)) throw new Error('[ActionAgent] Text replacement was not applied');
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (submit) {
          await this.humanInteraction.pressEnter(...inputOptions);
          lastAction = `${lastAction}:submit`;
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        break;
      }

      case 'type': {
        const { text, submit, id, x, y, axNodeId } = command.data;
        console.log('[ActionAgent] Typing text via CDP');
        const prepared = await this.prepareTextFocus(id, { x, y }, axNodeId, command.targetObservation);
        const beforeInput = prepared?.beforeInput;
        const inputOptions: [] | [TextInputOptions] = prepared ? [prepared] : [];
        await new Promise((resolve) => setTimeout(resolve, 200));
        await this.assertTextTargetCurrent(id, command.targetObservation);
        await beforeInput?.('prepare');
        const hasExisting = submit ? await this.hasExistingText() : false;
        if (submit && hasExisting) {
          if (!await this.humanInteraction.replaceText(text, ...inputOptions)) throw new Error('[ActionAgent] Text replacement was not applied');
        } else {
          await this.humanInteraction.typeText(text, ...inputOptions);
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (submit) {
          await this.humanInteraction.pressEnter(...inputOptions);
          lastAction = `${lastAction}:submit`;
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        break;
      }

      case 'toggleMode': {
        const { mode: requestedMode } = command.data;
        this.aiControl.setMode(requestedMode);
        lastAction = 'toggleMode';
        break;
      }

      case 'navigate': {
        const targetUrl = navigationTarget!;
        if (this.browserManager) {
          const cdp = await this.browserManager.ensureConnection();
          if (cdp) {
            await cdp.Page.enable();
            const navigation = await cdp.Page.navigate({ url: targetUrl });
            if (navigation?.errorText) throw new Error(`Falha ao navegar: ${navigation.errorText}`);
            await this.visualPerception?.markInteractiveElements();
            lastAction = 'navigate';
          } else {
            throw new Error('Não foi possível conectar ao Chromium para navegar.');
          }
        } else {
          throw new Error('O navegador não está disponível para executar a navegação.');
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
        lastAction = 'inspectScreen';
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
        lastAction = 'macroAction';
        break;
      }

      default:
        throw new Error('Unsupported action command');
    }

    this.lastAction = lastAction;
    this.emitStatus();
  }

  private async keyboardGuardOptions(observationId?: string): Promise<[] | [KeyboardInputOptions]> {
    const browser = this.browserManager;
    const client = browser?.getClient();
    const document = client ? await browser?.captureAgentDocument(client) : undefined;
    if (browser && (!client || !document)) throw new Error('[ActionAgent] Keyboard document is unavailable');
    const perception = this.visualPerception;
    const focused = observationId ? perception?.getAllElements().filter(mark => mark.observationId === observationId && mark.interactionContext?.active) ?? [] : [];
    if (observationId && (focused.length !== 1 || typeof perception?.isElementCurrent !== 'function')) {
      throw new Error('[ActionAgent] Keyboard observation or focus expired before dispatch');
    }
    if (!browser && !observationId) return [];
    const guard = async () => {
      if (browser && (!client || !document || browser.getClient() !== client || !await browser.isAgentDocumentCurrent(client, document))) {
        throw new Error('[ActionAgent] Keyboard document or scope changed before input');
      }
      if (observationId && (!await perception!.isElementCurrent(focused[0].id, 'click', observationId) ||
          !(await perception!.readLiveInteractionContext(focused[0].id, observationId))?.active)) {
        throw new Error('[ActionAgent] Keyboard observation or focus expired before dispatch');
      }
      // Focus queries also await CDP. A transient host-scope change during them
      // must not resurrect the document lease merely because the client matches.
      if (observationId && browser && !await browser.isAgentDocumentCurrent(client!, document!)) {
        throw new Error('[ActionAgent] Keyboard document or scope changed before input');
      }
      if (browser && browser.getClient() !== client) throw new Error('[ActionAgent] Keyboard input connection changed');
    };
    await guard();
    return [{ beforeKeyDown: guard }];
  }

  private async pointerGuardOptions(id: number | undefined, observationId: string | undefined, operation: TargetOperation, point?: { x: number; y: number }, groundingScopeRevision?: number, groundingNodeGraph?: AgentNodeGraphReference): Promise<[] | [ClickInputOptions]> {
    if (typeof id === 'number') {
      const perception = this.visualPerception;
      if (!perception?.isElementCurrent) throw new Error('[ActionAgent] Target verification unavailable; reobserve');
      const observed = observationId ?? perception.getElementById(id)?.observationId;
      return [{ beforePress: async () => {
        if (!await perception.isElementCurrent(id, operation, observed)) throw new Error('[ActionAgent] Observed target changed before press');
      } }];
    }
    const manager = this.browserManager;
    const assertGroundingScope = () => {
      if (groundingScopeRevision !== undefined && groundingScopeRevision !== manager?.getAgentScopeRevision?.()) {
        throw new Error('[ActionAgent] Grounding scope lineage expired before press');
      }
    };
    const assertGroundingNodes = async () => {
      if (groundingNodeGraph !== undefined && !await manager?.isAgentNodeGraphCurrent?.(groundingNodeGraph)) {
        throw new Error('[ActionAgent] Grounding node identities changed before pointer admission');
      }
    };
    assertGroundingScope();
    await assertGroundingNodes();
    if (!manager) return []; // manual standalone component has no browser scope
    const client = manager.getClient?.();
    const document = client && await manager.captureAgentDocument(client);
    if (!client || !document) throw new Error('[ActionAgent] Pointer document unavailable; reobserve');
    const reference = point && await manager.captureAgentPointer(client, document, point);
    if (!reference) throw new Error('[ActionAgent] Pointer hit target unavailable; reobserve');
    await assertGroundingNodes();
    assertGroundingScope();
    // Source identities now bind the admitted hit. Retain only the existing
    // pointer/document lease for the press, not a graph lease in queue history.
    if (groundingNodeGraph) manager.releaseAgentNodeGraph?.(groundingNodeGraph);
    return [{ beforePress: async () => {
      assertGroundingScope();
      if (!await manager.isAgentDocumentCurrent(client, document)) throw new Error('[ActionAgent] Pointer document or scope changed before press');
      if (!await manager.isAgentPointerCurrent(client, reference)) throw new Error('[ActionAgent] Pointer hit target changed before press');
      assertGroundingScope();
    } }];
  }

  /** Coordinate commands are CSS viewport pixels, including ShowUI output. */
  private async validatePoint(x: number, y: number): Promise<void> {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) throw new Error('[ActionAgent] Invalid CSS point');
    if (!this.browserManager) return;
    const viewport = await this.evaluateAgent<{ width: number; height: number }>('({ width: innerWidth, height: innerHeight })');
    if (!viewport || !Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) || viewport.width <= 0 || viewport.height <= 0) throw new Error('[ActionAgent] Isolated viewport unavailable');
    if (x >= viewport.width || y >= viewport.height) throw new Error('[ActionAgent] CSS point outside current viewport; reobserve');
  }

  private async resolveAxTarget(axNodeId?: string, role?: string, name?: string): Promise<{ client: NonNullable<ReturnType<BrowserManager['getClient']>>; node: AXNodeSnapshot; document: AgentDocumentReference }> {
    const manager = this.browserManager;
    const client = manager?.getClient?.();
    if (!manager || !client) throw new Error('[ActionAgent] AX target requires the current CDP connection');
    const document = await manager.captureAgentDocument(client);
    if (!document) throw new Error('[ActionAgent] AX document unavailable; reobserve');
    const tab = manager.getCurrentTabId?.(), profile = manager.getCurrentProfileId?.();
    const nodes = this.accessibilityExtractor.flattenActionableNodes(await this.accessibilityExtractor.extractTree(client));
    const matches = nodes.filter(node => (!axNodeId || node.nodeId === axNodeId) && (!role || node.role.toLowerCase() === role.toLowerCase()) && (!name || node.name?.trim().toLowerCase() === name.trim().toLowerCase()));
    if (matches.length !== 1 || !matches[0].backendDOMNodeId || matches[0].disabled || (!matches[0].center && !matches[0].bounds)) throw new Error('[ActionAgent] AX target missing or ambiguous; reobserve');
    if (manager.getClient() !== client || manager.getCurrentTabId?.() !== tab || manager.getCurrentProfileId?.() !== profile) throw new Error('[ActionAgent] AX scope changed; reobserve');
    return { client, node: matches[0], document };
  }

  private async assertAxTargetCurrent(client: NonNullable<ReturnType<BrowserManager['getClient']>>, node: AXNodeSnapshot, document: AgentDocumentReference, operation: TargetOperation = 'click'): Promise<void> {
    if (!await this.browserManager?.isAxTargetCurrent(client, node, document, operation)) throw new Error('[ActionAgent] AX target changed or is not actionable before press');
  }

  private async evaluateAgent<T>(expression: string): Promise<T | undefined> {
    try { return await this.browserManager?.evaluateAgent?.<T>(expression); }
    catch { return undefined; }
  }

  private async assertTextTargetCurrent(id?: number, observationId?: string): Promise<void> {
    if (typeof id !== 'number' || !this.visualPerception) return;
    if (this.visualPerception.isElementCurrent && !await this.visualPerception.isElementCurrent(id, 'text', observationId)) {
      throw new Error('[ActionAgent] Text target changed before input');
    }
    if (this.visualPerception.readLiveInteractionContext && !(await this.visualPerception.readLiveInteractionContext(id, observationId))?.active) {
      throw new Error('[ActionAgent] Observed text target lost focus before input');
    }
  }

  private async prepareTextFocus(id: number | undefined, coords: { x?: number; y?: number }, axNodeId: string | undefined, observationId?: string): Promise<TextInputOptions | undefined> {
    if (!axNodeId) {
      if (typeof id === 'number') {
        const perception = this.visualPerception, mark = perception?.getElementById(id);
        const observed = observationId ?? mark?.observationId;
        if (!mark || !observed || typeof perception?.isTextTargetFocused !== 'function') throw new Error('[ActionAgent] Observed text receiver is unavailable');
        const browser = this.browserManager, client = browser?.getClient();
        const document = client ? await browser?.captureAgentDocument(client) : undefined;
        if (browser && (!client || !document)) throw new Error('[ActionAgent] Observed text document is unavailable');
        const evaluateAgent: SelectInputOptions['evaluateAgent'] = browser && client && document
          ? expression => browser.evaluateInAgentDocument(client, document, expression) : undefined;
        const guard: NonNullable<TextInputOptions['beforeInput']> = async phase => {
          if (!await perception.isTextTargetFocused(id, observed, phase !== 'prepare', evaluateAgent)) throw new Error('[ActionAgent] Observed text target lost focus or document before input');
        };
        // An explicit ID is the receiver; coordinates cannot substitute it.
        if (!await this.ensureEditableFocus(id, {}, undefined, observed)) throw new Error('[ActionAgent] No editable element available for text input');
        await guard('prepare');
        return { beforeInput: guard, selection: { target: { id, observationId: observed, point: { ...mark.center } }, ...(evaluateAgent ? { evaluateAgent } : {}) } };
      }
      if (!await this.ensureEditableFocus(id, coords, undefined, observationId)) throw new Error('[ActionAgent] No editable element available for text input');
      return undefined;
    }
    const { client, node, document } = await this.resolveAxTarget(axNodeId);
    const res = await this.cdpInputDispatcher.clickNode(client, node, { beforePress: () => this.assertAxTargetCurrent(client, node, document, 'text') });
    this.pointerPosition = { x: res.x, y: res.y };
    const guard: NonNullable<TextInputOptions['beforeInput']> = async phase => {
      if (!await this.browserManager?.isAxTextTargetFocused(client, node, document, phase !== 'prepare')) throw new Error('[ActionAgent] AX text target lost focus or document before input');
    };
    await guard('prepare');
    return { beforeInput: guard };
  }

  private async ensureEditableFocus(id?: number, coords?: { x?: number; y?: number }, axNodeId?: string, observationId?: string): Promise<boolean> {
    if (axNodeId) throw new Error('[ActionAgent] AX text requires a bound focus guard');

    if (typeof coords?.x === 'number' && typeof coords?.y === 'number') {
      let targetX = coords.x;
      let targetY = coords.y;

      await this.validatePoint(targetX, targetY);
      const clickOptions = await this.pointerGuardOptions(undefined, observationId, 'text', { x: targetX, y: targetY });

      this.pointerPosition = { x: targetX, y: targetY };
      await this.updateCursor(targetX, targetY, 'click');
      await this.humanInteraction.moveMouse(targetX, targetY);
      await this.humanInteraction.click(targetX, targetY, 'left', ...clickOptions);
      if (this.visualPerception) {
        await this.visualPerception.visualizeClick(targetX, targetY);
      }

      // A real click must focus its actual editable receiver. Never focus a
      // sibling/container descendant to compensate for an imprecise target.
      return this.ensureEditableFocus();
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
      if (element.disabled || element.readOnly) {
        throw new Error(`[ActionAgent] Visual element ID ${id} is disabled or readonly; choose an editable element from the current observation`);
      }
      if (!isEditable) {
        const semantic = [element.tagName, element.inputType ? `type=${element.inputType}` : '', element.role ? `role=${element.role}` : '', element.name ? `name=${element.name}` : ''].filter(Boolean).join(' ');
        throw new Error(`[ActionAgent] Visual element ID ${id} is not editable (${semantic}); choose a current editable element for text input`);
      }
      if (element) {
        const targetX = element.center.x;
        const targetY = element.center.y;
        const clickOptions = await this.pointerGuardOptions(id, observationId, 'text');
        this.pointerPosition = { x: targetX, y: targetY };
        await this.updateCursor(targetX, targetY, 'click');
        await this.humanInteraction.moveMouse(targetX, targetY);
        if (this.visualPerception.isElementCurrent && !await this.visualPerception.isElementCurrent(id, 'text', observationId)) {
          throw new Error('[ActionAgent] Text target is no longer actionable before focus');
        }
        await this.humanInteraction.click(targetX, targetY, 'left', ...clickOptions);

        return true;
      }
    }

    if (typeof id === 'number') {
      throw new Error(`[ActionAgent] Visual element ID ${id} cannot be resolved; use an ID from the current observation`);
    }

    if (!this.browserManager) return false;
    const result = await this.evaluateAgent<{ focused: boolean }>(`(() => {
      const active = ${FOCUSED_CONTROL_SOURCE}();
      if (!active?.isConnected || active.matches(':disabled') || active.readOnly || active.getAttribute('aria-disabled') === 'true' || active.getAttribute('aria-readonly') === 'true') return { focused: false };
      const excluded = ['hidden','button','submit','reset','checkbox','radio','file','image','range','color'];
      const editable = active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && !excluded.includes((active.type || '').toLowerCase())) || active.isContentEditable;
      const rect = active.getBoundingClientRect();
      const style = active.ownerDocument.defaultView.getComputedStyle(active);
      return { focused: Boolean(editable && rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility === 'visible' && style.opacity !== '0') };
    })()`);
    return result?.focused === true;
  }

  private async hasExistingText(): Promise<boolean> {
    const length = await this.evaluateAgent<number>(`(() => {
      const active = ${FOCUSED_CONTROL_SOURCE}();
      if (!active?.isConnected) return null;
      if ('value' in active && typeof active.value === 'string') return active.value.trim().length;
      if (active.isContentEditable) return (active.textContent || '').trim().length;
      return null;
    })()`);
    if (!Number.isSafeInteger(length) || length! < 0) throw new Error('[ActionAgent] Isolated text state unavailable');
    return length! > 0;
  }

}

export default ActionAgent;
