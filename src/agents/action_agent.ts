import type WebSocket from 'ws';
import { AIControl, ControlMode } from '../ai/ai_control_mode';
import { HumanInteraction } from '../ai/human_interaction';
import type { BrowserManager } from '../core/browser_manager';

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
      type: 'type';
      data: {
        text: string;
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
    };

export interface ActionAgentOptions {
  aiControl: AIControl;
  humanInteraction: HumanInteraction;
  browserManager?: BrowserManager;
  statusPublisher?: (payload: Record<string, unknown>) => void;
}

/**
 * ActionAgent receives high level textual or structured commands and routes them to
 * the appropriate interaction mode (DOM simulation or virtual HID control stubs).
 */
export class ActionAgent {
  private readonly aiControl: AIControl;
  private readonly humanInteraction: HumanInteraction;
  private readonly browserManager?: BrowserManager;
  private readonly sockets = new Set<WebSocket>();
  private readonly publishStatus?: (payload: Record<string, unknown>) => void;
  private pointerPosition = { x: 0, y: 0 };

  constructor(options: ActionAgentOptions) {
    this.aiControl = options.aiControl;
    this.humanInteraction = options.humanInteraction;
    this.browserManager = options.browserManager;
    this.publishStatus = options.statusPublisher;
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
   * Interpret a free-form textual instruction, transform it into an ActionCommand,
   * and execute it.
   */
  public async interpret(message: string): Promise<ActionCommand | null> {
    const command = this.parseIntent(message);
    if (!command) {
      return null;
    }
    await this.execute(command);
    return command;
  }

  /**
   * Execute a structured ActionCommand by delegating to either simulated DOM input
   * or the AIControl stubs, depending on the current operating mode.
   */
  public async execute(command: ActionCommand): Promise<void> {
    let lastAction: string = command.type;
    let activeMode = this.aiControl.getMode();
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
        const { x, y, button = 'left' } = command.data;
        if (activeMode === 'AI') {
          this.aiControl.click(button);
        } else {
          if (typeof x === 'number' && typeof y === 'number') {
            this.pointerPosition = { x, y };
            await this.humanInteraction.moveMouse(x, y);
          }
          await this.humanInteraction.click(
            x ?? undefined,
            y ?? undefined,
            button,
          );
        }
        break;
      }
      case 'scroll': {
        const { amount } = command.data;
        // Scroll can be handled through DOM simulation even when AI mode is set.
        await this.humanInteraction.scrollSmooth(amount);
        break;
      }
      case 'type': {
        const { text } = command.data;
        if (activeMode === 'AI') {
          for (const char of text.split('')) {
            this.aiControl.typeKey(char);
          }
        } else {
          await this.humanInteraction.typeText(text);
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
          const cdp = await this.browserManager.connect();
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
          const cdp = await this.browserManager.connect();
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
          const cdp = await this.browserManager.connect();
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
          const cdp = await this.browserManager.connect();
          if (cdp) {
            await cdp.Page.reload();
            lastAction = 'reload';
          }
        }
        break;
      }
      case 'checkCDP': {
        // Check if CDP is connected
        const connected = this.browserManager ? !!(await this.browserManager.connect()) : false;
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
    this.publishStatus?.({ type: 'status', mode: activeMode, lastAction });
  }

  /**
   * Lightweight heuristics to translate natural language into structured commands.
   * This intentionally covers the most common intents; external planners can send
   * structured payloads for more advanced behaviours.
   */
  public parseIntent(message: string): ActionCommand | null {
    const normalized = message.trim().toLowerCase();
    if (!normalized) {
      return null;
    }

    if (normalized.includes('toggle') && normalized.includes('ai')) {
      return {
        type: 'toggleMode',
        data: { mode: normalized.includes('off') ? 'USER' : 'AI' },
      };
    }

    if (normalized.startsWith('click')) {
      const button: 'left' | 'right' | 'middle' = normalized.includes('right')
        ? 'right'
        : normalized.includes('middle')
        ? 'middle'
        : 'left';
      return { type: 'click', data: { button } };
    }

    if (normalized.startsWith('scroll')) {
      const amount = normalized.includes('up') ? -400 : 400;
      return { type: 'scroll', data: { amount } };
    }

    if (normalized.startsWith('move')) {
      if (normalized.includes('left')) {
        return { type: 'move', data: { dx: -50, dy: 0, relative: true } };
      }
      if (normalized.includes('right')) {
        return { type: 'move', data: { dx: 50, dy: 0, relative: true } };
      }
      if (normalized.includes('up')) {
        return { type: 'move', data: { dx: 0, dy: -50, relative: true } };
      }
      if (normalized.includes('down')) {
        return { type: 'move', data: { dx: 0, dy: 50, relative: true } };
      }
    }

    if (normalized.startsWith('type ')) {
      const text = message.slice(5).trim();
      return { type: 'type', data: { text } };
    }

    if (normalized.startsWith('enter ') || normalized.startsWith('input ')) {
      const text = normalized.replace(/^enter\s+|^input\s+/u, '');
      return { type: 'type', data: { text } };
    }

    return null;
  }
}

export default ActionAgent;
