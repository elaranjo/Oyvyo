import type { PageToolCommandId } from './types';
import { createHash } from 'crypto';

export const BROWSER_TOOL_IDS = ['tab_create', 'tab_activate', 'tab_close', 'find', 'find_next', 'find_stop',
  'zoom_get', 'zoom_set', 'zoom_reset', 'save_page', 'save_pdf', 'copy_url', 'share_page'] as const;
export type BrowserToolId = typeof BROWSER_TOOL_IDS[number];
export type BrowserToolCommand =
  | { tool: 'tab_create'; url: string }
  | { tool: 'tab_activate' | 'tab_close'; tab_id: string }
  | { tool: 'find'; text: string; match_case: boolean }
  | { tool: 'find_next'; forward: boolean }
  | { tool: 'find_stop'; keep_selection: boolean }
  | { tool: 'zoom_get' | 'zoom_reset' | 'copy_url' | 'share_page' }
  | { tool: 'zoom_set'; factor: number }
  | { tool: 'save_page'; format: 'html_complete' | 'html_only' | 'mhtml' }
  | { tool: 'save_pdf'; landscape: boolean; print_background: boolean };
export interface BrowserToolScope {
  task_id: string; profile_id: string; window_id: string; tab_id: string;
  objective_revision: number; generation: number; observation_fingerprint: string;
}
export interface BrowserToolPlanningContext { scope: BrowserToolScope; available_tools: BrowserToolId[]; scoped_tabs: string[] }
export interface BrowserToolProposal { schema_version: 1; scope: BrowserToolScope; command: BrowserToolCommand }
export interface BrowserToolDispatchReceipt { schema_version: 1; scope: BrowserToolScope; action_id: string; command_sha256: string; dispatch_authorized: true }
export interface BrowserToolDispatchExpectation { scope: BrowserToolScope; actionId: string; digest: string }
export function isBrowserToolDispatchReceipt(value: unknown, expected: BrowserToolDispatchExpectation): value is BrowserToolDispatchReceipt {
  return object(value) && keys(value, ['schema_version', 'scope', 'action_id', 'command_sha256', 'dispatch_authorized']) &&
    value.schema_version === 1 && value.dispatch_authorized === true && isBrowserToolScope(value.scope) &&
    Object.keys(expected.scope).every(key => expected.scope[key as keyof BrowserToolScope] === (value.scope as BrowserToolScope)[key as keyof BrowserToolScope]) &&
    value.action_id === expected.actionId && value.command_sha256 === expected.digest;
}
export interface BrowserToolReview {
  schema_version: 1; scope: BrowserToolScope; tool: BrowserToolId; command_sha256: string;
  risk: BrowserToolRisk; permission: 'allow' | 'ask' | 'deny'; execution_authorized: false;
}
export type BrowserToolRisk = 'read' | 'reversible' | 'mutating' | 'sensitive';
export interface BrowserToolCapability {
  tool: BrowserToolId; available: boolean; platform: string;
  reason: 'available' | 'platform_unsupported' | 'service_unavailable' | 'scope_unavailable';
}
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const keys = (value: Record<string, unknown>, expected: string[]): boolean => Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
const text = (value: unknown, max: number): value is string => typeof value === 'string' && Boolean(value.trim()) && Buffer.byteLength(value, 'utf8') <= max && !/\p{Cc}|[\uD800-\uDFFF]/u.test(value);

export function isBrowserToolScope(value: unknown): value is BrowserToolScope {
  return object(value) && keys(value, ['task_id', 'profile_id', 'window_id', 'tab_id', 'objective_revision', 'generation', 'observation_fingerprint']) &&
    ['task_id', 'profile_id', 'window_id', 'tab_id'].every(key => text(value[key], 128)) &&
    ['objective_revision', 'generation'].every(key => Number.isSafeInteger(value[key]) && (value[key] as number) >= 1) &&
    typeof value.observation_fingerprint === 'string' && /^[a-f0-9]{64}$/.test(value.observation_fingerprint);
}
export function isBrowserToolCommand(value: unknown): value is BrowserToolCommand {
  if (!object(value)) return false;
  switch (value.tool) {
    case 'tab_create': {
      if (!keys(value, ['tool', 'url']) || !text(value.url, 8192)) return false;
      try { const url = new URL(value.url); return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password; }
      catch { return false; }
    }
    case 'tab_activate': case 'tab_close': return keys(value, ['tool', 'tab_id']) && text(value.tab_id, 128);
    case 'find': return keys(value, ['tool', 'text', 'match_case']) && text(value.text, 4096) && typeof value.match_case === 'boolean';
    case 'find_next': return keys(value, ['tool', 'forward']) && typeof value.forward === 'boolean';
    case 'find_stop': return keys(value, ['tool', 'keep_selection']) && typeof value.keep_selection === 'boolean';
    case 'zoom_get': case 'zoom_reset': case 'copy_url': case 'share_page': return keys(value, ['tool']);
    case 'zoom_set': return keys(value, ['tool', 'factor']) && typeof value.factor === 'number' && Number.isFinite(value.factor) && value.factor >= 0.25 && value.factor <= 5;
    case 'save_page': return keys(value, ['tool', 'format']) && ['html_complete', 'html_only', 'mhtml'].includes(value.format as string);
    case 'save_pdf': return keys(value, ['tool', 'landscape', 'print_background']) && typeof value.landscape === 'boolean' && typeof value.print_background === 'boolean';
    default: return false;
  }
}
export function isBrowserToolPlanningContext(value: unknown): value is BrowserToolPlanningContext {
  return object(value) && keys(value, ['scope', 'available_tools', 'scoped_tabs']) && isBrowserToolScope(value.scope) &&
    Array.isArray(value.available_tools) && value.available_tools.length <= 13 && new Set(value.available_tools).size === value.available_tools.length &&
    value.available_tools.every(tool => BROWSER_TOOL_IDS.includes(tool)) && Array.isArray(value.scoped_tabs) && value.scoped_tabs.length <= 128 &&
    new Set(value.scoped_tabs).size === value.scoped_tabs.length && value.scoped_tabs.every(tab => text(tab, 128));
}
export function browserToolActionCommand(value: unknown): BrowserToolCommand | undefined {
  if (!object(value) || value.action_type !== 'native_tool' || value.target_id != null || value.x != null || value.y != null ||
      typeof value.value !== 'string' || Buffer.byteLength(value.value, 'utf8') > 16384) return undefined;
  try { const command: unknown = JSON.parse(value.value); return isBrowserToolCommand(command) ? command : undefined; } catch { return undefined; }
}
export function isBrowserToolProposal(value: unknown): value is BrowserToolProposal {
  return object(value) && keys(value, ['schema_version', 'scope', 'command']) && value.schema_version === 1 && isBrowserToolScope(value.scope) && isBrowserToolCommand(value.command);
}
/** Policy floor only. No callback, receiver, path or permission is granted. */
export function browserToolPolicy(command: BrowserToolCommand): { risk: BrowserToolRisk; permission: 'allow' | 'ask' } {
  switch (command.tool) {
    case 'find': case 'find_next': case 'find_stop': case 'zoom_get': return { risk: 'read', permission: 'allow' };
    case 'zoom_set': case 'zoom_reset': return { risk: 'reversible', permission: 'allow' };
    case 'tab_create': case 'tab_activate': case 'tab_close': return { risk: 'mutating', permission: 'ask' };
    default: return { risk: 'sensitive', permission: 'ask' };
  }
}
export function browserToolCommandDigest(command: BrowserToolCommand): string {
  if (!isBrowserToolCommand(command)) throw new Error('invalid_native_tool_contract');
  return createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(command).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))).digest('hex');
}
export interface BrowserToolReviewExpectation {
  scope: BrowserToolScope; tool: BrowserToolId; digest: string; policy: ReturnType<typeof browserToolPolicy>;
}
export function isBrowserToolReview(value: unknown, expected: BrowserToolReviewExpectation): value is BrowserToolReview {
  return object(value) && keys(value, ['schema_version', 'scope', 'tool', 'command_sha256', 'risk', 'permission', 'execution_authorized']) &&
    value.schema_version === 1 && isBrowserToolScope(value.scope) &&
    Object.keys(expected.scope).every(key => expected.scope[key as keyof BrowserToolScope] === (value.scope as BrowserToolScope)[key as keyof BrowserToolScope]) &&
    value.tool === expected.tool && value.command_sha256 === expected.digest && value.risk === expected.policy.risk &&
    (value.permission === 'deny' || value.permission === 'ask' || value.permission === expected.policy.permission) && value.execution_authorized === false;
}
/** Mirrors Rust admission; successful validation is never an execution lease. */
export function admitBrowserToolProposal(value: unknown, current: BrowserToolScope, available: readonly BrowserToolId[], scopedTabs: readonly string[]): BrowserToolProposal {
  if (!isBrowserToolProposal(value) || !isBrowserToolScope(current)) throw new Error('invalid_native_tool_contract');
  if (Object.keys(current).some(key => current[key as keyof BrowserToolScope] !== value.scope[key as keyof BrowserToolScope])) throw new Error('stale_native_tool_scope');
  if (!available.includes(value.command.tool)) throw new Error('native_tool_unavailable');
  if ((value.command.tool === 'tab_activate' || value.command.tool === 'tab_close') && !scopedTabs.includes(value.command.tab_id)) throw new Error('native_tool_tab_outside_scope');
  return structuredClone(value);
}

export interface BrowserToolHostServices {
  createTab?: unknown; activateTab?: unknown; closeTab?: unknown;
  webContents?: { findInPage?: unknown; stopFindInPage?: unknown; getZoomFactor?: unknown; setZoomFactor?: unknown; printToPDF?: unknown; savePage?: unknown; getURL?: unknown };
  saveDialog?: unknown; clipboardWrite?: unknown;
  share?: { available: boolean; execute?: unknown };
}
export function browserToolCapabilities(platform: string, arch: string, services: BrowserToolHostServices, scopeAvailable = true): BrowserToolCapability[] {
  const target = `${platform}-${arch}`;
  const supported = ['darwin-arm64', 'win32-x64', 'linux-x64'].includes(target);
  const callable = (value: unknown): boolean => typeof value === 'function';
  const page = services.webContents;
  const zoom = callable(page?.getZoomFactor) && callable(page?.setZoomFactor);
  const available: Record<BrowserToolId, boolean> = {
    tab_create: callable(services.createTab), tab_activate: callable(services.activateTab), tab_close: callable(services.closeTab),
    find: callable(page?.findInPage), find_next: callable(page?.findInPage), find_stop: callable(page?.stopFindInPage),
    zoom_get: callable(page?.getZoomFactor), zoom_set: zoom, zoom_reset: zoom,
    save_page: callable(page?.savePage) && callable(services.saveDialog), save_pdf: callable(page?.printToPDF) && callable(services.saveDialog),
    copy_url: callable(page?.getURL) && callable(services.clipboardWrite),
    share_page: callable(page?.getURL) && services.share?.available === true && callable(services.share.execute),
  };
  return BROWSER_TOOL_IDS.map(tool => ({ tool, platform: target, available: scopeAvailable && supported && available[tool],
    reason: !scopeAvailable ? 'scope_unavailable' : !supported ? 'platform_unsupported' : available[tool] ? 'available' : 'service_unavailable' }));
}

/** Translate validated commands to existing services; no fake IPC invocation. */
export function browserPageToolInvocation(command: BrowserToolCommand): { command: PageToolCommandId; payload?: unknown } | null {
  if (!isBrowserToolCommand(command)) throw new Error('invalid_native_tool_contract');
  switch (command.tool) {
    case 'find': return { command: 'find-in-page', payload: { text: command.text, matchCase: command.match_case, findNext: false } };
    case 'find_next': return { command: 'find-next', payload: { forward: command.forward } };
    case 'find_stop': return { command: 'stop-find', payload: { action: command.keep_selection ? 'keepSelection' : 'clearSelection' } };
    case 'zoom_get': return { command: 'get-zoom' };
    case 'zoom_set': return { command: 'set-zoom', payload: { zoomLevel: command.factor } };
    case 'zoom_reset': return { command: 'zoom-reset' };
    case 'save_page': return { command: 'save-page', payload: { format: { html_complete: 'HTMLComplete', html_only: 'HTMLOnly', mhtml: 'MHTML' }[command.format] } };
    case 'save_pdf': return { command: 'print-to-pdf', payload: { landscape: command.landscape, printBackground: command.print_background } };
    case 'copy_url': return { command: 'copy-url' };
    case 'share_page': return { command: 'share-page' };
    default: return null; // Tab services have their own scoped adapter.
  }
}

export interface BrowserTabTransitionExpectation { before: BrowserToolScope; actionId: string; digest: string; targetTabId: string }
export interface BrowserTabTransitionReceipt { before: BrowserToolScope; action_id: string; command_sha256: string; tab_id: string }
/** Validated before ACK, recovery metadata or attached events are promoted. */
export function isBrowserTabTransitionReceipt(value: unknown, expected: BrowserTabTransitionExpectation): value is BrowserTabTransitionReceipt {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as BrowserTabTransitionReceipt;
  return Object.keys(v).length === 4 && ['before', 'action_id', 'command_sha256', 'tab_id'].every(key => Object.hasOwn(v, key)) &&
    isBrowserToolScope(v.before) && Object.keys(expected.before).every(key => v.before[key as keyof BrowserToolScope] === expected.before[key as keyof BrowserToolScope]) &&
    v.action_id === expected.actionId && v.command_sha256 === expected.digest && /^[a-f0-9]{64}$/.test(v.command_sha256) &&
    v.tab_id === expected.targetTabId && v.tab_id !== expected.before.tab_id;
}
