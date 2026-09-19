import React, { useEffect, useRef, useState } from 'react';
import TabBar, { Tab } from './TabBar';
import BookmarkBar from './BookmarkBar';
import { BookmarkManager } from './BookmarkManager';
import Icon from './Icon';
import TextInput from './TextInput';
import ProfileSelector from './ProfileSelector';
import { useTranslation } from './i18n';
import { getActiveTabUrl, shouldSyncActiveTabUrl } from './urlSync';
import { SitePermissionsPanel } from './SitePermissionsPanel';

interface NativeBrowserViewProps {
  onNavigate?: (url: string) => void;
  isLocked?: boolean;
  cdpConnected?: boolean | null;
}

export const NativeBrowserView: React.FC<NativeBrowserViewProps> = ({ onNavigate, isLocked, cdpConnected }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('https://www.google.com');
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [showBookmarksBar, setShowBookmarksBar] = useState<boolean>(() => BookmarkManager.isBarVisible());
  const activeTabIdRef = useRef<string | null>(null);
  const tabsRef = useRef<Tab[]>([]);
  const { t } = useTranslation();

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

    const unsubscribeTabs = window.electronBrowser.onTabsUpdated((data) => {
      tabsRef.current = data.tabs;
      activeTabIdRef.current = data.activeTabId;
      setTabs(data.tabs);
      setActiveTabId(data.activeTabId);
      const activeUrl = getActiveTabUrl(data.tabs, data.activeTabId);
      if (activeUrl !== null) setUrl(activeUrl);
    });

    const unsubscribeTab = window.electronBrowser.onTabUpdated((data) => {
      tabsRef.current = tabsRef.current.map((tab) =>
        tab.id === data.id ? { ...tab, url: data.url, title: data.title, favicon: data.favicon ?? tab.favicon } : tab
      );
      setTabs((prevTabs) =>
        prevTabs.map((tab) =>
          tab.id === data.id ? { ...tab, url: data.url, title: data.title, favicon: data.favicon ?? tab.favicon } : tab
        )
      );
      if (shouldSyncActiveTabUrl(data.id, activeTabIdRef.current)) {
        setUrl(data.url);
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

    return () => {
      unsubscribeTabs();
      unsubscribeTab();
      unsubscribeLoading?.();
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
  }, [showBookmarksBar]);

  const handleNavigate = async () => {
    if (isLocked || !url || !window.electronBrowser) return;

    // Normalize URL
    let targetUrl = url.trim();
    if (!targetUrl.match(/^[a-zA-Z]+:\/\//)) {
      if (targetUrl.includes('.') && !targetUrl.includes(' ')) {
        targetUrl = `https://${targetUrl}`;
      } else {
        targetUrl = `https://www.google.com/search?q=${encodeURIComponent(targetUrl)}`;
      }
    }

    try {
      await window.electronBrowser.navigate(targetUrl);
      if (onNavigate) {
        onNavigate(targetUrl);
      }
    } catch (error) {
      console.error('Navigation failed:', error);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isLocked && e.key === 'Enter') {
      handleNavigate();
    }
  };

  const handleGoBack = async () => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser) {
      await window.electronBrowser.goBack();
      const result = await window.electronBrowser.getURL();
      setUrl(result.url);
    }
  };

  const handleGoForward = async () => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser) {
      await window.electronBrowser.goForward();
      const result = await window.electronBrowser.getURL();
      setUrl(result.url);
    }
  };

  const handleRefresh = async () => {
    if (isLocked || !window.electronBrowser) return;
    if (window.electronBrowser) {
      await window.electronBrowser.reload();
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

  // Keyboard shortcuts when focus is anywhere in the renderer UI
  useEffect(() => {
    const handleGlobalKeyDown = async (e: KeyboardEvent) => {
      if (!window.electronBrowser) return;
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const primaryModifier = isMac ? e.metaKey : e.ctrlKey;
      const key = e.key.toLowerCase();

      // 1. Cmd+T / Ctrl+T -> New Tab
      if (primaryModifier && !e.shiftKey && !e.altKey && key === 't') {
        e.preventDefault();
        await window.electronBrowser.createTab();
        return;
      }

      // 2. Cmd+Shift+T / Ctrl+Shift+T -> Reopen closed tab
      if (primaryModifier && e.shiftKey && !e.altKey && key === 't') {
        e.preventDefault();
        if (window.electronBrowser.reopenClosedTab) {
          await window.electronBrowser.reopenClosedTab();
        }
        return;
      }

      // 3. Cmd+W / Ctrl+W -> Close active tab
      if (primaryModifier && !e.shiftKey && !e.altKey && key === 'w') {
        e.preventDefault();
        const currentActive = activeTabIdRef.current;
        if (currentActive) {
          await window.electronBrowser.closeTab(currentActive);
        }
        return;
      }

      // 4. Ctrl+Tab / Cmd+Option+Right / Cmd+Shift+] -> Next Tab
      if (
        (!e.shiftKey && e.ctrlKey && (key === 'tab' || e.code === 'Tab')) ||
        (isMac && e.metaKey && e.altKey && (key === 'arrowright' || e.code === 'ArrowRight')) ||
        (isMac && e.metaKey && e.shiftKey && (key === ']' || key === '}')) ||
        (e.ctrlKey && (key === 'pagedown' || e.code === 'PageDown'))
      ) {
        e.preventDefault();
        if (window.electronBrowser.switchNextTab) {
          await window.electronBrowser.switchNextTab();
        }
        return;
      }

      // 5. Ctrl+Shift+Tab / Cmd+Option+Left / Cmd+Shift+[ -> Prev Tab
      if (
        (e.shiftKey && e.ctrlKey && (key === 'tab' || e.code === 'Tab')) ||
        (isMac && e.metaKey && e.altKey && (key === 'arrowleft' || e.code === 'ArrowLeft')) ||
        (isMac && e.metaKey && e.shiftKey && (key === '[' || key === '{')) ||
        (e.ctrlKey && (key === 'pageup' || e.code === 'PageUp'))
      ) {
        e.preventDefault();
        if (window.electronBrowser.switchPreviousTab) {
          await window.electronBrowser.switchPreviousTab();
        }
        return;
      }

      // 6. Cmd+1..9 / Ctrl+1..9 -> Switch to tab by index
      if (primaryModifier && !e.shiftKey && !e.altKey) {
        const digitMatch = key.match(/^[1-9]$/);
        if (digitMatch) {
          e.preventDefault();
          const num = parseInt(digitMatch[0], 10);
          const targetIndex = num === 9 ? 8 : num - 1;
          if (window.electronBrowser.switchTabByIndex) {
            await window.electronBrowser.switchTabByIndex(targetIndex);
          } else {
            const currentTabs = tabsRef.current;
            const actualIndex = targetIndex === 8 || targetIndex >= currentTabs.length
              ? currentTabs.length - 1
              : targetIndex;
            if (currentTabs[actualIndex]) {
              await window.electronBrowser.switchTab(currentTabs[actualIndex].id);
            }
          }
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, []);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isActiveTabLoading = Boolean(activeTab?.isLoading);

  const [isSitePermissionsOpen, setIsSitePermissionsOpen] = useState(false);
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
            onClick={handleGoBack}
            title={t('browser.back')}
            disabled={isLocked}
          >
            <Icon name="back" size={16} />
          </button>
          <button
            className="browser-view__nav-button"
            onClick={handleGoForward}
            title={t('browser.forward')}
            disabled={isLocked}
          >
            <Icon name="forward" size={16} />
          </button>
          <button
            className={`browser-view__nav-button ${isActiveTabLoading ? 'browser-view__nav-button--loading' : ''}`}
            onClick={handleRefresh}
            title={isActiveTabLoading ? 'Carregando...' : t('browser.refresh')}
            disabled={isLocked}
          >
            <Icon name="refresh" size={16} className={isActiveTabLoading ? 'icon--spin' : ''} />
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
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: 1 }}>
          {currentOrigin && (
            <button
              className="browser-view__site-permissions-btn"
              onClick={() => setIsSitePermissionsOpen((prev) => !prev)}
              title="Permissões e informações do site"
              style={{
                position: 'absolute',
                left: 8,
                zIndex: 2,
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: url.startsWith('https://') ? '#16a34a' : '#64748b',
                display: 'flex',
                alignItems: 'center',
                padding: 4,
              }}
            >
              <Icon name={url.startsWith('https://') ? 'lock' : ('globe' as any)} size={14} />
            </button>
          )}
          <TextInput
            className="browser-view__url-bar"
            style={{ paddingLeft: currentOrigin ? 30 : 12 }}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isLocked ? t('browser.urlPlaceholderLocked') : t('browser.urlPlaceholder')}
            disabled={isLocked}
          />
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


      {showBookmarksBar && <BookmarkBar onNavigate={handleNavigate} />}
      <div
        ref={containerRef}
        className="browser-view__native-container"
        style={{
          flex: 1,
          background: '#fff',
          position: 'relative',
        }}
      >
        <div className="browser-view__overlay-message">
          {t('browser.overlayMessage')}
        </div>
      </div>
    </div>
  );
};

export default NativeBrowserView;
