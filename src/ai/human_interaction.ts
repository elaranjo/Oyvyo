import type { Client } from 'chrome-remote-interface';

export interface HumanInteractionOptions {
  client?: Client;
  getClient?: () => Client | undefined;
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
  private readonly notifyPointer?: (coords: { x: number; y: number }) => void;

  constructor(options: HumanInteractionOptions) {
    this.staticClient = options.client;
    this.getClientFn = options.getClient;
    this.notifyPointer = options.pointerUpdateCallback;
  }

  private get client(): Client {
    const c = this.getClientFn ? this.getClientFn() : this.staticClient;
    if (!c) {
      throw new Error('[HumanInteraction] No active CDP client available');
    }
    return c;
  }

  public async replaceText(text: string): Promise<boolean> {
    const evaluation = await this.client.Runtime.evaluate({
      expression: `
        (() => {
          let active = document.activeElement;
          const isEditable = (el) => Boolean(el && (
            ('value' in el && !['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes((el.type || '').toLowerCase())) ||
            el.isContentEditable ||
            el.getAttribute?.('role') === 'textbox' ||
            (el.hasAttribute?.('contenteditable') && el.getAttribute?.('contenteditable') !== 'false') ||
            el.classList?.contains('ql-editor') ||
            el.closest?.('[contenteditable="true"], [role="textbox"], .ql-editor, .editor-content')
          ));

          if (!isEditable(active)) {
            const sel = window.getSelection();
            if (sel && sel.anchorNode) {
              let node = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
              while (node && !isEditable(node)) {
                node = node.parentElement;
              }
              if (node) active = node;
            }
          }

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
          const editableTarget = active.closest?.('[contenteditable="true"], [role="textbox"], .ql-editor, .editor-content') || active;
          if (editableTarget.isContentEditable || editableTarget.getAttribute?.('role') === 'textbox' || (editableTarget.hasAttribute?.('contenteditable') && editableTarget.getAttribute?.('contenteditable') !== 'false')) {
            metadata.length = editableTarget.textContent?.length ?? 0;
            try {
              const range = document.createRange();
              range.selectNodeContents(editableTarget);
              const sel = window.getSelection();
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
      `,
      awaitPromise: false,
    });

    const payload = evaluation.result?.value as
      | { success: boolean; length: number; selected?: boolean }
      | undefined;

    if (payload?.success === false) {
      return false;
    }

    if (payload?.selected && payload.length > 0) {
      // Se selecionou tudo via DOM, um único Backspace limpa o campo instantaneamente
      await this.client.Input.dispatchKeyEvent({
        type: 'keyDown',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      });
      await this.client.Input.dispatchKeyEvent({
        type: 'keyUp',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      });
    } else if (payload && payload.length > 0) {
      await this.deleteCharacters(payload.length);
    } else {
      // Fallback universal via teclado: Select All (Cmd+A no Mac / Ctrl+A no Linux/Windows) + Backspace
      const isMac = process.platform === 'darwin';
      const modifier = isMac ? 8 : 2;
      await this.pressKey('a', modifier).catch(() => {});
      await this.client.Input.dispatchKeyEvent({
        type: 'keyDown',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      }).catch(() => {});
      await this.client.Input.dispatchKeyEvent({
        type: 'keyUp',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      }).catch(() => {});
    }

    // Sempre executa a digitação do texto no elemento focado
    await this.typeText(text);

    // Disparar eventos sintéticos 'input' e 'change' para que frameworks reativos (React, Vue, etc.)
    // atualizem seu estado interno e exibam sugestões de autocomplete
    await this.client.Runtime.evaluate({
      expression: `
        (() => {
          const active = document.activeElement;
          if (active) {
            try {
              active.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
              active.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
            } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
          }
        })();
      `,
      awaitPromise: false,
    }).catch(() => {});

    return true;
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
    await new Promise((resolve) => setTimeout(resolve, 60));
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
    if (text.length > 1) {
      await this.client.Input.insertText({ text });
      return;
    }
    for (const char of text) {
      await this.client.Input.dispatchKeyEvent({
        type: 'keyDown',
        text: char,
        unmodifiedText: char,
        key: char,
      });
      await this.client.Input.dispatchKeyEvent({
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
  public async pressEnter(): Promise<void> {
    await this.client.Input.dispatchKeyEvent({
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    });
    await this.client.Input.dispatchKeyEvent({
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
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

  public async hover(x: number, y: number): Promise<void> {
    await this.moveMouse(x, y);
  }

  public async selectOption(selectorOrValue: string, value?: string): Promise<boolean> {
    const targetVal = value ?? selectorOrValue;
    const expr = `
      (() => {
        const active = document.activeElement;
        const selectEl = active instanceof HTMLSelectElement && !active.disabled ? active : null;
        if (selectEl) {
          selectEl.value = ${JSON.stringify(targetVal)};
          selectEl.dispatchEvent(new Event('change', { bubbles: true }));
          selectEl.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        }
        return false;
      })()
    `;
    const res = await this.client.Runtime.evaluate({
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    return Boolean(res?.result?.value);
  }

  public async pressKey(key: string, modifiers: number = 0): Promise<void> {
    if (key.toLowerCase() === 'enter' || key === 'Return') {
      await this.pressEnter();
      return;
    }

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
    }

    await this.client.Input.dispatchKeyEvent(eventData);
    await this.client.Input.dispatchKeyEvent({
      ...eventData,
      type: 'keyUp',
    });
  }

  private async deleteCharacters(count: number): Promise<void> {
    for (let index = 0; index < count; index += 1) {
      await this.client.Input.dispatchKeyEvent({
        type: 'keyDown',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      });
      await this.client.Input.dispatchKeyEvent({
        type: 'keyUp',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8,
      });
    }
  }
}

export default HumanInteraction;
