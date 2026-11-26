import { describe, expect, it } from 'vitest';
import { isTerminalTaskContinuation, isTerminalBindingReceipt, type TerminalTaskContinuation } from '../tools/terminal_task_continuation';
const packet: TerminalTaskContinuation = {
  schema_version: 1, before: { task_id: 'task', profile_id: 'profile', window_id: 'old-window', tab_id: 'old-tab', objective_revision: 1, generation: 4, observation_fingerprint: 'a'.repeat(64) },
  action_id: 'action', command_sha256: 'b'.repeat(64), evidence_sha256: 'c'.repeat(64),
  target: { profile_id: 'profile', window_id: 'new-window', tab_id: 'new-tab' },
};
const receipt = () => ({ continuation: structuredClone(packet), awaiting_observation: true, action_budget_used: 3, action_budget_limit: 20, planning_calls_used: 8, planning_calls_limit: 40 });
describe('terminal continuation closed contracts', () => {
  it('admits no approval, objective replacement or budget grant in a binding', () => {
    expect(isTerminalTaskContinuation(packet)).toBe(true);
    for (const key of ['authorized', 'additional_steps', 'objective', 'old_page']) expect(isTerminalTaskContinuation({ ...packet, [key]: true })).toBe(false);
    for (const target of [{ ...packet.target, profile_id: 'other' }, { ...packet.target, tab_id: 'tab.with.dots' }, { ...packet.target, window_id: 'https://host.invalid' }, { ...packet.target, authorized: true }]) expect(isTerminalTaskContinuation({ ...packet, target })).toBe(false);
  });
  it('requires exact evidence/destination, bounded planning and unchanged action budget', () => {
    expect(isTerminalBindingReceipt(receipt(), packet, { used: 3, limit: 20 })).toBe(true);
    for (const change of [{ action_budget_used: 2 }, { action_budget_limit: 21 }, { planning_calls_used: 41 }, { planning_calls_limit: Infinity }, { planning_calls_used: -1 }, { planning_calls_used: 1.5 }, { awaiting_observation: false }, { authorized: true }]) expect(isTerminalBindingReceipt({ ...receipt(), ...change }, packet, { used: 3, limit: 20 })).toBe(false);
    for (const key of ['action_id', 'command_sha256', 'evidence_sha256'] as const) {
      const value = receipt(); value.continuation[key] = key === 'action_id' ? 'other' : 'f'.repeat(64);
      expect(isTerminalBindingReceipt(value, packet, { used: 3, limit: 20 })).toBe(false);
    }
    const value = receipt(); value.continuation.before.generation++;
    expect(isTerminalBindingReceipt(value, packet, { used: 3, limit: 20 })).toBe(false);
  });
});
