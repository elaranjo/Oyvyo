import React, { useEffect, useRef, useState, useCallback } from 'react';
import TabBar, { Tab } from './TabBar';
import BookmarkBar from './BookmarkBar';
import { BookmarkManager } from './BookmarkManager';
import Icon from './Icon';
import ProfileSelector from './ProfileSelector';
import { useTranslation } from './i18n';
import { getActiveTabUrl, shouldSyncActiveTabUrl } from './urlSync';
import { SitePermissionsPanel } from './SitePermissionsPanel';
import { CrashRecoveryPrompt } from './CrashRecoveryPrompt';
import { Omnibox } from './Omnibox';
import { BookmarksManagerPanel } from './BookmarksManagerPanel';
import { FindInPageBar } from './FindInPageBar';
import { ZoomControls } from './ZoomControls';



interface NativeBrowserViewProps {
  onNavigate?: (url: string) => void;
  isLocked?: boolean;
  cdpConnected?: boolean | null;
  recoverableCrash?: { hasCrash?: boolean; tabCount?: number; windowCount?: number } | null;
  onRestoreCrash?: () => void;
  onDiscardCrash?: () => void;
}

interface NavHistoryEntry {
  index: number;
  url: string;
  title: string;
}

export const NativeBrowserView: React.FC<NativeBrowserViewProps> = ({
  onNavigate,
  isLocked,
  cdpConnected,
  recoverableCrash,
  onRestoreCrash,
  onDiscardCrash,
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

    const syncToolbarHeight = () => {
      if (!containerRef.current || !window.electronBrowser) return;
      const rect = containerRef.current.getBoundingClientRect();
      const top = Math.round(rect.top);
      if (top > 0 && window.electronBrowser.setToolbarHeight) {
        window.electronBrowser.setToolbarHeight(top);
      }
    };

    syncToolbarHeight();
    const rafId = requestAnimationFrame(syncToolbarHeight);

    const resizeObserver = new ResizeObserver(() => {
      syncToolbarHeight();
    });
    resizeObserver.observe(containerRef.current);
    window.addEventListener('resize', syncToolbarHeight);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', syncToolbarHeight);
    };
  }, [showBookmarksBar, recoverableCrash]);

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
        await window.electronBrowser.executeNavigationCommand({ command: 'navigate', url: dest });
      } else {
        await window.electronBrowser.navigate(dest);
      }
      if (onNavigate) {
        onNavigate(dest);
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

  const handleHomeClick = async () => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser.executeNavigationCommand) {
      await window.electronBrowser.executeNavigationCommand({ command: 'home' });
    } else {
      await window.electronBrowser.navigate('https://www.google.com');
    }
  };

  const handleToggleDevTools = async () => {
    if (window.electronBrowser) {
      await window.electronBrowser.toggleDevTools();
    }
  };

  const handleNewTab = async () => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser) {
      await window.electronBrowser.createTab();
    }
  };

  const handleTabClick = async (tabId: string) => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser) {
      await window.electronBrowser.switchTab(tabId);
    }
  };

  const handleTabClose = async (tabId: string) => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser) {
      await window.electronBrowser.closeTab(tabId);
    }
  };

  const handleReorderTabs = async (orderedTabIds: string[]) => {
    // Optimistically update local tabs state
    const tabMap = new Map(tabs.map((t) => [t.id, t]));
    const reorderedTabs = orderedTabIds
      .map((id) => tabMap.get(id))
      .filter((t): t is Tab => t !== undefined);
    setTabs(reorderedTabs);
    tabsRef.current = reorderedTabs;

    if (window.electronBrowser?.reorderTabs) {
      await window.electronBrowser.reorderTabs(orderedTabIds);
    }
  };



  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isActiveTabLoading = Boolean(activeTab?.isLoading);

  const [isSitePermissionsOpen, setIsSitePermissionsOpen] = useState(false);
  const [tabPreviewUrl, setTabPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!window.electronBrowser?.onTabPreviewUpdated) return;
    const unsub = window.electronBrowser.onTabPreviewUpdated((data) => {
      if (data.tabId === activeTabId || !data.tabId) {
        setTabPreviewUrl(data.dataUrl);
      }
    });
    return () => {
      unsub();
    };
  }, [activeTabId]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('site-permissions-dropdown', isSitePermissionsOpen);
    }
  }, [isSitePermissionsOpen]);

  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('history-dropdown', Boolean(historyMenu?.open));
    }
  }, [historyMenu]);
  const currentOrigin = React.useMemo(() => {
    try {
      const u = new URL(url);
      if (['http:', 'https:', 'aether:'].includes(u.protocol)) {
        return `${u.protocol}//${u.host}`;
      }
      return '';
    } catch {
      return '';
    }
  }, [url]);

  return (
    <div className="browser-view">
      <TabBar
        tabs={tabs}
        activeTabId={activeTabId}
        onTabClick={handleTabClick}
        onTabClose={handleTabClose}
        onNewTab={handleNewTab}
        onReorderTabs={handleReorderTabs}
      />
      <div className={`browser-view__toolbar ${isLocked ? 'browser-view__toolbar--locked' : ''}`}>
        <div className="browser-view__navigation">
          <button
            className="browser-view__nav-button"
            onClick={handleGoBackClick}
            onMouseDown={(e) => handleMouseDown(e, 'back')}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseLeave}
            onContextMenu={(e) => handleContextMenu(e, 'back')}
            title={t('browser.back')}
            disabled={isLocked || !navState.canGoBack}
          >
            <Icon name="back" size={16} />
          </button>
          <button
            className="browser-view__nav-button"
            onClick={handleGoForwardClick}
            onMouseDown={(e) => handleMouseDown(e, 'forward')}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseLeave}
            onContextMenu={(e) => handleContextMenu(e, 'forward')}
            title={t('browser.forward')}
            disabled={isLocked || !navState.canGoForward}
          >
            <Icon name="forward" size={16} />
          </button>
          <button
            className={`browser-view__nav-button ${isActiveTabLoading ? 'browser-view__nav-button--loading' : ''}`}
            onClick={isActiveTabLoading ? handleStopClick : handleRefresh}
            title={isActiveTabLoading ? 'Parar' : t('browser.refresh')}
            disabled={isLocked}
          >
            <Icon name={isActiveTabLoading ? 'close' : 'refresh'} size={16} className={isActiveTabLoading ? 'icon--spin' : ''} />
          </button>
          <button
            className="browser-view__nav-button"
            onClick={handleHomeClick}
            title="Página Inicial"
            disabled={isLocked}
          >
            <Icon name="home" size={16} />
          </button>
          <button
            className="browser-view__nav-button"
            onClick={() => window.dispatchEvent(new CustomEvent('openHistory'))}
            title="Histórico (Ctrl+H)"
          >
            <Icon name="water_drop" size={16} />
          </button>
          <button
            className="browser-view__nav-button"
            onClick={() => window.dispatchEvent(new CustomEvent('openDownloads'))}
            title={t('downloads.title') || "Downloads (Ctrl+J)"}
          >
            <Icon name="download" size={16} />
          </button>
          <button
            className="browser-view__nav-button browser-view__devtools-button"
            onClick={handleToggleDevTools}
            title={t('browser.devtools')}
          >
            <Icon name="devtools" size={16} />
          </button>
          {onNavigate && (
            <>
              <button
                className="browser-view__nav-button browser-view__ai-button"
                onClick={() => {
                  const event = new CustomEvent('openAIPanel', { detail: 'chat' });
                  window.dispatchEvent(event);
                }}
                title={t('browser.aiAssistant')}
              >

                <Icon name="sparkles" size={16} />
              </button>
            </>
          )}
          <ProfileSelector className="browser-view__profile-selector" />
        </div>
        <div
          className={`browser-view__cdp-indicator ${
            cdpConnected === true
              ? 'browser-view__cdp-indicator--connected'
              : cdpConnected === false
                ? 'browser-view__cdp-indicator--disconnected'
                : ''
          }`}
          title={
            cdpConnected === true
              ? t('browser.cdpConnected')
              : cdpConnected === false
                ? t('browser.cdpDisconnected')
                : t('browser.cdpUnknown')
          }
          aria-label={
            cdpConnected === true
              ? t('browser.cdpConnected')
              : cdpConnected === false
                ? t('browser.cdpDisconnected')
                : t('browser.cdpUnknown')
          }
        />
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: 1, gap: '6px' }}>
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
      </div>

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
        {tabPreviewUrl && (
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
