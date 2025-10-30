import React, { useEffect, useRef, useState } from 'react';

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
      openDevTools: () => Promise<{ success: boolean }>;
      closeDevTools: () => Promise<{ success: boolean }>;
      toggleDevTools: () => Promise<{ success: boolean; isOpen?: boolean }>;
      show: () => Promise<{ success: boolean }>;
      hide: () => Promise<{ success: boolean }>;
    };
  }
}

export const NativeBrowserView: React.FC<NativeBrowserViewProps> = ({ onNavigate }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState('https://www.google.com');
  const [currentUrl, setCurrentUrl] = useState('https://www.google.com');
  const [isLoading, setIsLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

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

    // Update browser view bounds when container size changes
    const updateBounds = () => {
      if (containerRef.current && window.electronBrowser) {
        const rect = containerRef.current.getBoundingClientRect();
        window.electronBrowser.setBounds({
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
        // eslint-disable-next-line no-console
        console.log('[NativeBrowserView] Bounds updated:', {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };

    // Handle F12 key for DevTools
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F12' && window.electronBrowser) {
        e.preventDefault();
        window.electronBrowser.toggleDevTools();
      }
    };

    // Initial bounds update
    setTimeout(updateBounds, 100);
    
    // Use ResizeObserver to detect container size changes
    const resizeObserver = new ResizeObserver(() => {
      updateBounds();
    });

    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }
    
    window.addEventListener('resize', updateBounds);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      // Hide browser view when component unmounts
      if (window.electronBrowser) {
        window.electronBrowser.hide();
      }
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateBounds);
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
      setCurrentUrl(targetUrl);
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
      setCurrentUrl(result.url);
      setUrl(result.url);
    }
  };

  const handleGoForward = async () => {
    if (window.electronBrowser) {
      await window.electronBrowser.goForward();
      const result = await window.electronBrowser.getURL();
      setCurrentUrl(result.url);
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

  return (
    <div className="browser-view">
      <div className="browser-view__toolbar">
        <div className="browser-view__navigation">
          <button
            className="browser-view__nav-button"
            onClick={handleGoBack}
            disabled={!canGoBack}
            title="Go back"
          >
            ←
          </button>
          <button
            className="browser-view__nav-button"
            onClick={handleGoForward}
            disabled={!canGoForward}
            title="Go forward"
          >
            →
          </button>
          <button
            className="browser-view__nav-button"
            onClick={handleRefresh}
            title="Refresh"
          >
            {isLoading ? '⏸' : '↻'}
          </button>
          <button
            className="browser-view__nav-button browser-view__devtools-button"
            onClick={handleToggleDevTools}
            title="Toggle DevTools (F12)"
          >
            🔧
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
                🤖
              </button>
              <button
                className="browser-view__nav-button browser-view__settings-button"
                onClick={() => {
                  const event = new CustomEvent('openAIPanel', { detail: 'settings' });
                  window.dispatchEvent(event);
                }}
                title="Settings"
              >
                ⚙️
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
