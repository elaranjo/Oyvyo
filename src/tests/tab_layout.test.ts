import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { clampContextMenuPosition, splitPinnedTabs } from '../ui/tab_layout';

describe('tab layout projections', () => {
  it('keeps pinned tabs in a stable, disjoint region when the active tab changes', () => {
    const tabs = [
      { id: 'pinned', isPinned: true },
      { id: 'regular-a', isPinned: false },
      { id: 'regular-b' },
    ];

    const first = splitPinnedTabs(tabs);
    const second = splitPinnedTabs(tabs.map((tab) => ({ ...tab, active: tab.id === 'pinned' })));

    expect(first.pinned.map((tab) => tab.id)).toEqual(['pinned']);
    expect(first.regular.map((tab) => tab.id)).toEqual(['regular-a', 'regular-b']);
    expect(second.pinned.map((tab) => tab.id)).toEqual(['pinned']);
    expect(new Set([...second.pinned, ...second.regular]).size).toBe(tabs.length);
  });

  it('clamps a context menu to the viewport instead of allowing an ancestor to cut it off', () => {
    expect(clampContextMenuPosition(250, 580, { width: 320, height: 640 })).toEqual({
      left: 88,
      top: 212,
    });
    expect(clampContextMenuPosition(-20, -10, { width: 320, height: 640 })).toEqual({
      left: 8,
      top: 8,
    });
  });

  it('registers the tab menu as a native-surface overlay', () => {
    const tabBarSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/TabBar.tsx'), 'utf8');

    expect(tabBarSource).toContain("setOverlayState('tab-context-menu', Boolean(contextMenu))");
    expect(tabBarSource).toContain("setOverlayState('tab-context-menu', false)");
  });

  it('preserves the original pinned app grid and full-window command modal', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/App.tsx'), 'utf8');
    const styles = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/styles.css'), 'utf8');

    const tabBarSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/TabBar.tsx'), 'utf8');
    expect(tabBarSource).toContain('className="pinned-apps"');
    expect(appSource).not.toContain('className="pinned-apps"');
    expect(tabBarSource).not.toContain('tabs-list--pinned');
    expect(appSource).toContain('className="command-modal-overlay active"');
    expect(appSource).not.toContain('dockCommandBar');
    expect(appSource).not.toContain('commandDockWidth');
    expect(styles).toContain('.pinned-apps {');
    expect(styles).not.toContain('.command-modal-overlay.docked');
  });
});
