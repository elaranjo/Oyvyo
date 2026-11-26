import { expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { WebContentsDebuggerAdapter } from '../core/debugger_adapter';
import { HumanInteraction } from '../ai/human_interaction';
import { CdpInputDispatcher } from '../ai/cdp_input';

function target() {
  const debuggerTarget = new EventEmitter() as any; let attached = false;
  debuggerTarget.isAttached = () => attached;
  debuggerTarget.attach = () => { attached = true; }; debuggerTarget.detach = () => { attached = false; };
  debuggerTarget.sendCommand = vi.fn(async () => ({}));
  const contents = new EventEmitter() as any; contents.debugger = debuggerTarget; contents.isDestroyed = () => false;
  return contents;
}

it.each(['human-click', 'cdp-click', 'human-enter', 'human-modifier', 'human-type', 'human-replace', 'cdp-key', 'cdp-type', 'cdp-clear'])('stops the %s sequence when the same adapter retargets after the first consequential event', async scenario => {
  const adapter = new WebContentsDebuggerAdapter(), first = target(), second = target();
  await adapter.attach(first, 'first');
  let changed = false;
  first.debugger.sendCommand.mockImplementation(async (method: string, params: any) => {
    if (!changed && method.startsWith('Input.') && params.type !== 'mouseMoved') {
      changed = true; await adapter.attach(second, 'second'); second.debugger.sendCommand.mockClear();
    }
    return {};
  });
  const hi = new HumanInteraction({ client: adapter as any, evaluateAgent: async <T,>() => ({ success: true, length: 4, selected: true }) as T });
  const cdp = new CdpInputDispatcher();
  const run = () => {
    switch (scenario) {
      case 'human-click': return hi.click(20, 20);
      case 'cdp-click': return cdp.clickAt(adapter, 20, 20, { delayMs: 0 });
      case 'human-enter': return hi.pressEnter();
      case 'human-modifier': return hi.pressKey('a', 8);
      case 'human-type': return hi.typeText('x');
      case 'human-replace': return hi.replaceText('public');
      case 'cdp-key': return cdp.pressKey(adapter, 'Enter');
      case 'cdp-type': return cdp.typeText(adapter, 'public', { delayBetweenKeysMs: 1 });
      default: return cdp.typeText(adapter, 'public', { clearFirst: true });
    }
  };
  await expect(run()).rejects.toThrow('Input session changed after dispatch');
  expect(changed).toBe(true); expect(second.debugger.sendCommand).not.toHaveBeenCalled();
  const events = first.debugger.sendCommand.mock.calls.filter(([method]: [string]) => method.startsWith('Input.'));
  expect(events.filter(([, params]: [string, any]) => params.type !== 'mouseMoved')).toHaveLength(1);
});
