import type { Client } from 'chrome-remote-interface';

export interface HumanInteractionOptions {
  client: Client;
  pointerUpdateCallback?: (coords: { x: number; y: number }) => void;
}

/**
 * HumanInteraction encapsulates realistic DOM-level user actions using the
 * Chrome DevTools Protocol (CDP). All commands keep jitter and advanced motion
 * outside the scope of this scaffold; production builds can add bezier paths,
 * delays, and event batching on top of these primitives.
 */
export class HumanInteraction {
  private readonly client: Client;
  private readonly notifyPointer?: (coords: { x: number; y: number }) => void;

  constructor(options: HumanInteractionOptions) {
    this.client = options.client;
    this.notifyPointer = options.pointerUpdateCallback;
  }

  /**
   * Move the virtual cursor to an absolute viewport position.
   * @param x Horizontal coordinate in CSS pixels.
   * @param y Vertical coordinate in CSS pixels.
   */
  public async moveMouse(x: number, y: number): Promise<void> {
    await this.client.Input.dispatchMouseEvent({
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
  ): Promise<void> {
    if (typeof x === 'number' && typeof y === 'number') {
      await this.moveMouse(x, y);
    }
    await this.client.Input.dispatchMouseEvent({
      type: 'mousePressed',
      button,
      x: x ?? 0,
      y: y ?? 0,
      clickCount: 1,
    });
    await this.client.Input.dispatchMouseEvent({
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
  public async typeText(text: string): Promise<void> {
    for (const char of text) {
      await this.client.Input.dispatchKeyEvent({
        type: 'keyDown',
        text: char,
        unmodifiedText: char,
      });
      await this.client.Input.dispatchKeyEvent({
        type: 'keyUp',
        text: char,
        unmodifiedText: char,
      });
    }
  }

  /**
   * Paste text into the focused element using DOM APIs. Some pages require
   * clipboard permissions; this approach uses execCommand as a portable fallback.
   */
  public async pasteText(text: string): Promise<void> {
    await this.client.Runtime.evaluate({
      expression: `
        (() => {
          const active = document.activeElement;
          if (!active) { return { success: false }; }
          const pasteEvent = new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            dataType: 'text/plain',
            data: ${JSON.stringify(text)},
          });
          active.dispatchEvent(pasteEvent);
          if ('value' in active) {
            const start = active.selectionStart ?? active.value.length;
            const end = active.selectionEnd ?? active.value.length;
            active.value = active.value.slice(0, start) + ${JSON.stringify(
              text,
            )} + active.value.slice(end);
            active.selectionStart = active.selectionEnd = start + ${text.length};
          }
          return { success: true };
        })();
      `,
      awaitPromise: false,
    });
  }

  /**
   * Scroll the page smoothly by the provided offset in CSS pixels.
   * Positive values scroll down; negative values scroll up.
   */
  public async scrollSmooth(offsetY: number): Promise<void> {
    await this.client.Runtime.evaluate({
      expression: `
        window.scrollBy({
          top: ${offsetY},
          behavior: 'smooth'
        });
        true;
      `,
      awaitPromise: false,
    });
  }
}

export default HumanInteraction;
