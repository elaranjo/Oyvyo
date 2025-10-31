import React, { useEffect, useRef, useState } from 'react';
import TextInput from './TextInput';

interface CDPBrowserViewProps {
  onNavigate?: (url: string) => void;
}

export const CDPBrowserView: React.FC<CDPBrowserViewProps> = ({ onNavigate }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState('https://www.google.com');
  const [currentUrl, setCurrentUrl] = useState('https://www.google.com');
  const [isLoading, setIsLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');

  useEffect(() => {
    // Connect to WebSocket bridge to communicate with CDP
    const ws = new WebSocket('ws://localhost:9424');
    let cdpConnected = false;

    ws.onopen = () => {
      // Check CDP status
      ws.send(JSON.stringify({
        type: 'action',
        command: {
          type: 'checkCDP'
        }
      }));
    };

    ws.onclose = () => {
      setConnectionStatus('disconnected');
    };

    ws.onerror = () => {
      setConnectionStatus('disconnected');
    };

    ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        
        if (payload.type === 'cdpStatus') {
          // CDP connection status response
          if (payload.connected) {
            cdpConnected = true;
            setConnectionStatus('connected');
            // Request initial navigation
            ws.send(JSON.stringify({
              type: 'action',
              command: {
                type: 'navigate',
                data: { url: currentUrl }
              }
            }));
          } else {
            setConnectionStatus('disconnected');
          }
        } else if (payload.type === 'navigation') {
          setCurrentUrl(payload.url);
          setUrl(payload.url);
          setIsLoading(false);
          setCanGoBack(payload.canGoBack || false);
          setCanGoForward(payload.canGoForward || false);
        } else if (payload.type === 'screenshot') {
          // Render screenshot to canvas
          if (canvasRef.current && payload.data) {
            const ctx = canvasRef.current.getContext('2d');
            if (ctx) {
              const img = new Image();
              img.onload = () => {
                canvasRef.current!.width = img.width;
                canvasRef.current!.height = img.height;
                ctx.drawImage(img, 0, 0);
              };
              img.src = `data:image/png;base64,${payload.data}`;
            }
          }
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('[CDPBrowserView] Failed to parse message:', error);
      }
    };

    return () => {
      ws.close();
    };
  }, [currentUrl]);

  const handleNavigate = () => {
    if (!url) return;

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

    setCurrentUrl(targetUrl);
    
    if (onNavigate) {
      onNavigate(targetUrl);
    }

    // Send navigation command via WebSocket
    const ws = new WebSocket('ws://localhost:9424');
    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'action',
        command: {
          type: 'navigate',
          data: { url: targetUrl }
        }
      }));
      ws.close();
    };
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleNavigate();
    }
  };

  const handleGoBack = () => {
    const ws = new WebSocket('ws://localhost:9424');
    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'action',
        command: { type: 'goBack' }
      }));
      ws.close();
    };
  };

  const handleGoForward = () => {
    const ws = new WebSocket('ws://localhost:9424');
    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'action',
        command: { type: 'goForward' }
      }));
      ws.close();
    };
  };

  const handleRefresh = () => {
    const ws = new WebSocket('ws://localhost:9424');
    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'action',
        command: { type: 'reload' }
      }));
      ws.close();
    };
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
          <div className={`browser-view__status browser-view__status--${connectionStatus}`}>
            {connectionStatus === 'connected' ? '🟢' : '🔴'} CDP
          </div>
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
      <div className="browser-view__content">
        {connectionStatus === 'connected' ? (
          <canvas
            ref={canvasRef}
            className="browser-view__canvas"
          />
        ) : (
          <div className="browser-view__message">
            <h3>Chrome CDP Not Connected</h3>
            <p>To use the browser, launch Chrome with remote debugging:</p>
            <pre>
              /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
              --remote-debugging-port=9222 \
              --user-data-dir=/tmp/chrome-debug
            </pre>
            <p>Then refresh this window.</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default CDPBrowserView;
