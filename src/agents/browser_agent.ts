import { ActionAgent } from './action_agent';
import { BrowserManager } from '../core/browser_manager';
import { HumanInteraction } from '../ai/human_interaction';
import { AIControl } from '../ai/ai_control_mode';

type Point = { x: number; y: number };

type BrowserAction =
  | { type: 'goto'; url: string }
  | { type: 'waitFor'; selector: string; timeoutMs?: number }
  | { type: 'click'; selector: string; strategy?: 'dom'; waitForVisible?: boolean }
  | { type: 'type'; selector: string; text: string; submit?: boolean; replace?: boolean }
  | { type: 'scroll'; selector?: string; amount?: number }
  | { type: 'pause'; durationMs: number };

interface BrowserAgentOptions {
  actionAgent: ActionAgent;
  browserManager: BrowserManager;
  humanInteraction: HumanInteraction;
  aiControl: AIControl;
  defaultTimeoutMs?: number;
  pollIntervalMs?: number;
}

interface ElementCenter {
  center: Point;
  box: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
}

/**
 * BrowserAgent orchestrates higher-level browsing tasks by combining DOM
 * inspection via CDP with the simulated input helpers already available in the
 * project (HumanInteraction for pointer/keyboard simulation and ActionAgent for
 * navigation primitives).
 */
export class BrowserAgent {
  private readonly actionAgent: ActionAgent;
  private readonly browserManager: BrowserManager;
  private readonly humanInteraction: HumanInteraction;
  private readonly aiControl: AIControl;
  private readonly defaultTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private pointerPosition: Point | undefined;

  constructor(options: BrowserAgentOptions) {
    this.actionAgent = options.actionAgent;
    this.browserManager = options.browserManager;
    this.humanInteraction = options.humanInteraction;
    this.aiControl = options.aiControl;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 10_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 250;
  }

  /**
   * Execute a sequence of actions such as navigating to an URL, waiting for
   * selectors, clicking or typing into elements.
   */
  public async run(actions: BrowserAction[]): Promise<void> {
    const previousMode = this.aiControl.getMode();
    if (previousMode !== 'AI') {
      this.aiControl.setMode('AI');
    }

    try {
      for (const action of actions) {
        switch (action.type) {
          case 'goto':
            await this.goto(action.url);
            break;
          case 'waitFor':
            await this.waitForSelector(action.selector, action.timeoutMs);
            break;
          case 'click':
            if (action.waitForVisible) {
              await this.waitForSelector(action.selector, this.defaultTimeoutMs);
            }
            await this.clickSelector(action.selector);
            break;
          case 'type':
            await this.typeIntoSelector(action.selector, action.text, {
              replace: action.replace,
              submit: action.submit,
            });
            break;
          case 'scroll':
            if (action.selector) {
              await this.scrollIntoView(action.selector);
            } else if (typeof action.amount === 'number') {
              await this.scrollBy(action.amount);
            }
            break;
          case 'pause':
            await new Promise((resolve) => setTimeout(resolve, action.durationMs));
            break;
          default:
            // Exhaustive guard
            ((_: never) => _)(action);
        }
      }
    } finally {
      if (previousMode !== this.aiControl.getMode()) {
        this.aiControl.setMode(previousMode);
      }
    }
  }

  private async goto(url: string): Promise<void> {
    await this.actionAgent.execute({ type: 'navigate', data: { url } });
  }

  private async waitForSelector(selector: string, timeoutMs = this.defaultTimeoutMs): Promise<void> {
    const start = Date.now();
    for (;;) {
      const exists = await this.browserManager.evaluate<boolean>(
        `!!document.querySelector(${JSON.stringify(selector)})`,
      );
      if (exists) {
        return;
      }
      if (Date.now() - start > timeoutMs) {
        throw new Error(`Selector not found within timeout: ${selector}`);
      }
      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }
  }

  private async ensureCenter(selector: string): Promise<ElementCenter> {
    const rect = await this.browserManager.evaluate<ElementCenter | null>(
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) { return null; }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) { return null; }
        return {
          center: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
          box: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        };
      })();`,
    );

    if (!rect) {
      throw new Error(`Unable to determine bounding box for selector: ${selector}`);
    }

    return rect;
  }

  private async focusSelector(selector: string, opts: { click?: boolean } = {}): Promise<Point> {
    await this.scrollIntoView(selector);
    const { center } = await this.ensureCenter(selector);
    await this.humanInteraction.moveMouse(center.x, center.y);
    if (opts.click) {
      await this.humanInteraction.click(center.x, center.y);
    }
    this.pointerPosition = center;
    return center;
  }

  private async clickSelector(selector: string): Promise<void> {
    const point = await this.focusSelector(selector);
    await this.humanInteraction.click(point.x, point.y);
  }

  private async typeIntoSelector(
    selector: string,
    text: string,
    options: { replace?: boolean; submit?: boolean } = {},
  ): Promise<void> {
    await this.focusSelector(selector, { click: true });

    if (options.replace) {
      const replaced = await this.humanInteraction.replaceText(text);
      if (!replaced) {
        await this.humanInteraction.typeText(text);
      }
    } else {
      await this.humanInteraction.typeText(text);
    }

    if (options.submit) {
      await this.humanInteraction.typeText('\n');
    }
  }

  private async scrollIntoView(selector: string): Promise<void> {
    await this.browserManager.evaluate(
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) { return false; }
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        return true;
      })();`,
    );
  }

  private async scrollBy(amount: number): Promise<void> {
    await this.humanInteraction.scrollSmooth(amount);
  }
}

export type { BrowserAction };
