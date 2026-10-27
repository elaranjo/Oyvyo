import React, { useState, useEffect } from 'react';
import Icon from './Icon';

export const ZoomControls: React.FC = () => {
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [isDefault, setIsDefault] = useState<boolean>(true);
  const [showPopup, setShowPopup] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    if (window.electronBrowser?.getZoom) {
      window.electronBrowser.getZoom()
        .then((res) => {
          if (mounted && res?.data) {
            setZoomPercent(res.data.zoomPercent || 100);
            setIsDefault(!!res.data.isDefault);
          }
        })
        .catch(() => {
          // Ignore fetch error
        });
    }

    const unsub = window.electronBrowser?.onZoomChanged?.((state) => {
      if (state) {
        setZoomPercent(state.zoomPercent || 100);
        setIsDefault(!!state.isDefault);
      }
    });

    return () => {
      mounted = false;
      if (unsub) unsub();
    };
  }, []);

  const handleZoomIn = async () => {
    if (window.electronBrowser?.zoomIn) {
      const res = await window.electronBrowser.zoomIn();
      if (res?.data) {
        setZoomPercent(res.data.zoomPercent);
        setIsDefault(!!res.data.isDefault);
      }
    }
  };

  const handleZoomOut = async () => {
    if (window.electronBrowser?.zoomOut) {
      const res = await window.electronBrowser.zoomOut();
      if (res?.data) {
        setZoomPercent(res.data.zoomPercent);
        setIsDefault(!!res.data.isDefault);
      }
    }
  };

  const handleReset = async () => {
    if (window.electronBrowser?.resetZoom) {
      const res = await window.electronBrowser.resetZoom();
      if (res?.data) {
        setZoomPercent(res.data.zoomPercent);
        setIsDefault(!!res.data.isDefault);
      }
    }
  };

  // Only show the badge in omnibar when not 100% or when popup open
  if (isDefault && !showPopup) {
    return null;
  }

  return (
    <div
      className="zoom-controls-wrapper"
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
      }}
    >
      <button
        type="button"
        title="Nível de zoom (clique para ajustar)"
        aria-label={`Zoom atual ${zoomPercent}%. Clique para redefinir`}
        onClick={() => setShowPopup(!showPopup)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          background: 'rgba(99, 102, 241, 0.1)',
          border: '1px solid rgba(99, 102, 241, 0.3)',
          borderRadius: '12px',
          padding: '2px 8px',
          fontSize: '11px',
          fontWeight: 600,
          color: 'var(--color-primary, #6366f1)',
          cursor: 'pointer',
        }}
      >
        <Icon name="search" size={12} />
        <span>{zoomPercent}%</span>
      </button>

      {showPopup && (
        <div
          className="zoom-popup"
          style={{
            position: 'absolute',
            top: '28px',
            right: 0,
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'var(--color-surface, #ffffff)',
            color: 'var(--color-text, #1e293b)',
            padding: '6px 10px',
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            border: '1px solid var(--color-border, #e2e8f0)',
            fontSize: '12px',
          }}
        >
          <button
            type="button"
            title="Diminuir zoom (Ctrl/Cmd + -)"
            onClick={handleZoomOut}
            style={{
              background: 'var(--color-button-bg, #f1f5f9)',
              border: 'none',
              borderRadius: '4px',
              padding: '4px 8px',
              cursor: 'pointer',
              fontWeight: 'bold',
            }}
          >
            -
          </button>

          <button
            type="button"
            title="Redefinir zoom (Ctrl/Cmd + 0)"
            onClick={handleReset}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 600,
              padding: '2px 4px',
            }}
          >
            {zoomPercent}% (Redefinir)
          </button>

          <button
            type="button"
            title="Aumentar zoom (Ctrl/Cmd + +)"
            onClick={handleZoomIn}
            style={{
              background: 'var(--color-button-bg, #f1f5f9)',
              border: 'none',
              borderRadius: '4px',
              padding: '4px 8px',
              cursor: 'pointer',
              fontWeight: 'bold',
            }}
          >
            +
          </button>
        </div>
      )}
    </div>
  );
};
