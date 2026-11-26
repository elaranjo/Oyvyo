import { FOCUSED_CONTROL_SOURCE } from './focused_control';
import { ACTIONABILITY_SOURCE } from './actionability';
import { captureInputDomain } from './input_session';
import type { Client } from 'chrome-remote-interface';

export interface ClickInputOptions {
  beforePress?: () => Promise<void>;
}

export interface TextInputOptions {
  beforeInput?: (phase: 'prepare' | 'write' | 'submit') => Promise<void>;
  selection?: SelectInputOptions;
}

export interface KeyboardInputOptions {
  beforeKeyDown?: () => Promise<void>;
}

export interface SelectInputOptions {
  target: { id: number; observationId: string; point: { x: number; y: number } };
  evaluateAgent?: <T = unknown>(expression: string) => Promise<T | undefined>;
}

function validObservedTarget(target: SelectInputOptions['target']): boolean {
  return Number.isSafeInteger(target?.id) && target.id > 0 && typeof target.observationId === 'string' && target.observationId.length > 0 && Number.isFinite(target.point?.x) && Number.isFinite(target.point?.y);
}

export interface HumanInteractionOptions {
  client?: Client;
  getClient?: () => Client | undefined;
  evaluateAgent?: <T = unknown>(expression: string) => Promise<T | undefined>;
  pointerUpdateCallback?: (coords: { x: number; y: number }) => void;
}

/**
 * HumanInteraction encapsulates realistic DOM-level user actions using the
 * Chrome DevTools Protocol (CDP). All commands keep jitter and advanced motion
 * outside the scope of this scaffold; production builds can add bezier paths,
 * delays, and event batching on top of these primitives.
 */
export class HumanInteraction {
  private readonly staticClient?: Client;
  private readonly getClientFn?: () => Client | undefined;
  private readonly isolatedEvaluator?: HumanInteractionOptions['evaluateAgent'];
  private readonly notifyPointer?: (coords: { x: number; y: number }) => void;

  constructor(options: HumanInteractionOptions) {
    this.staticClient = options.client;
    this.getClientFn = options.getClient;
    this.isolatedEvaluator = options.evaluateAgent;
    this.notifyPointer = options.pointerUpdateCallback;
  }

  private get client(): Client {
    const c = this.getClientFn ? this.getClientFn() : this.staticClient;
    if (!c) {
      throw new Error('[HumanInteraction] No active CDP client available');
    }
    return c;
  }

  private async evaluateAgent<T>(expression: string): Promise<T | undefined> {
    try { return await this.isolatedEvaluator?.<T>(expression); }
    catch { return undefined; }
  }

  public async replaceText(text: string, options: TextInputOptions = {}): Promise<boolean> {
    if (options.selection && !validObservedTarget(options.selection.target)) return false;
    const client = this.client;
    const input = captureInputDomain(client);
    await options.beforeInput?.('prepare');
    if (this.client !== client) return false;
    const evaluate = options.selection?.evaluateAgent ?? this.evaluateAgent.bind(this);
    const payload = await evaluate<{ success: boolean; length: number; selected: boolean }>(`
        (() => {
          const active = ${FOCUSED_CONTROL_SOURCE}();
          ${options.selection ? `const target = window.__oyvyoTargets?.get(${JSON.stringify(options.selection.target.id)});
          if (target?.observationId !== ${JSON.stringify(options.selection.target.observationId)} || target.el !== active || !${ACTIONABILITY_SOURCE}(target, ${JSON.stringify(options.selection.target.point)}, 'text')) return {success:false,length:0,selected:false};` : ''}
          const isEditable = (el) => Boolean(el && !el.disabled && !el.matches(':disabled') && !el.readOnly && el.getAttribute?.('aria-disabled') !== 'true' && el.getAttribute?.('aria-readonly') !== 'true' && (
            (el.tagName === 'INPUT' && !['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes((el.type || '').toLowerCase())) ||
            el.tagName === 'TEXTAREA' || el.isContentEditable
          ));

          if (!active || !isEditable(active)) {
            return { success: false, length: 0, selected: false };
          }
          const metadata = {
            success: true,
            length: 0,
            selected: false,
          };
          if ('value' in active && typeof active.value === 'string') {
            const input = active;
            metadata.length = input.value ? input.value.length : 0;
            if (typeof input.select === 'function') {
              input.select();
              metadata.selected = true;
            }
            return metadata;
          }
          const editableTarget = active;
          if (editableTarget.isContentEditable) {
            metadata.length = editableTarget.textContent?.length ?? 0;
            try {
              const range = editableTarget.ownerDocument.createRange();
              range.selectNodeContents(editableTarget);
              const sel = editableTarget.ownerDocument.defaultView.getSelection();
              if (sel) {
                sel.removeAllRanges();
                sel.addRange(range);
                metadata.selected = true;
              }
            } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
            return metadata;
          }
          return { success: false, length: 0, selected: false };
        })();
      `
    );

    if (payload?.success !== true || !Number.isSafeInteger(payload.length) || payload.length < 0 || typeof payload.selected !== 'boolean' || (payload.length > 0 && !payload.selected) || this.client !== client) {
      return false;
    }

    await options.beforeInput?.('prepare');
    if (this.client !== client) return false;
    if (payload?.selected && payload.length > 0) {
      // Se selecionou tudo via DOM, um único Backspace limpa o campo instantaneamente
      await input.dispatchKeyEvent({
        type: 'keyDown',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      });
      await input.dispatchKeyEvent({
        type: 'keyUp',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      });
    }

    await options.beforeInput?.(payload.selected && payload.length > 0 ? 'write' : 'prepare');
    if (this.client !== client) return false;
    await this.insertText(input, text);

    // CDP emits the native input events. Do not send a synthetic change to
    // whichever control happens to be focused after an asynchronous insertion.
    return true;
  }

  /**
   * Move the virtual cursor to an absolute viewport position.
   * @param x Horizontal coordinate in CSS pixels.
   * @param y Vertical coordinate in CSS pixels.
   */
  public async moveMouse(x: number, y: number): Promise<void> {
    await captureInputDomain(this.client).dispatchMouseEvent({
      type: 'mouseMoved',
      x,
      y,
    });
    this.notifyPointer?.({ x, y });
  }

  /**
   * Click at the current or provided coordinates using the requested button.
   * When x/y are provided we perform a move first to avoid drift.
   */
  public async click(
    x?: number,
    y?: number,
    button: 'left' | 'right' | 'middle' = 'left',
    options: ClickInputOptions = {},
  ): Promise<void> {
    const client = this.client;
    const input = captureInputDomain(client);
    if (typeof x === 'number' && typeof y === 'number') {
      await input.dispatchMouseEvent({ type: 'mouseMoved', x, y });
      this.notifyPointer?.({ x, y });
    }
    await options.beforePress?.();
    if (this.client !== client) throw new Error('[HumanInteraction] Pointer input connection changed');
    await input.dispatchMouseEvent({
      type: 'mousePressed',
      button,
      x: x ?? 0,
      y: y ?? 0,
      clickCount: 1,
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    await input.dispatchMouseEvent({
      type: 'mouseReleased',
      button,
      x: x ?? 0,
      y: y ?? 0,
      clickCount: 1,
    });
  }

  /**
   * Type text character by character for better realism. For high-volume input,
   * consider batching with insertText and random delays.
   */
  public async typeText(text: string, options: TextInputOptions = {}): Promise<void> {
    const client = this.client;
    const input = captureInputDomain(client);
    await options.beforeInput?.('prepare');
    if (this.client !== client) throw new Error('[HumanInteraction] Text input connection changed');
    await this.insertText(input, text);
  }

  private async insertText(input: Client['Input'], text: string): Promise<void> {
    if (text.length > 1) {
      await input.insertText({ text });
      return;
    }
    for (const char of text) {
      await input.dispatchKeyEvent({
        type: 'keyDown',
        text: char,
        unmodifiedText: char,
        key: char,
      });
      await input.dispatchKeyEvent({
        type: 'keyUp',
        text: char,
        unmodifiedText: char,
        key: char,
      });
    }
  }

  /**
   * Press the Enter key using low-level key events, matching a real keyboard action.
   */
  public async pressEnter(options: TextInputOptions = {}): Promise<void> {
    const client = this.client;
    const input = captureInputDomain(client);
    await options.beforeInput?.('submit');
    if (this.client !== client) throw new Error('[HumanInteraction] Text input connection changed');
    await input.dispatchKeyEvent({
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
      text: '\r',
      unmodifiedText: '\r',
    });
    await input.dispatchKeyEvent({
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    });
  }

  /**
   * Apply one atomic scroll in CSS pixels. The legacy method name is retained
   * for callers; browser-owned smooth animation would outlive the action fence.
   * Positive values scroll down; negative values scroll up.
   */
  public async scrollSmooth(offsetY: number): Promise<void> {
    if (!Number.isFinite(offsetY)) throw new Error('[HumanInteraction] Invalid scroll offset');
    const applied = await this.evaluateAgent<boolean>(`(() => {
      window.scrollBy({ top: ${offsetY}, behavior: 'instant' });
      return true;
    })()`);
    if (applied !== true) throw new Error('[HumanInteraction] Isolated scroll context unavailable');
  }

  public async hover(x: number, y: number): Promise<void> {
    await this.moveMouse(x, y);
  }

  public async selectOption(selectorOrValue: string, value?: string, options?: SelectInputOptions): Promise<boolean> {
    if (options && !validObservedTarget(options.target)) return false;
    const targetVal = value ?? selectorOrValue;
    const evaluate = options?.evaluateAgent ?? this.evaluateAgent.bind(this);
    return (await evaluate<boolean>(`(() => {
      const active = ${FOCUSED_CONTROL_SOURCE}();
      const select = active?.tagName === 'SELECT' ? active : null;
      if (!select || !select.isConnected || select.matches(':disabled') || select.getAttribute('aria-disabled') === 'true' || select.getAttribute('aria-readonly') === 'true') return false;
      ${options ? `const target = window.__oyvyoTargets?.get(${options.target.id});
      if (target?.observationId !== ${JSON.stringify(options.target.observationId)} || target.el !== select || !${ACTIONABILITY_SOURCE}(target, ${JSON.stringify(options.target.point)}, 'select')) return false;` : ''}
      const value = ${JSON.stringify(targetVal)};
      const option = [...select.options].find(option => option.value === value && !option.disabled && !option.parentElement?.disabled);
      if (!option) return false;
      select.selectedIndex = option.index;
      if (select.selectedIndex !== option.index) return false;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`)) === true;
  }

  public async pressKey(key: string, modifiers: number = 0, options: KeyboardInputOptions = {}): Promise<void> {
    if (!modifiers && (key.toLowerCase() === 'enter' || key === 'Return')) {
      await this.pressEnter({ beforeInput: options.beforeKeyDown });
      return;
    }

    const client = this.client;
    const input = captureInputDomain(client);
    await options.beforeKeyDown?.();
    if (this.client !== client) throw new Error('[HumanInteraction] Keyboard input connection changed');

    const isEscape = key.toLowerCase() === 'escape' || key.toLowerCase() === 'esc';
    const isTab = key.toLowerCase() === 'tab';

    const eventData: any = {
      type: 'rawKeyDown',
      key,
      modifiers,
    };

    if (isEscape) {
      eventData.code = 'Escape';
      eventData.windowsVirtualKeyCode = 27;
      eventData.nativeVirtualKeyCode = 27;
    } else if (isTab) {
      eventData.code = 'Tab';
      eventData.windowsVirtualKeyCode = 9;
      eventData.nativeVirtualKeyCode = 9;
    } else if (key.length === 1 && /[a-z0-9]/i.test(key)) {
      eventData.code = /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : `Digit${key}`;
      eventData.windowsVirtualKeyCode = key.toUpperCase().charCodeAt(0);
    } else {
      const codes: Record<string, number> = { Enter: 13, Insert: 45, Delete: 46, Backspace: 8, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, ' ': 32 };
      if (codes[key]) { eventData.code = key === ' ' ? 'Space' : key; eventData.windowsVirtualKeyCode = codes[key]; }
    }

    await input.dispatchKeyEvent(eventData);
    await input.dispatchKeyEvent({
      ...eventData,
      type: 'keyUp',
    });
  }
}

export default HumanInteraction;
