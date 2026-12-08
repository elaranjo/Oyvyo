import { describe, expect, it } from 'vitest';
import {
  parseTabSearchRequest,
  validateAgentPermissionResolution,
  validateBrowserImportProfile,
  validateTabGroupCreate,
  validateTabGroupUpdate,
  validateTabMutationOptions,
  validateTabPreferencesUpdate,
  validateNewTabPreferences,
  validateNewTabShortcut,
  validateNewTabShortcutId,
  validateNewTabShortcutOrder,
  validateSitePermissionMutation,
  validateSitePermissionOriginQuery,
  validateSitePermissionPromptResolution,
  validatePrivacyClearRequest,
  validatePrivacyInventoryRequest,
  validateBookmarkBarPreferencesRequest,
  validateBookmarkCreateRequest,
  validateBookmarkIdRequest,
  validateBookmarkMoveRequest,
  validateBookmarkQuery,
  validateBookmarkReorderRequest,
  validateBookmarkUpdateRequest,
  validateHistoryClearRequest,
  validateHistoryDeleteItemRequest,
  validateHistoryDeleteRangeRequest,
  validateHistoryQueryOptions,
  validateLegacyBookmarkMigration,
  validatePageToolRequest,
  validateBrowserSettingsPatch,
  validateProfileCreateRequest,
  validateProfileId,
  validateProfileRenameRequest,
  validateProfileTargetRequest,
  validateTabCreateOptions,
  validateTabIdList,
  validateTabCycleOptions,
  validateTabDuplicateOptions,
  validateBrowserBounds,
  validateBrowserLayout,
  validateOverlayState,
  validateAgentSettingsPayload,
  validateEmbeddedModelId,
  validateModelProvider,
  validateTabId,
  validateNavigationCommandPayload,
  validateNavigationSnapshotTabId,
  validateNavigationSuggestionRequest,
} from '../security/ipc_payload_schemas';

describe('privileged IPC payload schemas', () => {
  it('validates exact bounded navigation payloads before routing', () => {
    expect(validateNavigationSnapshotTabId(undefined)).toBe(true);
    expect(validateNavigationSnapshotTabId('tab_123')).toBe(true);
    expect(validateNavigationSnapshotTabId(12)).toBe(false);
    expect(validateNavigationSnapshotTabId('x'.repeat(161))).toBe(false);

    expect(validateNavigationSuggestionRequest({ query: 'flights', sequenceId: 0, limit: 10 })).toBe(true);
    expect(validateNavigationSuggestionRequest({ query: 'x', sequenceId: 0, profileId: 'other' })).toBe(false);
    expect(validateNavigationSuggestionRequest({ query: 'x', sequenceId: -1 })).toBe(false);
    expect(validateNavigationSuggestionRequest({ query: 'x', sequenceId: 1, limit: 101 })).toBe(false);
    expect(validateNavigationSuggestionRequest({ query: 'x'.repeat(2049), sequenceId: 1 })).toBe(false);

    expect(validateNavigationCommandPayload({ command: 'navigate', tabId: 'tab_1', url: 'https://example.test' })).toBe(true);
    expect(validateNavigationCommandPayload({ command: 'back', tabId: 'tab_1' })).toBe(true);
    expect(validateNavigationCommandPayload({ command: 'navigate', url: 'https://example.test', targetWindowId: 'other' })).toBe(false);
    expect(validateNavigationCommandPayload({ command: 'reload', url: 'https://example.test' })).toBe(false);
    expect(validateNavigationCommandPayload({ command: 'focus-location', tabId: 'tab_1' })).toBe(false);
    expect(validateNavigationCommandPayload({ command: 'navigate', tabId: '../other', url: 'https://example.test' })).toBe(false);
    expect(validateNavigationCommandPayload({ command: 'navigate', url: 'x'.repeat(8193) })).toBe(false);

  });

  it('validates bounded tab identifiers', () => {
    expect(validateTabId('tab-1')).toBe(true);
    expect(validateTabId('  ')).toBe(false);
    expect(validateTabId('x'.repeat(161))).toBe(false);
  });

  it('rejects unknown mutation keys while allowing the close-many tabIds field only there', () => {
    expect(validateTabMutationOptions({ confirmBeforeUnload: true })).toBe(true);
    expect(validateTabMutationOptions({ confirmBeforeUnload: true, ownerWindowId: 'window-b' })).toBe(false);
    expect(validateTabMutationOptions({ tabIds: ['tab-1'] })).toBe(false);
    expect(validateTabMutationOptions({ tabIds: ['tab-1'], expectedRevision: 2 }, true)).toBe(true);
    expect(validateTabMutationOptions({ tabIds: ['tab-1'], profileId: 'other' }, true)).toBe(false);
    expect(validateTabMutationOptions({ tabIds: [''] }, true)).toBe(false);
    expect(validateTabMutationOptions({ tabIds: Array.from({ length: 501 }, (_, i) => `tab-${i}`) }, true)).toBe(false);
  });

  it('bounds tab search inputs and rejects undeclared fields instead of silently clamping', () => {
    expect(parseTabSearchRequest('research')).toEqual({ valid: true, query: 'research', limit: 50 });
    expect(parseTabSearchRequest({ query: 'research', limit: 5 })).toEqual({ valid: true, query: 'research', limit: 5 });
    expect(parseTabSearchRequest({ query: 'x', limit: 101 })).toEqual({ valid: false });
    expect(parseTabSearchRequest({ query: 'x', profileId: 'other' })).toEqual({ valid: false });
    expect(parseTabSearchRequest('x'.repeat(2049))).toEqual({ valid: false });
  });

  it('accepts only declared tab preference and tab group fields', () => {
    expect(validateTabPreferencesUpdate({ cycleByRecentlyUsed: false })).toBe(true);
    expect(validateTabPreferencesUpdate({ cycleByRecentlyUsed: false, profileId: 'other' })).toBe(false);
    expect(validateTabGroupCreate({ name: 'Research', color: 'blue' })).toBe(true);
    expect(validateTabGroupCreate({ name: 'x'.repeat(65), color: 'blue' })).toBe(false);
    expect(validateTabGroupCreate({ name: 'Research', color: 'blue', targetWindowId: 'window-b' })).toBe(false);
    expect(validateTabGroupUpdate({ collapsed: true })).toBe(true);
    expect(validateTabGroupUpdate({ collapsed: true, profileId: 'other' })).toBe(false);
  });

  it('requires a bounded, exact agent permission resolution payload', () => {
    expect(validateAgentPermissionResolution({ requestId: 'req-1', approved: false, reason: 'Declined' })).toBe(true);
    expect(validateAgentPermissionResolution({ requestId: 'req-1', approved: false, partition: 'persist:other' })).toBe(false);
    expect(validateAgentPermissionResolution({ requestId: 'req-1', approved: false, reason: 'x'.repeat(257) })).toBe(false);
  });

  it('accepts only a bounded detected browser import profile shape', () => {
    expect(validateBrowserImportProfile({ browser: 'Chrome', profileName: 'Default', profilePath: '/tmp/chrome/Default' })).toBe(true);
    expect(validateBrowserImportProfile({ browser: 'Chrome', profileName: 'Default', profilePath: '/tmp/chrome/Default', partition: 'persist:other' })).toBe(false);
    expect(validateBrowserImportProfile({ browser: 'Chrome', profileName: '  ', profilePath: '/tmp/chrome/Default' })).toBe(false);
  });

  it('bounds new tab payloads and rejects unknown keys, duplicate ordering IDs, and empty updates', () => {
    expect(validateNewTabShortcut({ title: 'Docs', url: 'https://example.com' })).toBe(true);
    expect(validateNewTabShortcut({ title: 'Docs', url: 'https://example.com', profileId: 'other' })).toBe(false);
    expect(validateNewTabShortcut({ title: 'x', url: 'x'.repeat(8193) })).toBe(false);
    expect(validateNewTabShortcutId('shortcut-1')).toBe(true);
    expect(validateNewTabShortcutId('  ')).toBe(false);
    expect(validateNewTabShortcutOrder(['a', 'b'])).toBe(true);
    expect(validateNewTabShortcutOrder(['a', 'a'])).toBe(false);
    expect(validateNewTabPreferences({ showRecent: false })).toBe(true);
    expect(validateNewTabPreferences({ showRecent: false, debug: true })).toBe(false);
    expect(validateNewTabPreferences({})).toBe(false);
  });

  it('accepts only exact bounded site permission requests', () => {
    expect(validateSitePermissionPromptResolution({ requestId: 'r1', decision: 'deny' })).toBe(true);
    expect(validateSitePermissionPromptResolution({ requestId: 'r1', decision: 'deny', partition: 'x', profileId: 'other' })).toBe(false);
    expect(validateSitePermissionOriginQuery({ origin: 'https://example.com' })).toBe(true);
    expect(validateSitePermissionOriginQuery({ origin: 'https://example.com', extra: true })).toBe(false);
    expect(validateSitePermissionOriginQuery({}, false)).toBe(true);
    expect(validateSitePermissionMutation({ origin: 'https://example.com', capability: 'camera', decision: 'allow-once' }, true)).toBe(true);
    expect(validateSitePermissionMutation({ origin: 'https://example.com', capability: 'camera', decision: 'maybe' }, true)).toBe(true);
    expect(validateSitePermissionMutation({ origin: 'https://example.com', capability: 'camera', decision: 'deny', profileId: 'other' }, true)).toBe(false);
  });

  it('rejects privacy clear payloads that silently lose invalid fields or categories', () => {
    expect(validatePrivacyInventoryRequest(undefined)).toBe(true);
    expect(validatePrivacyInventoryRequest({ partition: 'persist:profile-a', extra: true })).toBe(false);
    expect(validatePrivacyClearRequest({ categories: ['cookies'], timeframe: 'last-24h' })).toBe(true);
    expect(validatePrivacyClearRequest({ categories: ['cookies', 'not-a-category'] })).toBe(false);
    expect(validatePrivacyClearRequest({ categories: ['cookies', 'cookies'] })).toBe(false);
    expect(validatePrivacyClearRequest({ categories: ['cookies'], timeframe: 'forever' })).toBe(false);
  });

  it('bounds and allowlists bookmark queries and mutations', () => {
    expect(validateBookmarkCreateRequest({ title: 'Example', url: 'https://example.com' }, 3)).toBe(true);
    expect(validateBookmarkCreateRequest({ title: 'Example', url: 'https://example.com', partition: 'other' }, 3)).toBe(false);
    expect(validateBookmarkUpdateRequest('bookmark-a', { title: 'Updated' }, 4)).toBe(true);
    expect(validateBookmarkUpdateRequest('bookmark-a', { title: 'Updated', profileId: 'other' }, 4)).toBe(false);
    expect(validateBookmarkIdRequest('bookmark-a', -1)).toBe(false);
    expect(validateBookmarkMoveRequest({ id: 'a', targetParentId: 'folder' }, 1)).toBe(true);
    expect(validateBookmarkReorderRequest({ parentId: 'folder', orderedChildIds: ['a', 'b'] }, 1)).toBe(true);
    expect(validateBookmarkReorderRequest({ parentId: 'folder', orderedChildIds: ['a', 'a'] }, 1)).toBe(false);
    expect(validateBookmarkBarPreferencesRequest({ visible: false })).toBe(true);
    expect(validateBookmarkBarPreferencesRequest({ visible: false, unexpected: true })).toBe(false);
    expect(validateBookmarkQuery('q'.repeat(2049))).toBe(false);
    expect(validateLegacyBookmarkMigration({ bookmarks: [{ title: 'X', url: 'https://example.com' }], barVisible: true })).toBe(true);
    expect(validateLegacyBookmarkMigration({ bookmarks: [{ title: 'X', url: 'https://example.com', partition: 'other' }] })).toBe(false);
  });

  it('bounds history queries and rejects malformed delete and clear requests', () => {
    expect(validateHistoryQueryOptions({ search: 'query', limit: 200, offset: 0 })).toBe(true);
    expect(validateHistoryQueryOptions({ search: 'q'.repeat(2049) })).toBe(false);
    expect(validateHistoryQueryOptions({ limit: 501 })).toBe(false);
    expect(validateHistoryQueryOptions({ startTime: 20, endTime: 10 })).toBe(false);
    expect(validateHistoryDeleteItemRequest({ urlOrId: 'https://example.com' })).toBe(true);
    expect(validateHistoryDeleteItemRequest({ urlOrId: 'x', partition: 'other' })).toBe(false);
    expect(validateHistoryDeleteRangeRequest({ startTime: 0, endTime: 100 })).toBe(true);
    expect(validateHistoryDeleteRangeRequest({ startTime: 100, endTime: 0 })).toBe(false);
    expect(validateHistoryClearRequest({ clearRelatedData: true })).toBe(true);
    expect(validateHistoryClearRequest({ clearRelatedData: true, profileId: 'other' })).toBe(false);
  });

  it('validates page tool payloads before print, save, zoom, and search operations', () => {
    expect(validatePageToolRequest('find-in-page', { text: 'title', matchCase: true })).toBe(true);
    expect(validatePageToolRequest('find-in-page', { text: 'title', partition: 'other' })).toBe(false);
    expect(validatePageToolRequest('set-zoom', { zoomLevel: 1.5 })).toBe(true);
    expect(validatePageToolRequest('set-zoom', { zoomLevel: 100 })).toBe(false);
    expect(validatePageToolRequest('print', { printBackground: true })).toBe(true);
    expect(validatePageToolRequest('print', { silent: true, executablePath: '/tmp/tool' })).toBe(false);
    expect(validatePageToolRequest('save-page', { format: 'MHTML' })).toBe(true);
    expect(validatePageToolRequest('share-page', { url: 'javascript:alert(1)' })).toBe(true);
  });

  it('rejects profile authority injection and unknown nested browser settings keys', () => {
    expect(validateProfileId('profile_123')).toBe(true);
    expect(validateProfileId('../profile')).toBe(false);
    expect(validateProfileCreateRequest({ name: 'Work', color: '#123456' })).toBe(true);
    expect(validateProfileCreateRequest({ name: 'Work', profileId: 'profile_other' })).toBe(false);
    expect(validateProfileRenameRequest({ id: 'profile_123', name: 'Personal' })).toBe(true);
    expect(validateProfileTargetRequest({ profileId: 'profile_123' })).toBe(true);
    expect(validateProfileTargetRequest({ profileId: 'profile_123', partition: 'persist:other' })).toBe(false);
    expect(validateBrowserSettingsPatch({ privacy: { blockThirdPartyCookies: true } })).toBe(true);
    expect(validateBrowserSettingsPatch({ privacy: { blockThirdPartyCookies: true, bypassSecurity: true } })).toBe(false);
    expect(validateBrowserSettingsPatch({ appearance: { fontFamily: 'system', payload: 'x' } })).toBe(false);
  });

  it('bounds tab, window layout, model, and agent settings IPC payloads', () => {
    expect(validateTabCreateOptions({ activation: 'background', pinned: true })).toBe(true);
    expect(validateTabCreateOptions({ activation: 'background', targetWindowId: 'w1', profileId: 'other' })).toBe(false);
    expect(validateTabIdList(['tab-a', 'tab-b'])).toBe(true);
    expect(validateTabIdList(['tab-a', 'tab-a'])).toBe(false);
    expect(validateTabCycleOptions({ cycleByRecentlyUsed: true })).toBe(true);
    expect(validateTabCycleOptions({ cycleByRecentlyUsed: true, partition: 'other' })).toBe(false);
    expect(validateTabDuplicateOptions({ activation: 'foreground', confirmSensitive: false })).toBe(true);
    expect(validateTabDuplicateOptions({ activation: 'foreground', confirmSensitive: false, windowId: 'other' })).toBe(false);
    expect(validateBrowserBounds({ x: 0, y: 0, width: 1200, height: 800 })).toBe(true);
    expect(validateBrowserBounds({ x: 0, y: 0, width: 1200, height: 800, windowId: 'other' })).toBe(false);
    expect(validateBrowserLayout(300, 70)).toBe(true);
    expect(validateBrowserLayout(Number.POSITIVE_INFINITY)).toBe(false);
    expect(validateOverlayState('generic-modal', true)).toBe(true);
    expect(validateOverlayState('generic-modal', 'true')).toBe(false);
    const agentSettings = { ollamaUrl: 'http://localhost:11434', models: { controller: 'a', action: 'c' }, simulateHuman: true, aiControlEnabled: false };
    expect(validateAgentSettingsPayload(agentSettings)).toBe(true);
    expect(validateAgentSettingsPayload({ ...agentSettings, models: { controller: 'a' } })).toBe(false);
    expect(validateAgentSettingsPayload({ ...agentSettings, models: { ...agentSettings.models, perception: 'retired' } })).toBe(false);
    expect(validateAgentSettingsPayload({ ...agentSettings, arbitrary: 'value' })).toBe(false);
    expect(validateModelProvider('gemini')).toBe(true);
    expect(validateModelProvider('openai')).toBe(true);
    expect(validateAgentSettingsPayload({ ...agentSettings, provider: 'openai', openaiApiKey: 'synthetic-key' })).toBe(true);
    expect(validateAgentSettingsPayload({ ...agentSettings, provider: 'openai', openaiApiKey: 10 })).toBe(false);
    expect(validateAgentSettingsPayload({ ...agentSettings, theme: 'dark' })).toBe(true);
    expect(validateAgentSettingsPayload({ ...agentSettings, theme: 'system' })).toBe(true);
    expect(validateAgentSettingsPayload({ ...agentSettings, theme: 'neon' })).toBe(false);
    expect(validateModelProvider('unknown')).toBe(false);
    expect(validateEmbeddedModelId('showui-2b')).toBe(true);
    expect(validateEmbeddedModelId('../outside')).toBe(false);
  });
});
