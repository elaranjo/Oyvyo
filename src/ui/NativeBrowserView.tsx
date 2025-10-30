import React, { useEffect, useRef, useState } from 'react';
import TabBar, { Tab } from './TabBar';
import BookmarkBar from './BookmarkBar';
import Icon from './Icon';

interface NativeBrowserViewProps {
  onNavigate?: (url: string) => void;
}

// Extend Window interface to include our electron API
declare global {
  interface Window {
    electronBrowser?: {
      navigate: (url: string) => Promise<{ success: boolean }>;
      goBack: () => Promise<{ success: boolean }>;
      goForward: () => Promise<{ success: boolean }>;
      reload: () => Promise<{ success: boolean }>;
      getURL: () => Promise<{ url: string }>;
      setBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<{ success: boolean }>;
      updateLayout: (panelWidth: number) => Promise<{ success: boolean }>;
      openDevTools: () => Promise<{ success: boolean }>;
      closeDevTools: () => Promise<{ success: boolean }>;
      toggleDevTools: () => Promise<{ success: boolean; isOpen?: boolean }>;
      show: () => Promise<{ success: boolean }>;
      hide: () => Promise<{ success: boolean }>;
      createTab: (url?: string) => Promise<{ success: boolean; tabId: string }>;
      closeTab: (tabId: string) => Promise<{ success: boolean }>;
      switchTab: (tabId: string) => Promise<{ success: boolean }>;
      getTabList: () => Promise<{ tabs: Tab[]; activeTabId: string | null }>;
      getTabMessages: (tabId: string) => Promise<{ messages: any[] }>;
      addTabMessage: (tabId: string, message: any) => Promise<{ success: boolean }>;
      clearTabMessages: (tabId: string) => Promise<{ success: boolean }>;
      detectBrowsers: () => Promise<{ success: boolean; browsers?: any[] }>;
      importBrowserData: (profile: any) => Promise<{ success: boolean; data?: any; error?: string }>;
      onTabsUpdated: (callback: (data: { tabs: Tab[]; activeTabId: string | null }) => void) => () => void;
      onTabUpdated: (callback: (data: { id: string; url: string; title: string }) => void) => () => void;
      onTabMessagesUpdated: (callback: (data: { tabId: string; messages: any[] }) => void) => () => void;
    };
  }
}

export const NativeBrowserView: React.FC<NativeBrowserViewProps> = ({ onNavigate }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('https://www.google.com');
  const [isLoading, setIsLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);

  useEffect(() => {
    // Show browser view when component mounts
    // eslint-disable-next-line no-console
    console.log('[NativeBrowserView] Component mounted, electronBrowser available:', !!window.electronBrowser);
    if (window.electronBrowser) {
      window.electronBrowser.show().then(() => {
        // eslint-disable-next-line no-console
        console.log('[NativeBrowserView] BrowserView shown');
      });
    }

    // Handle F12 key for DevTools
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F12' && window.electronBrowser) {
        e.preventDefault();
        window.electronBrowser.toggleDevTools();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      // Hide browser view when component unmounts
      if (window.electronBrowser) {
        window.electronBrowser.hide();
      }
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleNavigate = async () => {
    if (!url || !window.electronBrowser) return;

    setIsLoading(true);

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
      // eslint-disable-next-line no-console
      console.error('Navigation failed:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleNavigate();
    }
  };

  const handleGoBack = async () => {
    if (window.electronBrowser) {
      await window.electronBrowser.goBack();
      const result = await window.electronBrowser.getURL();
      setUrl(result.url);
    }
  };

  const handleGoForward = async () => {
    if (window.electronBrowser) {
      await window.electronBrowser.goForward();
      const result = await window.electronBrowser.getURL();
      setUrl(result.url);
    }
  };

  const handleRefresh = async () => {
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
    if (window.electronBrowser) {
      await window.electronBrowser.createTab();
    }
  };

  const handleTabClick = async (tabId: string) => {
    if (window.electronBrowser) {
      await window.electronBrowser.switchTab(tabId);
    }
  };

  const handleTabClose = async (tabId: string) => {
    if (window.electronBrowser) {
      await window.electronBrowser.closeTab(tabId);
    }
  };

  // Listen for tab updates
  useEffect(() => {
    if (!window.electronBrowser) return;

    // Get initial tab list
    window.electronBrowser.getTabList().then(({ tabs: initialTabs, activeTabId: initialActiveTabId }) => {
      setTabs(initialTabs);
      setActiveTabId(initialActiveTabId);
      
      // Update URL from active tab
      if (initialActiveTabId) {
        const activeTab = initialTabs.find(t => t.id === initialActiveTabId);
        if (activeTab) {
          setUrl(activeTab.url);
        }
      }
    });

    // Listen for tab list updates
    const handleTabsUpdated = ({ tabs: updatedTabs, activeTabId: updatedActiveTabId }: any) => {
      setTabs(updatedTabs);
      setActiveTabId(updatedActiveTabId);
      
      // Update URL from active tab
      if (updatedActiveTabId) {
        const activeTab = updatedTabs.find((t: any) => t.id === updatedActiveTabId);
        if (activeTab) {
          setUrl(activeTab.url);
        }
      }
    };

    // Listen for individual tab updates
    const handleTabUpdated = ({ id, url: tabUrl }: any) => {
      setTabs(prevTabs => 
        prevTabs.map(t => t.id === id ? { ...t, url: tabUrl } : t)
      );
      
      // Update URL bar if this is the active tab
      if (id === activeTabId) {
        setUrl(tabUrl);
      }
    };

    const cleanupTabsUpdated = window.electronBrowser.onTabsUpdated(handleTabsUpdated);
    const cleanupTabUpdated = window.electronBrowser.onTabUpdated(handleTabUpdated);

    return () => {
      cleanupTabsUpdated();
      cleanupTabUpdated();
    };
  }, [activeTabId]);

  return (
    <div className="browser-view">
      <TabBar
        tabs={tabs}
        activeTabId={activeTabId}
        onTabClick={handleTabClick}
        onTabClose={handleTabClose}
        onNewTab={handleNewTab}
      />
      <BookmarkBar onNavigate={handleNavigate} />
      <div className="browser-view__toolbar">
        <div className="browser-view__navigation">
          <button
            className="browser-view__nav-button"
            onClick={handleGoBack}
            disabled={!canGoBack}
            title="Go back"
          >
            <Icon name="back" category="navigation" size={20} />
          </button>
          <button
            className="browser-view__nav-button"
            onClick={handleGoForward}
            disabled={!canGoForward}
            title="Go forward"
          >
            <Icon name="forward" category="navigation" size={20} />
          </button>
          <button
            className="browser-view__nav-button"
            onClick={handleRefresh}
            title="Refresh"
          >
            <Icon name="refresh" category="navigation" size={20} />
          </button>
          <button
            className="browser-view__nav-button browser-view__devtools-button"
            onClick={handleToggleDevTools}
            title="Toggle DevTools (F12)"
          >
            <Icon name="puzzle" category="ui" size={20} />
          </button>
          {onNavigate && (
            <>
              <button
                className="browser-view__nav-button browser-view__ai-button"
                onClick={() => {
                  const event = new CustomEvent('openAIPanel', { detail: 'chat' });
                  window.dispatchEvent(event);
                }}
                title="AI Assistant (Ctrl+K)"
              >
                <Icon name="water_drop" category="aqua" size={20} />
              </button>
              <button
                className="browser-view__nav-button browser-view__settings-button"
                onClick={() => {
                  const event = new CustomEvent('openAIPanel', { detail: 'settings' });
                  window.dispatchEvent(event);
                }}
                title="Settings"
              >
                <Icon name="settings" category="ui" size={20} />
              </button>
            </>
          )}
        </div>
        <input
          type="text"
          className="browser-view__url-bar"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Enter URL or search..."
        />
      </div>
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
          Browser content is rendered here by Electron's native BrowserView
        </div>
      </div>
    </div>
  );
};

export default NativeBrowserView;
