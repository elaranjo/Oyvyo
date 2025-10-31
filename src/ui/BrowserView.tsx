import React, { useEffect, useRef, useState } from 'react';
import TextInput from './TextInput';

interface BrowserViewProps {
  onNavigate?: (url: string) => void;
}

// Webview element interface
interface WebViewElement extends HTMLElement {
  src: string;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  getURL: () => string;
}

export const BrowserView: React.FC<BrowserViewProps> = ({ onNavigate }) => {
  const webviewRef = useRef<WebViewElement>(null);
  const [url, setUrl] = useState('https://duckduckgo.com');
  const [currentUrl, setCurrentUrl] = useState('https://duckduckgo.com');
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) return;

    const handleLoadStart = () => {
      setIsLoading(true);
    };

    const handleLoadStop = () => {
      setIsLoading(false);
      setCurrentUrl(webview.getURL());
      setUrl(webview.getURL());
      setCanGoBack(webview.canGoBack());
      setCanGoForward(webview.canGoForward());
    };

    const handleDidNavigate = () => {
      setCurrentUrl(webview.getURL());
      setUrl(webview.getURL());
      setCanGoBack(webview.canGoBack());
      setCanGoForward(webview.canGoForward());
    };

    webview.addEventListener('did-start-loading', handleLoadStart);
    webview.addEventListener('did-stop-loading', handleLoadStop);
    webview.addEventListener('did-navigate', handleDidNavigate);
    webview.addEventListener('did-navigate-in-page', handleDidNavigate);

    return () => {
      webview.removeEventListener('did-start-loading', handleLoadStart);
      webview.removeEventListener('did-stop-loading', handleLoadStop);
      webview.removeEventListener('did-navigate', handleDidNavigate);
      webview.removeEventListener('did-navigate-in-page', handleDidNavigate);
    };
  }, []);

  const handleNavigate = () => {
    if (webviewRef.current && url) {
      try {
        // Validate and normalize URL
        let targetUrl = url.trim();
        
        // If it doesn't start with a protocol, add https://
        if (!targetUrl.match(/^[a-zA-Z]+:\/\//)) {
          // Check if it looks like a domain or a search query
          if (targetUrl.includes('.') && !targetUrl.includes(' ')) {
            targetUrl = `https://${targetUrl}`;
          } else {
            // Treat as search query
            targetUrl = `https://www.google.com/search?q=${encodeURIComponent(targetUrl)}`;
          }
        }
        
        const urlObj = new URL(targetUrl);
        webviewRef.current.src = urlObj.href;
        setCurrentUrl(urlObj.href);
        
        if (onNavigate) {
          onNavigate(urlObj.href);
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Invalid URL:', error);
        // Fallback to Google search
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(url)}`;
        webviewRef.current.src = searchUrl;
        setCurrentUrl(searchUrl);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleNavigate();
    }
  };

  const handleGoBack = () => {
    if (webviewRef.current && webviewRef.current.canGoBack()) {
      webviewRef.current.goBack();
    }
  };

  const handleGoForward = () => {
    if (webviewRef.current && webviewRef.current.canGoForward()) {
      webviewRef.current.goForward();
    }
  };

  const handleRefresh = () => {
    if (webviewRef.current) {
      webviewRef.current.reload();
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
        </div>
        <TextInput
          className="browser-view__url-bar"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Enter URL or search..."
        />
        <button className="browser-view__go-button" onClick={handleNavigate}>
          {isLoading ? '⏳' : 'Go'}
        </button>
      </div>
      {/* eslint-disable-next-line @typescript-eslint/ban-ts-comment */}
      {/* @ts-ignore */}
      <webview
        ref={webviewRef as any}
        className="browser-view__webview"
        src={currentUrl}
      />
    </div>
  );
};

export default BrowserView;
