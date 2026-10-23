import { describe, expect, it } from 'vitest';
import { matchingCommandActions, resolveCommandInput } from '../ui/command_bar';

describe('command bar input', () => {
  it('creates a blank tab only for empty input', () => {
    expect(resolveCommandInput('  ')).toEqual({ kind: 'blank' });
  });

  it('recognizes URLs and rejects blocked destinations', () => {
    expect(resolveCommandInput('example.com')).toEqual({ kind: 'url', url: 'https://example.com/' });
    expect(resolveCommandInput('localhost:3000')).toMatchObject({ kind: 'url' });
    expect(resolveCommandInput('javascript:alert(1)')).toMatchObject({ kind: 'blocked' });
  });

  it('routes free text to the agent and filters listed actions', () => {
    expect(resolveCommandInput('resuma esta página')).toEqual({ kind: 'agent', text: 'resuma esta página' });
    const labels = { 'agent-panel': 'Painel do Oyvyo', settings: 'Configurações', 'new-tab': 'Nova aba' };
    expect(matchingCommandActions('nova', labels)).toEqual(['new-tab']);
    expect(matchingCommandActions('', labels)).toEqual(['agent-panel', 'settings', 'new-tab']);
  });
});
