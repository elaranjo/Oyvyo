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

  public getMode(): ControlMode {
    return this.mode;
  }

  public setMode(mode: ControlMode): void {
    this.mode = mode;
  }

  public async initVirtualDevices(): Promise<void> {
    // TODO(offline): Wire this up to your platform HID stack.
    // eslint-disable-next-line no-console
    console.info('[AIControl] initVirtualDevices() called — stub implementation.');
  }

  public moveMouseRel(dx: number, dy: number): void {
    // TODO(offline): emit relative mouse events via HID libraries.
    // eslint-disable-next-line no-console
    console.info('[AIControl] moveMouseRel stub', { dx, dy });
  }

  public click(button: 'left' | 'right' | 'middle'): void {
    // TODO(offline): emit button events via HID libraries.
    // eslint-disable-next-line no-console
    console.info('[AIControl] click stub', { button });
  }

  public typeKey(key: string): void {
    // TODO(offline): emit keyboard events via HID libraries.
    // eslint-disable-next-line no-console
    console.info('[AIControl] typeKey stub', { key });
  }

  public async shutdown(): Promise<void> {
    // TODO(offline): tear down virtual devices and release handles.
    // eslint-disable-next-line no-console
    console.info('[AIControl] shutdown() called — stub implementation.');
  }
}

export default AIControl;
