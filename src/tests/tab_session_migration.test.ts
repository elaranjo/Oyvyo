import { sessionWindowId, bindSessionWindow, resolveLegacyClosedWindow } from '../session/window_identity';
import { describe, expect, it } from 'vitest';
import { migrateSessionSnapshot, validateSessionSnapshot, validateRecentlyClosedData } from '../session/types';
import { CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION, migrateBrowserDefaultSettings, validateTabSettings } from '../profiles/settings_schemas';

describe('tab/session migrations and privacy contracts', () => {
  it('migrates v1 snapshots with safe defaults and never adds runtime audio/loading fields', () => {
    const snapshot = migrateSessionSnapshot({
      schemaVersion: 1,
      profileId: 'profile-a',
      timestamp: Date.now(),
      windows: [{ id: 'window-a', tabs: [{ id: 'tab-a', url: 'https://example.com', title: 'Example' }], activeTabIndex: 0 }],
    });
    expect(snapshot.schemaVersion).toBe(2);
    expect(snapshot.windows[0].tabs[0]).toMatchObject({ pinned: false, muted: false });
    expect(snapshot.windows[0].tabs[0]).not.toHaveProperty('audible');
    expect(snapshot.windows[0].closingPolicy).toBe('new-tab');
  });

  it('accepts legacy validators while rejecting future versions and malformed closed windows', () => {
    expect(validateSessionSnapshot({ schemaVersion: 1, profileId: 'profile-a', timestamp: Date.now(), windows: [] })).toBeTruthy();
    expect(() => validateSessionSnapshot({ schemaVersion: 99, profileId: 'profile-a', timestamp: Date.now(), windows: [] })).toThrow();
    const recent = validateRecentlyClosedData({ schemaVersion: 1, profileId: 'profile-a', tabs: [], windows: [] });
    expect(recent.schemaVersion).toBe(1);
  });

  it('migrates profile-scoped tab preferences and enforces bounded values', () => {
    const migrated = migrateBrowserDefaultSettings({
      schemaVersion: 1,
      startup: { mode: 'new-tab', homePages: [] },
      search: { defaultProviderId: 'google', providers: [{ id: 'google', name: 'Google', searchUrlTemplate: 'https://google.com/?q={searchTerms}' }] },
      downloads: { askEveryTime: true },
      appearance: { defaultZoomLevel: 1, minFontSize: 6, standardFontSize: 16 },
      system: {},
    });
    expect(migrated.schemaVersion).toBe(CURRENT_BROWSER_SETTINGS_SCHEMA_VERSION);
    expect(migrated.tabs.openLinksInBackground).toBe(false);
    expect(() => validateTabSettings({ maxRecentlyClosed: 501 })).toThrow();
  });
});

it('retains a saved identity across Electron renumbering and resolves only unambiguous old window records', () => {
  const first = { id: 2 } as any;
  const saved = sessionWindowId(first);
  const restored = { id: 8 } as any;
  expect(sessionWindowId(restored)).not.toBe(saved);
  bindSessionWindow(restored, saved);
  expect(sessionWindowId(restored)).toBe(saved);
  expect(sessionWindowId({ id: 2 } as any)).not.toBe(saved);
  expect(resolveLegacyClosedWindow('window-2', [{ id: 'win-2' }])).toBe('win-2');
  expect(resolveLegacyClosedWindow('window-2', [{ id: 'win-2' }, { id: 'window-2' }])).toBeUndefined();
  expect(resolveLegacyClosedWindow('window-2', [{ id: 'win-8' }])).toBeUndefined();
});
