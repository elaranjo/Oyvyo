/**
 * CdpInputDispatcher
 *
 * Despachador de eventos de entrada nativos via Chrome DevTools Protocol (Input domain).
 * Permite cliques semânticos no centro de nós acessíveis, digitação determinística e rolagem
 * sem depender de movimentação de cursor do sistema operacional.
 */

import type { AXNodeSnapshot } from './accessibility_tree';
import { captureInputDomain } from './input_session';
import type { Client } from 'chrome-remote-interface';

export interface ClickOptions {
  button?: 'left' | 'right' | 'middle';
  clickCount?: number;
  delayMs?: number;
  beforePress?: () => Promise<void>;
}

export interface TypeOptions {
  clearFirst?: boolean;
  delayBetweenKeysMs?: number;
}

export class CdpInputDispatcher {
  /**
   * Move o cursor virtual e dispara um clique completo (press + release) nas coordenadas especificadas.
   */
  public async clickAt(
    client: any,
    x: number,
    y: number,
    options: ClickOptions = {},
  ): Promise<void> {
    if (!client || !client.Input) {
      throw new Error('[CdpInputDispatcher] Cliente CDP inválido ou sem domínio Input');
    }

    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) throw new Error('[CdpInputDispatcher] Invalid CSS point');

    const input = captureInputDomain(client);
    const button = options.button ?? 'left';
    const clickCount = options.clickCount ?? 1;
    const delayMs = options.delayMs ?? 50;

    // 1. Move o cursor virtual
    await input.dispatchMouseEvent({
      type: 'mouseMoved',
      x,
      y,
    });

    await options.beforePress?.();

    // 2. Mouse pressed
    await input.dispatchMouseEvent({
      type: 'mousePressed',
      button,
      x,
      y,
      clickCount,
    });

    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    // 3. Mouse released
    await input.dispatchMouseEvent({
      type: 'mouseReleased',
      button,
      x,
      y,
      clickCount,
    });
  }

  /**
   * Clica no centro de um nó semântico da árvore de acessibilidade.
   */
  public async clickNode(
    client: any,
    node: AXNodeSnapshot,
    options: ClickOptions = {},
  ): Promise<{ clicked: boolean; x: number; y: number }> {
    let targetX: number | undefined = node.center?.x;
    let targetY: number | undefined = node.center?.y;

    if (targetX === undefined || targetY === undefined) {
      if (node.bounds) {
        targetX = Math.round(node.bounds.x + node.bounds.width / 2);
        targetY = Math.round(node.bounds.y + node.bounds.height / 2);
      }
    }

    if (targetX === undefined || targetY === undefined) {
      throw new Error(
        `[CdpInputDispatcher] Nó semântico "${node.name || node.role}" (ID: ${node.nodeId}) não possui coordenadas de bounding box`,
      );
    }

    await this.clickAt(client, targetX, targetY, options);
    return { clicked: true, x: targetX, y: targetY };
  }

  /**
   * Digita texto via CDP. Se clearFirst for true, seleciona tudo e apaga antes de inserir.
   */
  public async typeText(
    client: any,
    text: string,
    options: TypeOptions = {},
  ): Promise<void> {
    if (!client || !client.Input) {
      throw new Error('[CdpInputDispatcher] Cliente CDP inválido ou sem domínio Input');
    }

    const input = captureInputDomain(client);
    if (options.clearFirst) {
      await this.selectAllAndDelete(input);
    }

    if (options.delayBetweenKeysMs && options.delayBetweenKeysMs > 0) {
      for (const char of text) {
        await input.dispatchKeyEvent({
          type: 'keyDown',
          text: char,
          unmodifiedText: char,
        });
        await input.dispatchKeyEvent({
          type: 'keyUp',
        });
        await new Promise((resolve) => setTimeout(resolve, options.delayBetweenKeysMs));
      }
    } else {
      // Inserção em bloco de alta velocidade
      await input.insertText({ text });
    }
  }

  /**
   * Pressiona uma tecla especial (ex.: Enter, Tab, Escape, Backspace).
   */
  public async pressKey(client: any, key: string, modifiers?: number): Promise<void> {
    if (!client || !client.Input) {
      throw new Error('[CdpInputDispatcher] Cliente CDP inválido ou sem domínio Input');
    }

    const input = captureInputDomain(client);
    const keyLower = key.toLowerCase();
    let windowsVirtualKeyCode = 0;
    let code = key;

    if (keyLower === 'enter') {
      windowsVirtualKeyCode = 13;
      code = 'Enter';
    } else if (keyLower === 'tab') {
      windowsVirtualKeyCode = 9;
      code = 'Tab';
    } else if (keyLower === 'escape') {
      windowsVirtualKeyCode = 27;
      code = 'Escape';
    } else if (keyLower === 'backspace') {
      windowsVirtualKeyCode = 8;
      code = 'Backspace';
    }

    await input.dispatchKeyEvent({
      type: 'keyDown',
      key: code,
      code,
      windowsVirtualKeyCode,
      modifiers,
      ...(keyLower === 'enter' && (!modifiers || modifiers === 8) ? { text: '\r', unmodifiedText: '\r' } : {}),
    });

    await input.dispatchKeyEvent({
      type: 'keyUp',
      key: code,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
  }

  /**
   * Rola a visualização através de evento de mouse wheel.
   */
  public async scroll(
    client: any,
    x: number,
    y: number,
    deltaX: number,
    deltaY: number,
  ): Promise<void> {
    if (!client || !client.Input) {
      throw new Error('[CdpInputDispatcher] Cliente CDP inválido ou sem domínio Input');
    }

    const input = captureInputDomain(client);
    await input.dispatchMouseEvent({
      type: 'mouseWheel',
      x,
      y,
      deltaX,
      deltaY,
    });
  }

  private async selectAllAndDelete(input: Client['Input']): Promise<void> {
    const isMac = process.platform === 'darwin';
    const modifier = isMac ? 8 : 2; // 8 = Command, 2 = Control

    await input.dispatchKeyEvent({
      type: 'keyDown',
      key: 'a',
      code: 'KeyA',
      modifiers: modifier,
    });
    await input.dispatchKeyEvent({
      type: 'keyUp',
      key: 'a',
      code: 'KeyA',
      modifiers: modifier,
    });

    await input.dispatchKeyEvent({
      type: 'keyDown',
      key: 'Backspace',
      code: 'Backspace',
      windowsVirtualKeyCode: 8,
    });
    await input.dispatchKeyEvent({
      type: 'keyUp',
      key: 'Backspace',
      code: 'Backspace',
      windowsVirtualKeyCode: 8,
    });
  }
}
