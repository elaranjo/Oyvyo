/**
 * STUB — does not implement HID drivers. For production, integrate `uinput`
 * (Linux), `IOHIDFamily` (macOS) or `ViGEm` (Windows). Here we export the
 * interface for a local plug-in that binds to platform-specific drivers.
 *
 * Example pseudocode for Linux using uinput:
 *
 * ```ts
 * // NOT EXECUTABLE — illustrative only
 * import { UInputDevice } from 'uinput-wrapper';
 *
 * async function registerMouse() {
 *   const device = await UInputDevice.create({
 *     name: 'AI-Virtual-Mouse',
 *     capabilities: ['BTN_LEFT', 'BTN_RIGHT'],
 *   });
 *   await device.emit('EV_REL', 'REL_X', dx);
 *   await device.emit('EV_REL', 'REL_Y', dy);
 *   await device.emit('EV_SYN', 'SYN_REPORT', 0);
 * }
 * ```
 *
 * All real integrations MUST occur offline with human review, auditing and
 * explicit user consent.
 */

import { t } from '../i18n/i18n';

export type ControlMode = 'USER' | 'AI';

export interface VirtualDeviceController {
  initVirtualDevices(): Promise<void>;
  moveMouseRel(dx: number, dy: number): void;
  click(button: 'left' | 'right' | 'middle'): void;
  typeKey(key: string): void;
  shutdown(): Promise<void>;
}

/**
 * AIControl keeps track of the physical control mode and exposes stubs that can
 * be extended with platform-specific HID integrations.
 */
export class AIControl implements VirtualDeviceController {
  private mode: ControlMode = 'USER';
  private robot: any = null;

  public getMode(): ControlMode {
    return this.mode;
  }

  public setMode(mode: ControlMode): void {
    this.mode = mode;
  }

  public async initVirtualDevices(): Promise<void> {
    try {
      this.robot = require('robotjs');
      console.info(t('ai.robotjs_initialized'));

      // Configurar delay e velocidade padrão
      this.robot.setMouseDelay(2);
      this.robot.setKeyboardDelay(2);

    } catch (error) {
      console.error('[AIControl] Failed to initialize robotjs:', error);
      this.robot = null;
    }
  }

  public moveMouseRel(dx: number, dy: number): void {
    if (!this.robot) return;

    try {
      const mouse = this.robot.getMousePos();
      this.robot.moveMouse(mouse.x + dx, mouse.y + dy);
      console.info('[AIControl] moveMouseRel', { dx, dy, to: { x: mouse.x + dx, y: mouse.y + dy } });
    } catch (err) {
      console.error('[AIControl] moveMouseRel failed', err);
    }
  }

  public click(button: 'left' | 'right' | 'middle'): void {
    if (!this.robot) return;

    try {
      // Mapear botões se necessário, robotjs usa strings
      this.robot.mouseClick(button);
      console.info('[AIControl] click', { button });
    } catch (err) {
      console.error('[AIControl] click failed', err);
    }
  }

  public typeKey(key: string): void {
    if (!this.robot) return;

    try {
      // Mapeamento básico para teclas especiais pode ser necessário
      const specialKeys: Record<string, string> = {
        '\n': 'enter',
        'Enter': 'enter',
        'Initial': 'enter', // Comum em alguns contextos
      };

      const mappedKey = specialKeys[key] || key;
      this.robot.keyTap(mappedKey);
      console.info('[AIControl] typeKey', { key, mappedKey });
    } catch (err) {
      console.error('[AIControl] typeKey failed', err);
    }
  }

  public async shutdown(): Promise<void> {
    this.robot = null;
    console.info(t('ai.shutdown_called'));
  }
}

export default AIControl;
