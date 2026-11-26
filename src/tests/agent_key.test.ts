import { describe, expect, it, vi } from 'vitest';
import { parseAgentKey } from '../security/agent_key';
import { permissionDestination } from '../security/agent_action_destination';
import { HumanInteraction } from '../ai/human_interaction';

describe('authorized keyboard chord contract', () => {
  it.each([
    ['Control+V', 'v', 2, 'paste'], ['Command+V', 'v', 4, 'paste'], ['ControlLeft+KeyV', 'v', 2, 'paste'],
    ['Ctrl+Shift+V', 'V', 10, 'paste'], ['Shift+Insert', 'Insert', 8, 'paste'], ['Ctrl+Insert', 'Insert', 2, 'copy'],
    ['Meta+C', 'c', 4, 'copy'], ['Control+X', 'x', 2, 'cut'], ['Shift+Delete', 'Delete', 8, 'cut'],
  ])('normalizes %s and displays the exact clipboard operation', (value, key, modifiers, clipboard) => {
    const parsed = parseAgentKey(String(value));
    expect(parsed).toEqual({ key, modifiers, clipboard });
    const display = permissionDestination({ actionId: 'one', actionType: 'key', value: String(value) }, undefined, 'https://source.test/path?secret=private');
    expect(display.transferPurpose).toBe(`clipboard_${clipboard}`);
    expect(display.destinationOrigin).toBeUndefined();
  });
  it('displays a paste receiver only from the observed active document', () => {
    const target = { interactionContext: { active: true, document_origin: 'https://receiver.test' } } as any;
    const action = { actionId: 'paste', actionType: 'key', value: 'Ctrl+V' };
    expect(permissionDestination(action, target, 'https://source.test')).toEqual({ destinationOrigin: 'https://receiver.test', transferPurpose: 'clipboard_paste' });
    target.interactionContext.active = false;
    expect(permissionDestination(action, target, 'https://source.test').destinationOrigin).toBeUndefined();
  });
  it.each(['Ctrl+V+C', 'Control+Shift+Delete', 'Ctrl+Shift+C', 'Alt+V', 'Control+O', 'Ctrl+Tab', '\u0016', '\u0085', '\u009f'])('rejects ambiguous or native-tool shortcut %s before dispatch', value => {
    expect(() => parseAgentKey(value)).toThrow();
  });
  it('preserves modifiers and portable key codes in the actual human-interaction adapter without touching the clipboard', async () => {
    const dispatchKeyEvent = vi.fn(async () => {});
    const human = new HumanInteraction({ client: { Input: { dispatchKeyEvent } } as any });
    const parsed = parseAgentKey('Control+V');
    await human.pressKey(parsed.key, parsed.modifiers);
    expect(dispatchKeyEvent.mock.calls).toEqual([
      [{ type: 'rawKeyDown', key: 'v', code: 'KeyV', modifiers: 2, windowsVirtualKeyCode: 86 }],
      [{ type: 'keyUp', key: 'v', code: 'KeyV', modifiers: 2, windowsVirtualKeyCode: 86 }],
    ]);
  });
});
