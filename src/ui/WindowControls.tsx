import React, { useEffect, useState } from 'react';
import { logUiError } from './safe_error_log';

export interface WindowControlsProps {
  style?: React.CSSProperties;
  className?: string;
}

export const WindowControls: React.FC<WindowControlsProps> = ({ style, className = '' }) => {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    const api = window.electronBrowser;
    if (!api) return;

    if (api.isWindowMaximized) {
      api.isWindowMaximized().then((res) => {
        if (res?.isMaximized !== undefined) {
          setIsMaximized(res.isMaximized);
        }
      }).catch(() => {});
    }

    const unsub = api.onWindowMaximizedChanged?.((maximized) => {
      setIsMaximized(maximized);
    });

    return () => {
      unsub?.();
    };
  }, []);

  const handleMinimize = () => {
    window.electronBrowser?.minimizeWindow?.().catch(error => logUiError('[WindowControls] Minimize failed', error));
  };

  const handleMaximize = () => {
    window.electronBrowser?.maximizeWindow?.().then((res) => {
      if (res?.isMaximized !== undefined) {
        setIsMaximized(res.isMaximized);
      }
    }).catch(error => logUiError('[WindowControls] Window state update failed', error));
  };

  const handleClose = () => {
    window.electronBrowser?.closeWindow?.().catch(error => logUiError('[WindowControls] Close failed', error));
  };

  return (
    <div className={`window-controls-container ${className}`} style={style}>
      <button
        type="button"
        className="window-control-btn window-control-btn--minimize"
        onClick={handleMinimize}
        title="Minimizar"
        aria-label="Minimizar"
      >
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M0 5h10" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>

      <button
        type="button"
        className="window-control-btn window-control-btn--maximize"
        onClick={handleMaximize}
        title={isMaximized ? 'Restaurar' : 'Maximizar'}
        aria-label={isMaximized ? 'Restaurar' : 'Maximizar'}
      >
        {isMaximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M2.5 0.5h7v7h-7z" fill="none" stroke="currentColor" strokeWidth="1" />
            <path d="M0.5 2.5h7v7h-7z" fill="var(--surface, #ffffff)" stroke="currentColor" strokeWidth="1" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10">
            <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1" />
          </svg>
        )}
      </button>

      <button
        type="button"
        className="window-control-btn window-control-btn--close"
        onClick={handleClose}
        title="Fechar"
        aria-label="Fechar"
      >
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M1 1l8 8m0-8L1 9" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
    </div>
  );
};

export default WindowControls;
