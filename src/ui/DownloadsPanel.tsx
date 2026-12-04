import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Icon from './Icon';
import { useTranslation } from './i18n';
import type { DownloadItemRecord, DownloadCommand } from '../downloads/types';
import { logUiError } from './safe_error_log';

export interface DownloadsPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 0 || isNaN(bytes)) return '0 B';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function formatSpeed(bytesPerSec?: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return '';
  return `${formatBytes(bytesPerSec)}/s`;
}

export const DownloadsPanel: React.FC<DownloadsPanelProps> = ({ isOpen, onClose }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [items, setItems] = useState<DownloadItemRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [filterState, setFilterState] = useState<'all' | 'active' | 'completed'>('all');
  const { t } = useTranslation();

  const loadDownloads = useCallback(async () => {
    if (!window.electronBrowser?.queryDownloads) return;
    setIsLoading(true);
    try {
      const res = await window.electronBrowser.queryDownloads({
        search: searchTerm || undefined,
        limit: 100,
      });
      if (res?.success && res.result?.items) {
        setItems(res.result.items);
      }
    } catch (err) {
      logUiError('[DownloadsPanel] Error loading downloads', err);
    } finally {
      setIsLoading(false);
    }
  }, [searchTerm]);

  useEffect(() => {
    if (isOpen) {
      void loadDownloads();
    }
  }, [isOpen, loadDownloads]);

  // Subscribe to real-time download events
  useEffect(() => {
    if (!window.electronBrowser?.onDownloadUpdated) return;

    const cleanup = window.electronBrowser.onDownloadUpdated(({ item }) => {
      setItems((prev) => {
        const index = prev.findIndex((it) => it.id === item.id);
        if (index >= 0) {
          const next = [...prev];
          next[index] = item;
          return next;
        } else {
          return [item, ...prev];
        }
      });
    });

    return () => {
      cleanup();
    };
  }, []);

  const handleCommand = async (id: string, command: DownloadCommand) => {
    if (!window.electronBrowser?.executeDownloadCommand) return;
    try {
      const res = await window.electronBrowser.executeDownloadCommand(id, command);
      if (res.success) {
        if (command === 'remove-history') {
          setItems((prev) => prev.filter((it) => it.id !== id));
        } else if (command === 'clear-history') {
          setItems([]);
        } else {
          void loadDownloads();
        }
      } else if (res.error) {
        alert(`Erro: ${res.error}`);
      }
    } catch (err) {
      logUiError('[DownloadsPanel] Download command failed', err);
    }
  };

  const handleClearAll = () => {
    if (window.confirm(t('downloads.clearAll') + '?')) {
      void handleCommand('all', 'clear-history');
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (filterState === 'active') {
        return item.state === 'progressing' || item.state === 'paused' || item.state === 'queued';
      }
      if (filterState === 'completed') {
        return item.state === 'completed';
      }
      return true;
    });
  }, [items, filterState]);

  if (!isOpen) return null;

  return (
    <div
      className="downloads-panel-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.4)',
        backdropFilter: 'blur(4px)',
        zIndex: 9998,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-label={t('downloads.title')}
    >
      <div
        className="downloads-panel"
        style={{
          width: '90%',
          maxWidth: 680,
          maxHeight: '85vh',
          background: 'var(--modal-bg)',
          borderRadius: 16,
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.2), 0 2px 8px rgba(0, 0, 0, 0.08)',
          border: '1px solid rgba(0, 0, 0, 0.12)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--surface-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Icon name="download" size={20} style={{ color: 'var(--accent)' }} />
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--fg)' }}>
              {t('downloads.title')}
            </h2>
            <span
              style={{
                fontSize: 12,
                color: 'var(--muted)',
                background: 'var(--border-subtle)',
                padding: '2px 8px',
                borderRadius: 12,
                fontWeight: 500,
              }}
            >
              {items.length}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {items.length > 0 && (
              <button
                onClick={handleClearAll}
                style={{
                  background: 'transparent',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  padding: '6px 12px',
                  fontSize: 12,
                  fontWeight: 500,
                  color: 'var(--fg-2)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                {t('downloads.clearAll')}
              </button>
            )}
            <button
              onClick={onClose}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--muted)',
                padding: 6,
                display: 'flex',
                alignItems: 'center',
                borderRadius: 6,
              }}
              aria-label="Fechar"
            >
              <Icon name="x" size={18} />
            </button>
          </div>
        </div>

        {/* Filter & Search */}
        <div
          style={{
            padding: '12px 20px',
            display: 'flex',
            gap: 12,
            alignItems: 'center',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--surface-solid)',
          }}
        >
          <div style={{ position: 'relative', flex: 1 }}>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('downloads.searchPlaceholder')}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '8px 12px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                fontSize: 13,
                outline: 'none',
              }}
            />
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['all', 'active', 'completed'] as const).map((filter) => (
              <button
                key={filter}
                onClick={() => setFilterState(filter)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                  background: filterState === filter ? 'var(--accent)' : 'var(--surface-subtle)',
                  color: filterState === filter ? 'var(--accent-on)' : 'var(--fg-2)',
                  transition: 'all 0.15s ease',
                }}
              >
                {filter === 'all' ? 'Todos' : filter === 'active' ? 'Ativos' : 'Concluídos'}
              </button>
            ))}
          </div>
        </div>

        {/* Content list */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
          {isLoading && items.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--muted)', fontSize: 14 }}>
              Carregando downloads...
            </div>
          ) : filteredItems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--muted)' }}>
              <Icon name="download" size={36} style={{ marginBottom: 10, opacity: 0.5 }} />
              <div style={{ fontSize: 14, fontWeight: 500 }}>{t('downloads.empty')}</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filteredItems.map((item) => {
                const percent =
                  item.totalBytes > 0
                    ? Math.min(100, Math.round((item.receivedBytes / item.totalBytes) * 100))
                    : 0;
                const isProgressing = item.state === 'progressing';
                const isPaused = item.state === 'paused';
                const isCompleted = item.state === 'completed';
                const isBlocked = item.state === 'blocked';
                const isFailed = item.state === 'failed' || item.state === 'cancelled' || item.state === 'interrupted';

                return (
                  <div
                    key={item.id}
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      border: isBlocked ? '1px solid #fed7aa' : '1px solid var(--border-subtle)',
                      background: isBlocked ? 'var(--warn-soft)' : 'var(--surface-solid)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, overflow: 'hidden' }}>
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 8,
                            background: isCompleted
                              ? '#dcfce7'
                              : isBlocked
                              ? '#ffedd5'
                              : isFailed
                              ? '#fee2e2'
                              : '#e0f2fe',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: isCompleted
                              ? '#16a34a'
                              : isBlocked
                              ? '#ea580c'
                              : isFailed
                              ? '#dc2626'
                              : 'var(--accent)',
                            flexShrink: 0,
                          }}
                        >
                          <Icon
                            name={
                              isCompleted
                                ? 'file'
                                : isBlocked
                                ? 'alert-triangle'
                                : isPaused
                                ? 'pause'
                                : 'download'
                            }
                            size={18}
                          />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1 }}>
                          <span
                            style={{
                              fontSize: 14,
                              fontWeight: 600,
                              color: 'var(--fg)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                            title={item.filename}
                          >
                            {item.filename}
                          </span>
                          <span
                            style={{
                              fontSize: 11,
                              color: 'var(--muted)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                            title={item.origin || item.url}
                          >
                            {item.origin || item.url}
                          </span>
                        </div>
                      </div>

                      {/* State badge */}
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: 6,
                          background: isCompleted
                            ? '#dcfce7'
                            : isPaused
                            ? '#fef3c7'
                            : isBlocked
                            ? '#ffedd5'
                            : isFailed
                            ? '#fee2e2'
                            : '#e0f2fe',
                          color: isCompleted
                            ? '#15803d'
                            : isPaused
                            ? '#b45309'
                            : isBlocked
                            ? '#c2410c'
                            : isFailed
                            ? '#b91c1c'
                            : '#0369a1',
                        }}
                      >
                        {t(`downloads.state.${item.state}` as any)}
                      </span>
                    </div>

                    {/* Progress bar */}
                    {(isProgressing || isPaused) && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div
                          style={{
                            height: 6,
                            borderRadius: 3,
                            background: 'var(--border-subtle)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: item.totalBytes > 0 ? `${percent}%` : '50%',
                              background: isPaused ? '#f59e0b' : 'var(--accent)',
                              transition: 'width 0.2s ease',
                            }}
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
                          <span>
                            {formatBytes(item.receivedBytes)}
                            {item.totalBytes > 0 ? ` / ${formatBytes(item.totalBytes)} (${percent}%)` : ''}
                          </span>
                          {isProgressing && item.estimatedSpeedBytesPerSec ? (
                            <span>{formatSpeed(item.estimatedSpeedBytesPerSec)}</span>
                          ) : null}
                        </div>
                      </div>
                    )}

                    {/* Danger warning banner */}
                    {isBlocked && (
                      <div
                        style={{
                          fontSize: 12,
                          color: '#9a3412',
                          background: '#ffedd5',
                          padding: '6px 10px',
                          borderRadius: 6,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <Icon name="alert-triangle" size={14} />
                        <span>{t('downloads.dangerWarning')}</span>
                      </div>
                    )}

                    {/* Actions */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 4 }}>
                      {isProgressing && (
                        <>
                          <button
                            onClick={() => handleCommand(item.id, 'pause')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid var(--border-subtle)',
                              background: 'var(--surface-solid)',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.pause')}
                          </button>
                          <button
                            onClick={() => handleCommand(item.id, 'cancel')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid #fca5a5',
                              background: '#fff1f2',
                              color: '#e11d48',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.cancel')}
                          </button>
                        </>
                      )}

                      {isPaused && (
                        <>
                          <button
                            onClick={() => handleCommand(item.id, 'resume')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid #38bdf8',
                              background: '#f0f9ff',
                              color: 'var(--accent)',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.resume')}
                          </button>
                          <button
                            onClick={() => handleCommand(item.id, 'cancel')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid #fca5a5',
                              background: '#fff1f2',
                              color: '#e11d48',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.cancel')}
                          </button>
                        </>
                      )}

                      {isBlocked && (
                        <>
                          <button
                            onClick={() => handleCommand(item.id, 'accept-danger')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid #ea580c',
                              background: '#ea580c',
                              color: 'var(--accent-on)',
                              fontSize: 12,
                              fontWeight: 500,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.acceptDanger')}
                          </button>
                          <button
                            onClick={() => handleCommand(item.id, 'cancel')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid var(--border-subtle)',
                              background: 'var(--surface-solid)',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.cancel')}
                          </button>
                        </>
                      )}

                      {isCompleted && (
                        <>
                          <button
                            onClick={() => handleCommand(item.id, 'open')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid #16a34a',
                              background: '#f0fdf4',
                              color: '#15803d',
                              fontSize: 12,
                              cursor: 'pointer',
                              fontWeight: 500,
                            }}
                          >
                            {t('downloads.open')}
                          </button>
                          <button
                            onClick={() => handleCommand(item.id, 'show')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid var(--border-subtle)',
                              background: 'var(--surface-solid)',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.showInFolder')}
                          </button>
                          <button
                            onClick={() => handleCommand(item.id, 'remove-history')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--muted)',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.removeFromHistory')}
                          </button>
                        </>
                      )}

                      {isFailed && (
                        <>
                          <button
                            onClick={() => handleCommand(item.id, 'retry')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: '1px solid #0284c7',
                              background: '#f0f9ff',
                              color: 'var(--accent)',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.retry')}
                          </button>
                          <button
                            onClick={() => handleCommand(item.id, 'remove-history')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--muted)',
                              fontSize: 12,
                              cursor: 'pointer',
                            }}
                          >
                            {t('downloads.removeFromHistory')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
