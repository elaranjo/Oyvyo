import { getNavigableUrl, resolveOmniboxInput } from '../navigation/input_resolver';

export type CommandInput =
  | { kind: 'blank' }
  | { kind: 'url'; url: string }
  | { kind: 'agent'; text: string }
  | { kind: 'blocked'; reason: string };

export function resolveCommandInput(value: string): CommandInput {
  const text = value.trim();
  if (!text) return { kind: 'blank' };
  const resolution = resolveOmniboxInput(text);
  if (resolution.type === 'blocked') {
    return { kind: 'blocked', reason: resolution.errorReason ?? 'INVALID_DESTINATION' };
  }
  if (resolution.type === 'url') {
    const url = getNavigableUrl(resolution);
    return url ? { kind: 'url', url } : { kind: 'blocked', reason: 'INVALID_DESTINATION' };
  }
  return { kind: 'agent', text };
}

export type CommandActionId = 'agent-panel' | 'settings' | 'new-tab';

export function matchingCommandActions(query: string, labels: Record<CommandActionId, string>): CommandActionId[] {
  const needle = query.trim().toLocaleLowerCase();
  const actions: CommandActionId[] = ['agent-panel', 'settings', 'new-tab'];
  return needle ? actions.filter((action) => labels[action].toLocaleLowerCase().includes(needle)) : actions;
}
