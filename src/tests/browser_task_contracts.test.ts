import { describe, expect, it } from 'vitest';
import fixture from './fixtures/browser_native_tools.v1.json';
import { BROWSER_TOOL_IDS, admitBrowserToolProposal, browserPageToolInvocation, browserToolCapabilities, browserToolPolicy,
  isBrowserToolCommand, isBrowserToolProposal, type BrowserToolScope, type BrowserToolHostServices } from '../tools/browser_task_contracts';

const scope: BrowserToolScope = { task_id: 'task', profile_id: 'profile', window_id: 'window', tab_id: 'tab', objective_revision: 1, generation: 2, observation_fingerprint: 'a'.repeat(64) };
const availableServices = (): BrowserToolHostServices => ({ createTab() {}, activateTab() {}, closeTab() {}, saveDialog() {}, clipboardWrite() {},
  webContents: { findInPage() {}, stopFindInPage() {}, getZoomFactor() {}, setZoomFactor() {}, printToPDF() {}, savePage() {}, getURL() {} } });

describe('browser-native task contracts', () => {
  it('matches the closed Rust wire vectors without execution or implicit export destinations', () => {
    expect(fixture.valid.map(command => command.tool)).toEqual([...BROWSER_TOOL_IDS]);
    for (const [index, value] of fixture.valid.entries()) {
      expect(isBrowserToolCommand(value)).toBe(true);
      if (!isBrowserToolCommand(value)) throw new Error('Invalid shared native command');
      expect(browserToolPolicy(value)).toEqual(fixture.policy[index]);
      const proposal = { schema_version: 1, scope, command: value };
      expect(isBrowserToolProposal(proposal)).toBe(true);
      expect(admitBrowserToolProposal(proposal, scope, BROWSER_TOOL_IDS, ['tab'])).toEqual(proposal);
    }
    for (const value of fixture.invalid) expect(isBrowserToolCommand(value)).toBe(false);
  });
  it.each(['task_id', 'profile_id', 'window_id', 'tab_id', 'objective_revision', 'generation', 'observation_fingerprint'] as const)('does not accept a proposal for another or stale %s', field => {
    const current = { ...scope, [field]: field === 'objective_revision' || field === 'generation' ? 3 : field === 'observation_fingerprint' ? 'b'.repeat(64) : 'other' };
    expect(() => admitBrowserToolProposal({ schema_version: 1, scope, command: { tool: 'copy_url' } }, current, BROWSER_TOOL_IDS, ['tab'])).toThrow('scope');
  });
  it('distinguishes missing service, foreign tab, invalid authority and mutable caller data', () => {
    const proposal = { schema_version: 1, scope, command: { tool: 'tab_activate', tab_id: 'foreign' } };
    expect(() => admitBrowserToolProposal(proposal, scope, BROWSER_TOOL_IDS, ['tab'])).toThrow('outside_scope');
    expect(() => admitBrowserToolProposal(proposal, scope, [], ['foreign'])).toThrow('unavailable');
    expect(isBrowserToolProposal({ ...proposal, approved: true })).toBe(false);
    expect(isBrowserToolProposal({ ...proposal, scope: { ...scope, sender_id: 1 } })).toBe(false);
    const admitted = admitBrowserToolProposal({ ...proposal, command: { tool: 'copy_url' } }, scope, BROWSER_TOOL_IDS, []);
    admitted.scope.window_id = 'mutated'; expect(scope.window_id).toBe('window');
    expect(browserToolPolicy({ tool: 'copy_url' })).toEqual({ risk: 'sensitive', permission: 'ask' });
    expect(browserToolPolicy({ tool: 'save_page', format: 'mhtml' }).permission).toBe('ask');
    expect(browserToolPolicy({ tool: 'share_page' }).permission).toBe('ask');
  });
  it('uses UTF-8 bounds and rejects invalid Unicode, nonfinite zoom and control payloads', () => {
    expect(isBrowserToolCommand({ tool: 'find', text: 'á'.repeat(2048), match_case: false })).toBe(true);
    for (const text of ['á'.repeat(2049), '\ud800', '\u0085']) expect(isBrowserToolCommand({ tool: 'find', text, match_case: false })).toBe(false);
    for (const factor of [NaN, Infinity, 0.24]) expect(isBrowserToolCommand({ tool: 'zoom_set', factor })).toBe(false);
  });
  it.each([['darwin', 'arm64'], ['win32', 'x64'], ['linux', 'x64']])('discovers actual host methods for %s/%s, keeping share unavailable', (platform, arch) => {
    const result = browserToolCapabilities(platform, arch, availableServices());
    expect(result.filter(capability => capability.available).map(capability => capability.tool)).toEqual(BROWSER_TOOL_IDS.filter(tool => tool !== 'share_page'));
    expect(result.at(-1)).toMatchObject({ tool: 'share_page', available: false, reason: 'service_unavailable' });
  });
  it('never equates an OS label or a method-shaped nonfunction with a working service', () => {
    expect(browserToolCapabilities('darwin', 'arm64', {}).every(capability => !capability.available)).toBe(true);
    expect(browserToolCapabilities('darwin', 'x64', availableServices()).every(capability => capability.reason === 'platform_unsupported')).toBe(true);
    const services = availableServices(); services.saveDialog = true;
    expect(browserToolCapabilities('linux', 'x64', services).filter(capability => ['save_page', 'save_pdf'].includes(capability.tool)).every(capability => !capability.available)).toBe(true);
    expect(browserToolCapabilities('linux', 'x64', availableServices(), false).every(capability => capability.reason === 'scope_unavailable')).toBe(true);
  });
  it('maps only validated commands to existing services without paths, sender IDs or arbitrary share content', () => {
    expect(browserPageToolInvocation({ tool: 'save_page', format: 'mhtml' })).toEqual({ command: 'save-page', payload: { format: 'MHTML' } });
    expect(browserPageToolInvocation({ tool: 'save_pdf', landscape: false, print_background: true })).toEqual({ command: 'print-to-pdf', payload: { landscape: false, printBackground: true } });
    expect(browserPageToolInvocation({ tool: 'share_page' })).toEqual({ command: 'share-page' });
    expect(browserPageToolInvocation({ tool: 'tab_activate', tab_id: 'tab' })).toBeNull();
    expect(() => browserPageToolInvocation({ tool: 'save_page', format: 'mhtml', filePath: '/tmp/not-authorized' } as any)).toThrow('invalid');
  });
});
