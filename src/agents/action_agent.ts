import type WebSocket from 'ws';
import { AIControl, ControlMode } from '../ai/ai_control_mode';
import { HumanInteraction } from '../ai/human_interaction';
import type { BrowserManager } from '../core/browser_manager';
import type { ResultSelector } from '../ai/result_selector';
import type { VisualPerceptionLayer } from '../ai/visual_perception';
import { ActionQueue, type ActionQueueSnapshot } from './action_queue';

export type ActionCommand =
  | {
    type: 'click';
    data: {
      x?: number;
      y?: number;
      button?: 'left' | 'right' | 'middle';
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
    type: 'scroll';
    data: {
      amount: number;
    };
  }
  | {
    type: 'replaceText';
    data: {
      text: string;
      submit?: boolean;
    };
  }
  | {
    type: 'type';
    data: {
      text: string;
      submit?: boolean;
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
    type: 'clickResult';
    data: {
      index: number;
    };
  }
  | {
    type: 'clickId';
    data: {
      id: number;
    };
  };

export interface ActionAgentOptions {
  aiControl: AIControl;
  humanInteraction: HumanInteraction;
  browserManager?: BrowserManager;
  resultSelector?: ResultSelector;
  visualPerception?: VisualPerceptionLayer;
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
 * the appropriate interaction mode (DOM simulation or virtual HID control stubs).
 */
export class ActionAgent {
  private readonly aiControl: AIControl;
  private readonly humanInteraction: HumanInteraction;
  private readonly browserManager?: BrowserManager;
  private readonly resultSelector?: ResultSelector;
  public visualPerception?: VisualPerceptionLayer;
  private readonly sockets = new Set<WebSocket>();
  private readonly publishStatus?: (payload: ActionAgentStatusPayload) => void;
  private pointerPosition = { x: 0, y: 0 };
  private readonly actionQueue: ActionQueue;
  private lastAction?: string;
  private lastQueueSnapshot?: ActionQueueSnapshot;

  constructor(options: ActionAgentOptions) {
    this.aiControl = options.aiControl;
    this.humanInteraction = options.humanInteraction;
    this.browserManager = options.browserManager;
    this.resultSelector = options.resultSelector;
    this.visualPerception = options.visualPerception;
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

  /**
   * Attach a raw WebSocket connection so that external controllers can send commands
   * directly to the agent. All traffic is validated before execution.
   */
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
        // Intentionally swallow malformed messages to keep the agent resilient.
        // eslint-disable-next-line no-console
        console.warn('[ActionAgent] Failed to handle socket message', error);
      }
    });
    socket.on('close', () => this.sockets.delete(socket));
  }

  /**
   * interpret previously had programmatic heuristics to parse intent.
   * This has been removed in favor of pure LLM-driven actions.
   */
  public async interpret(message: string): Promise<ActionCommand | null> {
    console.warn('[ActionAgent] Programmatic interpretation is disabled. Use the LLM planning flow.', message);
    return null;
  }

  /**
   * Execute a structured ActionCommand by delegating to either simulated DOM input
   * or the AIControl stubs, depending on the current operating mode.
   */
  public async execute(command: ActionCommand): Promise<void> {
    await this.actionQueue.enqueue(command);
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

  private async performCommand(command: ActionCommand): Promise<void> {
    let lastAction: string = command.type;
    let activeMode = this.aiControl.getMode();

    // Ensure CDP connection is alive before attempting actions
    if (this.browserManager) {
      await this.browserManager.ensureConnection();
    }

    switch (command.type) {
      case 'move':
        if ('relative' in command.data && command.data.relative) {
          const { dx, dy } = command.data;
          if (activeMode === 'AI') {
            this.aiControl.moveMouseRel(dx, dy);
          } else {
            this.pointerPosition = {
              x: this.pointerPosition.x + dx,
              y: this.pointerPosition.y + dy,
            };
            await this.humanInteraction.moveMouse(
              this.pointerPosition.x,
              this.pointerPosition.y,
            );
          }
        } else if ('x' in command.data && 'y' in command.data) {
          const { x, y } = command.data as { x: number; y: number };
          this.pointerPosition = { x, y };
          await this.humanInteraction.moveMouse(x, y);
        }
        break;
      case 'click': {
        const { x, y, button = 'left', selector } = command.data as { x?: number; y?: number; button?: 'left' | 'right' | 'middle'; selector?: string };

        // Se tiver seletor, tentar resolver para coordenadas
        let targetX = x;
        let targetY = y;

        if (selector && this.browserManager) {
          // Automatic Correction: Check if selector is actually a SoM ID (e.g. "#11" or "11")
          // This fixes cases where the VLM confuses "click by ID" with "click by selector"
          const idMatch = selector.match(/^#?(\d+)$/);
          if (idMatch && this.visualPerception) {
            const id = parseInt(idMatch[1], 10);
            console.log(`[ActionAgent] Automatic Correction: Interpreting selector "${selector}" as SoM ID ${id}`);
            const element = this.visualPerception.getElementById(id);
            if (element) {
              targetX = element.center.x;
              targetY = element.center.y;
              console.log(`[ActionAgent] Resolved SoM ID ${id} to (${targetX}, ${targetY})`);
            } else {
              console.warn(`[ActionAgent] Could not find element with SoM ID ${id}`);
            }
          } else {
            // Normal CSS Selector processing
            const coords = await this.browserManager.resolveSelector(selector);
            if (coords) {
              targetX = coords.x;
              targetY = coords.y;
              console.log(`[ActionAgent] Resolved selector "${selector}" to (${targetX}, ${targetY})`);
            } else {
              console.warn(`[ActionAgent] Could not resolve selector "${selector}"`);
            }
          }
        }

        if (typeof targetX !== 'number' || typeof targetY !== 'number') {
          console.warn('[ActionAgent] Click command missing coordinates and selector failed or was absent. Falling back to current pointer position:', this.pointerPosition);
          targetX = this.pointerPosition.x;
          targetY = this.pointerPosition.y;
        }

        // Visual Feedback
        if (this.visualPerception) {
          await this.visualPerception.visualizeClick(targetX, targetY);
        }

        if (activeMode === 'AI') {
          // Se tiver coordenadas, mover antes de clicar
          this.pointerPosition = { x: targetX, y: targetY };
          this.aiControl.click(button);
        } else {
          // Modo USER (HID real)
          this.pointerPosition = { x: targetX, y: targetY };
          await this.humanInteraction.moveMouse(targetX, targetY);
          await this.humanInteraction.click(
            targetX,
            targetY,
            button,
          );
        }
        break;
      }
      case 'clickResult': {
        const { index } = command.data as { index: number };

        if (!this.resultSelector) {
          console.warn('[ActionAgent] ResultSelector not available for clickResult');
          break;
        }

        const result = await this.resultSelector.selectResultByIndex(index);
        if (!result) {
          console.warn(`[ActionAgent] Could not find search result with index ${index}`);
          break;
        }

        if (result.position) {
          const targetX = result.position.x;
          const targetY = result.position.y;

          console.log(`[ActionAgent] Clicking search result ${index} at (${targetX}, ${targetY})`);

          // Visual Feedback
          if (this.visualPerception) {
            await this.visualPerception.visualizeClick(targetX, targetY);
          }

          this.pointerPosition = { x: targetX, y: targetY };

          if (activeMode === 'AI') {
            this.aiControl.click('left');
          } else {
            await this.humanInteraction.moveMouse(targetX, targetY);
            await this.humanInteraction.click(targetX, targetY, 'left');
          }
        } else if (result.url) {
          console.log(`[ActionAgent] No position for result ${index}, navigating to ${result.url}`);
          await this.execute({ type: 'navigate', data: { url: result.url } });
        }
        break;
      }
      case 'clickId': {
        const { id } = command.data as { id: number };

        if (!this.visualPerception) {
          console.warn('[ActionAgent] VisualPerception not available for clickId');
          break;
        }

        const element = this.visualPerception.getElementById(id);
        if (!element) {
          console.warn(`[ActionAgent] Could not find element with ID ${id}`);
          break;
        }

        const targetX = element.center.x;
        const targetY = element.center.y;

        console.log(`[ActionAgent] Clicking ID ${id} (<${element.tagName}>) at (${targetX}, ${targetY})`);

        // Visual Feedback
        await this.visualPerception.visualizeClick(targetX, targetY);

        this.pointerPosition = { x: targetX, y: targetY };

        if (activeMode === 'AI') {
          this.aiControl.click('left');
          // Important: Unmark after click to enforce re-perception? 
          // Or let the next analysis cycle handle re-marking. 
          // For now, let's keep marks until next analysis clears them.
        } else {
          await this.humanInteraction.moveMouse(targetX, targetY);
          await this.humanInteraction.click(targetX, targetY, 'left');
        }
        break;
      }
      case 'scroll': {
        const { amount } = command.data;
        // Scroll can be handled through DOM simulation even when AI mode is set.
        await this.humanInteraction.scrollSmooth(amount);
        break;
      }
      case 'replaceText': {
        const { text, submit } = command.data;
        const replaced = await this.humanInteraction.replaceText(text);
        if (!replaced) {
          await this.humanInteraction.typeText(text);
        }
        if (submit) {
          if (activeMode === 'AI') {
            this.aiControl.typeKey('\n');
          } else {
            await this.humanInteraction.pressEnter();
          }
          lastAction = `${lastAction}:submit`;
        }
        break;
      }
      case 'type': {
        const { text, submit } = command.data;
        if (activeMode === 'AI') {
          for (const char of text.split('')) {
            this.aiControl.typeKey(char);
          }
        } else {
          await this.humanInteraction.typeText(text);
        }
        if (submit) {
          if (activeMode === 'AI') {
            this.aiControl.typeKey('\n');
          } else {
            await this.humanInteraction.pressEnter();
          }
          lastAction = `${lastAction}:submit`;
        }
        break;
      }
      case 'toggleMode': {
        const { mode: requestedMode } = command.data;
        this.aiControl.setMode(requestedMode);
        activeMode = this.aiControl.getMode();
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
            lastAction = 'reload';
          }
        }
        break;
      }
      case 'checkCDP': {
        // Check if CDP is connected
        const connected = this.browserManager ? !!(await this.browserManager.ensureConnection()) : false;
        this.publishStatus?.({ type: 'cdpStatus', connected });
        lastAction = 'checkCDP';
        break;
      }
      default:
        // eslint-disable-next-line no-console
        console.warn('[ActionAgent] Unknown command received', command);
    }

    // Keep mode fresh in case downstream toggled state during execution.
    activeMode = this.aiControl.getMode();
    this.lastAction = lastAction;
    this.emitStatus();
  }
}

export default ActionAgent;
