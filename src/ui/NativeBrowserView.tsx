import React, { useEffect, useRef, useState, useCallback } from 'react';
import type { Tab } from './TabBar';
import BookmarkBar from './BookmarkBar';
import { BookmarkManager } from './BookmarkManager';
import Icon from './Icon';
import { useTranslation } from './i18n';
import { getActiveTabUrl, shouldSyncActiveTabUrl } from './urlSync';
import { SitePermissionsPanel } from './SitePermissionsPanel';
import { CrashRecoveryPrompt } from './CrashRecoveryPrompt';
import { Omnibox } from './Omnibox';
import { BookmarksManagerPanel } from './BookmarksManagerPanel';
import { FindInPageBar } from './FindInPageBar';
import { ZoomControls } from './ZoomControls';
import WindowControls from './WindowControls';
import { shouldAcceptTabPreviewUpdate, shouldDisplayTabPreview } from './browser_preview_visibility';



interface NativeBrowserViewProps {
  isLocked?: boolean;
  agentBusy?: boolean;
  recoverableCrash?: { hasCrash?: boolean; tabCount?: number; windowCount?: number } | null;
  onRestoreCrash?: () => void;
  onDiscardCrash?: () => void;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  isAgentOpen?: boolean;
  onToggleAgentPanel?: () => void;
  onOpenSettings?: () => void;
}

interface NavHistoryEntry {
  index: number;
  url: string;
  title: string;
}

export const NativeBrowserView: React.FC<NativeBrowserViewProps> = ({
  isLocked,
  agentBusy = false,
  recoverableCrash,
  onRestoreCrash,
  onDiscardCrash,
  isSidebarCollapsed,
  onToggleSidebar,
  isAgentOpen,
  onToggleAgentPanel,
  onOpenSettings,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('https://www.google.com');
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [showBookmarksBar, setShowBookmarksBar] = useState<boolean>(() => BookmarkManager.isBarVisibleSync());
  const activeTabIdRef = useRef<string | null>(null);
  const tabsRef = useRef<Tab[]>([]);
  const { t } = useTranslation();

  const [navState, setNavState] = useState<{
    canGoBack: boolean;
    canGoForward: boolean;
    activeIndex: number;
    entries: NavHistoryEntry[];
  }>({
    canGoBack: false,
    canGoForward: false,
    activeIndex: -1,
    entries: [],
  });

  const [historyMenu, setHistoryMenu] = useState<{
    open: boolean;
    type: 'back' | 'forward';
    x: number;
    y: number;
    entries: NavHistoryEntry[];
  } | null>(null);

  const [isBookmarksManagerOpen, setIsBookmarksManagerOpen] = useState(false);

  useEffect(() => {
    const handleOpenBookmarks = () => setIsBookmarksManagerOpen(true);
    window.addEventListener('openBookmarksManager', handleOpenBookmarks);
    return () => window.removeEventListener('openBookmarksManager', handleOpenBookmarks);
  }, []);

  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressActiveRef = useRef<boolean>(false);

  useEffect(() => {
    if (!window.electronBrowser) return;

    const loadTabs = async () => {
      try {
        const result = await window.electronBrowser!.getTabList();
        tabsRef.current = result.tabs;
        activeTabIdRef.current = result.activeTabId;
        setTabs(result.tabs);
        setActiveTabId(result.activeTabId);
        const activeUrl = getActiveTabUrl(result.tabs, result.activeTabId);
        if (activeUrl !== null) setUrl(activeUrl);
      } catch (error) {
        console.error('Failed to load tab list:', error);
      }
    };

    loadTabs();

    const loadNavState = async () => {
      if (window.electronBrowser?.getNavigationState) {
        try {
          const res = await window.electronBrowser.getNavigationState();
          if (res?.state) {
            setNavState(res.state);
          }
        } catch (err) {
          console.error('Failed to get navigation state:', err);
        }
      }
    };

    loadNavState();

    const unsubscribeTabs = window.electronBrowser.onTabsUpdated((data) => {
      tabsRef.current = data.tabs;
      activeTabIdRef.current = data.activeTabId;
      setTabs(data.tabs);
      setActiveTabId(data.activeTabId);
      const activeUrl = getActiveTabUrl(data.tabs, data.activeTabId);
      if (activeUrl !== null) setUrl(activeUrl);
      loadNavState();
    });

    const unsubscribeTab = window.electronBrowser.onTabUpdated((data) => {
      tabsRef.current = tabsRef.current.map((tab) =>
        tab.id === data.id
          ? {
              ...tab,
              url: data.url,
              title: data.title,
              favicon: data.favicon ?? tab.favicon,
              snapshot: data.snapshot ?? tab.snapshot,
            }
          : tab
      );
      setTabs((prevTabs) =>
        prevTabs.map((tab) =>
          tab.id === data.id
            ? {
                ...tab,
                url: data.url,
                title: data.title,
                favicon: data.favicon ?? tab.favicon,
                snapshot: data.snapshot ?? tab.snapshot,
              }
            : tab
        )
      );
      if (shouldSyncActiveTabUrl(data.id, activeTabIdRef.current)) {
        setUrl(data.url);
      }
      loadNavState();
    });

    const unsubscribeSnapshot = window.electronBrowser.onNavigationSnapshotChanged?.((snapshot) => {
      if (snapshot?.tabId) {
        tabsRef.current = tabsRef.current.map((tab) =>
          tab.id === snapshot.tabId ? { ...tab, url: snapshot.committedUrl || tab.url, snapshot } : tab
        );
        setTabs((prevTabs) =>
          prevTabs.map((tab) =>
            tab.id === snapshot.tabId ? { ...tab, url: snapshot.committedUrl || tab.url, snapshot } : tab
          )
        );
        if (shouldSyncActiveTabUrl(snapshot.tabId, activeTabIdRef.current)) {
          setUrl(snapshot.committedUrl);
        }
      }
    });

    const unsubscribeLoading = window.electronBrowser.onTabLoading?.((data) => {
      tabsRef.current = tabsRef.current.map((tab) =>
        tab.id === data.tabId ? { ...tab, isLoading: data.isLoading } : tab
      );
      setTabs((prevTabs) =>
        prevTabs.map((tab) =>
          tab.id === data.tabId ? { ...tab, isLoading: data.isLoading } : tab
        )
      );
    });

    const unsubscribeNavState = window.electronBrowser.onNavigationStateChanged?.((state) => {
      setNavState(state);
    });

    return () => {
      unsubscribeTabs();
      unsubscribeTab();
      unsubscribeSnapshot?.();
      unsubscribeLoading?.();
      unsubscribeNavState?.();
    };
  }, []);

  useEffect(() => {
    const handleVisibilityChange = (e: Event) => {
      const customEvent = e as CustomEvent<boolean>;
      setShowBookmarksBar(customEvent.detail);
    };
    window.addEventListener('bookmarks-bar-visibility-changed', handleVisibilityChange);
    return () => {
      window.removeEventListener('bookmarks-bar-visibility-changed', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!containerRef.current || !window.electronBrowser) return;

    const syncBounds = () => {
      if (!containerRef.current || !window.electronBrowser) return;
      const rect = containerRef.current.getBoundingClientRect();
      const top = Math.round(rect.top);
      const left = Math.round(rect.left);
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);

      if (width > 0 && height > 0 && window.electronBrowser.updateCanvasBounds) {
        void window.electronBrowser.updateCanvasBounds({ x: left, y: top, width, height })
          .then((result) => {
            if (!result?.success) {
              console.warn('[BrowserView] Main process rejected native canvas bounds.', { left, top, width, height });
            }
          })
          .catch((error) => console.warn('[BrowserView] Could not sync native canvas bounds:', error));
      } else if (top > 0 && window.electronBrowser.setToolbarHeight) {
        void window.electronBrowser.setToolbarHeight(top)
          .catch((error) => console.warn('[BrowserView] Could not sync toolbar height:', error));
      }
    };

    syncBounds();
    const rafId = requestAnimationFrame(syncBounds);

    const resizeObserver = new ResizeObserver(() => {
      syncBounds();
    });
    resizeObserver.observe(containerRef.current);
    window.addEventListener('resize', syncBounds);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', syncBounds);
    };
  }, [showBookmarksBar, recoverableCrash, isSidebarCollapsed, isAgentOpen]);

  // Close history menu when clicking outside or pressing Escape
  useEffect(() => {
    if (!historyMenu) return;

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.browser-view__history-menu')) {
        setHistoryMenu(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHistoryMenu(null);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [historyMenu]);

  const openHistoryDropdown = useCallback(async (type: 'back' | 'forward', rect: DOMRect) => {
    let currentNav = navState;
    if (window.electronBrowser?.getNavigationState) {
      try {
        const res = await window.electronBrowser.getNavigationState();
        if (res?.state) {
          currentNav = res.state;
          setNavState(res.state);
        }
      } catch (err) {
        // ignore
      }
    }

    const { entries, activeIndex } = currentNav;
    let filtered: NavHistoryEntry[] = [];

    if (type === 'back') {
      filtered = entries.filter((e) => e.index < activeIndex).reverse();
    } else {
      filtered = entries.filter((e) => e.index > activeIndex);
    }

    if (filtered.length === 0) return;

    setHistoryMenu({
      open: true,
      type,
      x: Math.max(8, Math.round(rect.left)),
      y: Math.round(rect.bottom + 6),
      entries: filtered,
    });
  }, [navState]);

  const handleMouseDown = (e: React.MouseEvent<HTMLButtonElement>, type: 'back' | 'forward') => {
    if (e.button !== 0 || isLocked) return;
    const canNavigate = type === 'back' ? navState.canGoBack : navState.canGoForward;
    if (!canNavigate) return;

    isLongPressActiveRef.current = false;
    const rect = e.currentTarget.getBoundingClientRect();
    longPressTimerRef.current = setTimeout(() => {
      isLongPressActiveRef.current = true;
      void openHistoryDropdown(type, rect);
    }, 350);
  };

  const handleMouseUp = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleMouseLeave = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLButtonElement>, type: 'back' | 'forward') => {
    e.preventDefault();
    if (isLocked) return;
    const canNavigate = type === 'back' ? navState.canGoBack : navState.canGoForward;
    if (!canNavigate) return;
    const rect = e.currentTarget.getBoundingClientRect();
    void openHistoryDropdown(type, rect);
  };

  const handleSelectHistoryEntry = async (entryIndex: number) => {
    setHistoryMenu(null);
    if (window.electronBrowser?.goToHistoryIndex) {
      await window.electronBrowser.goToHistoryIndex(entryIndex);
      const result = await window.electronBrowser.getURL();
      setUrl(result.url);
    }
  };

  const handleNavigate = async (targetUrl?: string) => {
    const dest = targetUrl || url;
    if (isLocked || !dest || !window.electronBrowser) return;

    try {
      if (window.electronBrowser.executeNavigationCommand) {
        const result = await window.electronBrowser.executeNavigationCommand({ command: 'navigate', url: dest });
        if (!result.success) throw new Error(result.error || 'A navegação foi rejeitada.');
      } else {
        await window.electronBrowser.navigate(dest);
      }
    } catch (error) {
      console.error('Navigation failed:', error);
    }
  };

  const handleGoBackClick = async () => {
    if (isLongPressActiveRef.current) {
      isLongPressActiveRef.current = false;
      return;
    }
    if (isLocked || !navState.canGoBack || !window.electronBrowser) return;
    if (window.electronBrowser.executeNavigationCommand) {
      await window.electronBrowser.executeNavigationCommand({ command: 'back' });
    } else {
      await window.electronBrowser.goBack();
    }
    const result = await window.electronBrowser.getURL();
    setUrl(result.url);
  };

  const handleGoForwardClick = async () => {
    if (isLongPressActiveRef.current) {
      isLongPressActiveRef.current = false;
      return;
    }
    if (isLocked || !navState.canGoForward || !window.electronBrowser) return;
    if (window.electronBrowser.executeNavigationCommand) {
      await window.electronBrowser.executeNavigationCommand({ command: 'forward' });
    } else {
      await window.electronBrowser.goForward();
    }
    const result = await window.electronBrowser.getURL();
    setUrl(result.url);
  };

  const handleRefresh = async () => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser.executeNavigationCommand) {
      await window.electronBrowser.executeNavigationCommand({ command: 'reload' });
    } else {
      await window.electronBrowser.reload();
    }
  };

  const handleStopClick = async () => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser.executeNavigationCommand) {
      await window.electronBrowser.executeNavigationCommand({ command: 'stop' });
    }
  };

  const handleTabClick = async (tabId: string) => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser) {
      await window.electronBrowser.switchTab(tabId);
    }
  };



  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isActiveTabLoading = Boolean(activeTab?.isLoading);

  const [isSitePermissionsOpen, setIsSitePermissionsOpen] = useState(false);
  const [tabPreviewUrl, setTabPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!window.electronBrowser?.onTabPreviewUpdated) return;
    const unsub = window.electronBrowser.onTabPreviewUpdated((data) => {
      if (shouldAcceptTabPreviewUpdate(agentBusy, data.dataUrl, data.tabId, activeTabId)) {
        setTabPreviewUrl(data.dataUrl);
      }
    });
    return () => {
      unsub();
    };
  }, [activeTabId, agentBusy]);

  useEffect(() => {
    if (agentBusy) setTabPreviewUrl(null);
  }, [agentBusy]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('bookmarks-manager', isBookmarksManagerOpen);
    }
    return () => { void window.electronBrowser?.setOverlayState?.('bookmarks-manager', false); };
  }, [isBookmarksManagerOpen]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('site-permissions-dropdown', isSitePermissionsOpen);
    }
    return () => { void window.electronBrowser?.setOverlayState?.('site-permissions-dropdown', false); };
  }, [isSitePermissionsOpen]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('history-dropdown', Boolean(historyMenu?.open));
    }
    return () => { void window.electronBrowser?.setOverlayState?.('history-dropdown', false); };
  }, [historyMenu]);
  const currentOrigin = React.useMemo(() => {
    try {
      const u = new URL(url);
      if (['http:', 'https:', 'oyvyo:'].includes(u.protocol)) {
        return `${u.protocol}//${u.host}`;
      }
      return '';
    } catch {
      return '';
    }
  }, [url]);

  const isMac = window.electronBrowser?.isMac ?? (typeof navigator !== 'undefined' && navigator.platform.toUpperCase().indexOf('MAC') >= 0);

  return (
    <div className="browser-view" style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', overflow: 'hidden' }}>
      {/* Top Browser Navigation Bar */}
      <header className="browser-navbar">
        {isSidebarCollapsed && isMac && (
          <div
            className="traffic-lights-spacer"
            style={{ width: 72, height: '100%', WebkitAppRegion: 'drag', flexShrink: 0 } as any}
            title="Janela"
          />
        )}
        {isSidebarCollapsed && (
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onToggleSidebar}
            title="Expandir barra lateral (Cmd+S)"
            style={{ width: 28, height: 28, flexShrink: 0, marginLeft: isMac ? 2 : 0 }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect width="18" height="18" x="3" y="3" rx="2" />
              <path d="M9 3v18" />
              <path d="m14 9 3 3-3 3" />
            </svg>
          </button>
        )}

        <div className="nav-history">
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={handleGoBackClick}
            onMouseDown={(e) => handleMouseDown(e, 'back')}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseLeave}
            onContextMenu={(e) => handleContextMenu(e, 'back')}
            title={t('browser.back')}
            disabled={isLocked || !navState.canGoBack}
          >
            <Icon name="back" size={14} />
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={handleGoForwardClick}
            onMouseDown={(e) => handleMouseDown(e, 'forward')}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseLeave}
            onContextMenu={(e) => handleContextMenu(e, 'forward')}
            title={t('browser.forward')}
            disabled={isLocked || !navState.canGoForward}
          >
            <Icon name="forward" size={14} />
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={isActiveTabLoading ? handleStopClick : handleRefresh}
            title={isActiveTabLoading ? 'Parar' : t('browser.refresh')}
            disabled={isLocked}
          >
            <Icon name={isActiveTabLoading ? 'close' : 'refresh'} size={14} className={isActiveTabLoading ? 'icon--spin' : ''} />
          </button>
        </div>

        {/* Integrated Omnibox */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: 1, margin: '0 8px' }}>
          <Omnibox
            snapshot={activeTab?.snapshot}
            url={url}
            isLocked={isLocked}
            onNavigate={handleNavigate}
            onSwitchTab={handleTabClick}
            onOpenSiteInfo={currentOrigin ? () => setIsSitePermissionsOpen((prev) => !prev) : undefined}
          />
          <ZoomControls />
          {isSitePermissionsOpen && currentOrigin && (
            <SitePermissionsPanel
              origin={currentOrigin}
              onClose={() => setIsSitePermissionsOpen(false)}
              onOpenPrivacyManager={() => {
                window.dispatchEvent(new CustomEvent('openPrivacyManager'));
              }}
            />
          )}
        </div>

        {/* Canvas Actions */}
        <div className="canvas-actions">
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onOpenSettings}
            title="Configurações (⌘,)"
          >
            <Icon name="settings" size={14} />
          </button>

          <button
            type="button"
            className={`agent-toggle-btn ${isAgentOpen ? 'active' : ''}`}
            onClick={onToggleAgentPanel}
            title="Alternar Painel do Agente Oyvyo"
          >
            <svg className="spark-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
            </svg>
            <span>Agente Oyvyo</span>
          </button>

          {!isMac && !isAgentOpen && <WindowControls />}
        </div>
      </header>

      <FindInPageBar />

      {showBookmarksBar && (
        <BookmarkBar
          onNavigate={handleNavigate}
          onOpenBookmarksManager={() => setIsBookmarksManagerOpen(true)}
        />
      )}
      {isBookmarksManagerOpen && (
        <BookmarksManagerPanel
          onClose={() => setIsBookmarksManagerOpen(false)}
          onNavigate={(targetUrl) => {
            setIsBookmarksManagerOpen(false);
            handleNavigate(targetUrl);
          }}
        />
      )}
      {recoverableCrash && (
        <CrashRecoveryPrompt
          tabCount={recoverableCrash.tabCount}
          onRestore={onRestoreCrash || (() => {})}
          onDiscard={onDiscardCrash || (() => {})}
        />
      )}
      <div
        ref={containerRef}
        className="browser-view__native-container"
        style={{
          flex: 1,
          background: '#fff',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {shouldDisplayTabPreview(agentBusy, tabPreviewUrl) && (
          <img
            src={tabPreviewUrl}
            alt=""
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: 'top left',
              pointerEvents: 'none',
              userSelect: 'none',
            }}
          />
        )}
        <div className="browser-view__overlay-message">
          {t('browser.overlayMessage')}
        </div>
        {activeTab?.rendererState && (
          <section
            role="alert"
            aria-live="assertive"
            style={{
              position: 'absolute', inset: 0, zIndex: 20, display: 'flex',
              alignItems: 'center', justifyContent: 'center', flexDirection: 'column',
              gap: 12, padding: 24, background: 'rgba(248, 250, 252, 0.97)', color: '#172033',
            }}
          >
            <h2>{activeTab.rendererState === 'crashed' ? t('browser.rendererCrashed') : t('browser.rendererUnresponsive')}</h2>
            <p>{t('browser.rendererRecoveryHint')}</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => void handleRefresh()}>{t('browser.reloadTab')}</button>
              <button type="button" onClick={() => void window.electronBrowser?.closeTab(activeTab.id)}>{t('browser.closeTab')}</button>
            </div>
          </section>
        )}
      </div>

      {historyMenu && historyMenu.open && (
        <div
          className="browser-view__history-menu"
          role="menu"
          aria-label={historyMenu.type === 'back' ? t('browser.back') : t('browser.forward')}
          style={{
            position: 'fixed',
            top: historyMenu.y,
            left: historyMenu.x,
            minWidth: 260,
            maxWidth: 380,
            maxHeight: 340,
            overflowY: 'auto',
            background: 'rgba(255, 255, 255, 0.98)',
            backdropFilter: 'blur(20px) saturate(180%)',
            borderRadius: 10,
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.2), 0 1px 3px rgba(0, 0, 0, 0.1)',
            border: '1px solid rgba(0, 0, 0, 0.12)',
            padding: '6px 0',
            zIndex: 9999,
          }}
        >
          {historyMenu.entries.map((entry) => (
            <button
              key={entry.index}
              role="menuitem"
              onClick={() => handleSelectHistoryEntry(entry.index)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 12px',
                background: 'transparent',
                border: 'none',
                textAlign: 'left',
                cursor: 'pointer',
                transition: 'background 0.15s ease',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(38, 198, 218, 0.15)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
            >
              <Icon name="globe" size={14} style={{ color: '#64748b', flexShrink: 0 }} />
              <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1 }}>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 500,
                    color: '#1e293b',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {entry.title || entry.url}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    color: '#94a3b8',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {entry.url}
                </span>
              </div>
            </button>
          ))}
          <div style={{ height: 1, background: 'rgba(0, 0, 0, 0.08)', margin: '4px 0' }} />
          <button
            role="menuitem"
            onClick={() => {
              setHistoryMenu(null);
              window.dispatchEvent(new CustomEvent('openHistory'));
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 12px',
              background: 'transparent',
              border: 'none',
              textAlign: 'left',
              cursor: 'pointer',
              fontSize: 12,
              fontWeight: 500,
              color: '#0284c7',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(38, 198, 218, 0.15)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <Icon name="water_drop" size={14} style={{ flexShrink: 0 }} />
            <span>{t('history.showAll')}</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default NativeBrowserView;
