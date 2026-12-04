import React, { useState, useEffect, useCallback } from 'react';
import Icon from './Icon';
import { logUiError } from './safe_error_log';

export interface HistoryItem {
  id: string;
  url: string;
  title: string;
  firstVisitTime: number;
  lastVisitTime: number;
  visitCount: number;
  transition: string;
  origin?: string;
  favicon?: string;
}

export interface HistoryPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (url: string) => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  isOpen,
  onClose,
  onNavigate,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [isLoading, setIsLoading] = useState(false);
  const [filterRange, setFilterRange] = useState<'all' | 'today' | 'yesterday' | 'week'>('all');

  // Deletion modal state
  const [showClearModal, setShowClearModal] = useState(false);
  const [clearRange, setClearRange] = useState<'hour' | 'day' | 'week' | 'all'>('day');
  const [clearRelatedData, setClearRelatedData] = useState(true);
  const [isClearing, setIsClearing] = useState(false);

  const calculateRangeTimestamps = (range: 'all' | 'today' | 'yesterday' | 'week') => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    if (range === 'today') {
      return { startTime: startOfToday.getTime(), endTime: now };
    }
    if (range === 'yesterday') {
      const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
      return { startTime: startOfYesterday.getTime(), endTime: startOfToday.getTime() };
    }
    if (range === 'week') {
      const startOfWeek = new Date(now - 7 * 24 * 60 * 60 * 1000);
      return { startTime: startOfWeek.getTime(), endTime: now };
    }
    return { startTime: undefined, endTime: undefined };
  };

  const loadHistory = useCallback(
    async (cursor?: string, append = false) => {
      if (!window.electronBrowser?.queryHistory) return;
      setIsLoading(true);

      try {
        const { startTime, endTime } = calculateRangeTimestamps(filterRange);
        const res = await window.electronBrowser.queryHistory({
          search: searchTerm.trim() || undefined,
          startTime,
          endTime,
          limit: 40,
          cursor,
        });

        if (res?.success && res.result) {
          if (append) {
            setHistoryItems((prev) => [...prev, ...res.result!.items]);
          } else {
            setHistoryItems(res.result.items);
          }
          setNextCursor(res.result.nextCursor);
          setTotalCount(res.result.totalCount);
        }
      } catch (err) {
        logUiError('[HistoryPanel] Error querying history', err);
      } finally {
        setIsLoading(false);
      }
    },
    [searchTerm, filterRange]
  );

  useEffect(() => {
    if (isOpen) {
      loadHistory();
    }
  }, [isOpen, loadHistory]);

  const handleDeleteItem = async (urlOrId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.electronBrowser?.deleteHistoryItem) return;

    try {
      const res = await window.electronBrowser.deleteHistoryItem(urlOrId);
      if (res?.success) {
        setHistoryItems((prev) => prev.filter((item) => item.id !== urlOrId && item.url !== urlOrId));
        setTotalCount((prev) => Math.max(0, prev - 1));
      }
    } catch (err) {
        logUiError('[HistoryPanel] Failed to delete history item', err);
    }
  };

  const handleClearHistory = async () => {
    if (isClearing) return;
    setIsClearing(true);

    try {
      if (clearRange === 'all') {
        if (window.electronBrowser?.clearAllHistory) {
          await window.electronBrowser.clearAllHistory(clearRelatedData);
        }
      } else {
        const now = Date.now();
        let startTime = now - 60 * 60 * 1000;
        if (clearRange === 'day') startTime = now - 24 * 60 * 60 * 1000;
        if (clearRange === 'week') startTime = now - 7 * 24 * 60 * 60 * 1000;

        if (window.electronBrowser?.deleteHistoryRange) {
          await window.electronBrowser.deleteHistoryRange(startTime, now);
        }
      }
      setShowClearModal(false);
      loadHistory();
    } catch (err) {
        logUiError('[HistoryPanel] Failed to clear history', err);
    } finally {
      setIsClearing(false);
    }
  };

  const handleItemClick = (url: string) => {
    if (onNavigate) {
      onNavigate(url);
      onClose();
    } else if (window.electronBrowser?.createTab) {
      window.electronBrowser.createTab(url);
      onClose();
    }
  };

  if (!isOpen) return null;

  // Group items by date label
  const groupItemsByDate = () => {
    const groups: { [label: string]: HistoryItem[] } = {};
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
    const lastWeek = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);

    for (const item of historyItems) {
      const itemDate = new Date(item.lastVisitTime);
      let label = 'Older';
      if (itemDate >= today) {
        label = 'Today';
      } else if (itemDate >= yesterday) {
        label = 'Yesterday';
      } else if (itemDate >= lastWeek) {
        label = 'Last 7 Days';
      }

      if (!groups[label]) groups[label] = [];
      groups[label].push(item);
    }

    return groups;
  };

  const grouped = groupItemsByDate();

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.45)',
        backdropFilter: 'blur(4px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '820px',
          height: '85vh',
          backgroundColor: 'var(--surface-solid)',
          borderRadius: '16px',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.2)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1px solid rgba(0, 0, 0, 0.08)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="refresh" size={20} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: 'var(--fg)' }}>
                Browsing History
              </h2>
              <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                {totalCount} total {totalCount === 1 ? 'entry' : 'entries'}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              onClick={() => setShowClearModal(true)}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid #fca5a5',
                backgroundColor: '#fff1f2',
                color: '#e11d48',
                fontSize: '13px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
            >
              <Icon name="close" size={14} />
              Clear Browsing Data
            </button>
            <button
              onClick={onClose}
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--muted)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div
          style={{
            padding: '12px 24px',
            backgroundColor: 'var(--surface-subtle)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div
            style={{
              flex: 1,
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <input
              type="text"
              placeholder="Search history by title or URL..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle)',
                fontSize: '13px',
                outline: 'none',
              }}
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                style={{
                  position: 'absolute',
                  right: '10px',
                  background: 'none',
                  border: 'none',
                  color: 'var(--muted)',
                  cursor: 'pointer',
                }}
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: '6px' }}>
            {(['all', 'today', 'yesterday', 'week'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setFilterRange(r)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: filterRange === r ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                  backgroundColor: filterRange === r ? 'var(--accent-soft)' : 'var(--surface-solid)',
                  color: filterRange === r ? 'var(--accent)' : 'var(--muted)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                }}
              >
                {r === 'all' ? 'All Time' : r === 'week' ? 'Last 7 Days' : r}
              </button>
            ))}
          </div>
        </div>

        {/* History Items List */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>
          {isLoading && historyItems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--muted)' }}>
              <p style={{ margin: 0, fontSize: '14px' }}>Loading history...</p>
            </div>
          ) : historyItems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--muted)' }}>
              <Icon name="refresh" size={36} style={{ color: 'var(--border-subtle)', marginBottom: '12px' }} />
              <p style={{ margin: '0 0 4px', fontSize: '15px', fontWeight: 500, color: 'var(--fg-2)' }}>
                No history entries found
              </p>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--muted)' }}>
                {searchTerm ? 'Try adjusting your search terms' : 'Visited pages will appear here'}
              </p>
            </div>
          ) : (
            <div>
              {Object.entries(grouped).map(([groupLabel, items]) => (
                <div key={groupLabel} style={{ marginBottom: '20px' }}>
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: 'var(--fg-2)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      marginBottom: '8px',
                      paddingLeft: '4px',
                    }}
                  >
                    {groupLabel}
                  </div>

                  <div
                    style={{
                      backgroundColor: 'var(--surface-solid)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: '10px',
                      overflow: 'hidden',
                    }}
                  >
                    {items.map((item, index) => {
                      const timeStr = new Date(item.lastVisitTime).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      return (
                        <div
                          key={item.id}
                          onClick={() => handleItemClick(item.url)}
                          style={{
                            padding: '10px 14px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            borderBottom: index < items.length - 1 ? '1px solid var(--border-subtle)' : 'none',
                            cursor: 'pointer',
                            transition: 'background-color 0.1s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = 'var(--surface-subtle)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = 'transparent';
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '12px',
                              overflow: 'hidden',
                              flex: 1,
                              marginRight: '12px',
                            }}
                          >
                            <div
                              style={{
                                width: '20px',
                                height: '20px',
                                borderRadius: '4px',
                                backgroundColor: 'var(--surface-subtle)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                overflow: 'hidden',
                              }}
                            >
                              {item.favicon ? (
                                <img
                                  src={item.favicon}
                                  alt=""
                                  style={{ width: '16px', height: '16px', objectFit: 'contain' }}
                                />
                              ) : (
                                <span style={{ fontSize: '10px', color: 'var(--muted)' }}>🌐</span>
                              )}
                            </div>

                            <div style={{ overflow: 'hidden', flex: 1 }}>
                              <div
                                style={{
                                  fontSize: '13px',
                                  fontWeight: 500,
                                  color: 'var(--fg)',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {item.title || item.url}
                              </div>
                              <div
                                style={{
                                  fontSize: '11px',
                                  color: 'var(--muted)',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {item.url}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                            {item.visitCount > 1 && (
                              <span
                                style={{
                                  fontSize: '11px',
                                  padding: '2px 6px',
                                  borderRadius: '10px',
                                  backgroundColor: 'var(--surface-subtle)',
                                  color: 'var(--muted)',
                                }}
                              >
                                {item.visitCount} visits
                              </span>
                            )}
                            <span style={{ fontSize: '11px', color: 'var(--muted)', minWidth: '40px', textAlign: 'right' }}>
                              {timeStr}
                            </span>
                            <button
                              onClick={(e) => handleDeleteItem(item.id, e)}
                              title="Delete visit"
                              style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '4px',
                                border: 'none',
                                backgroundColor: 'transparent',
                                color: 'var(--muted)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.color = '#e11d48';
                                e.currentTarget.style.backgroundColor = '#fff1f2';
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.color = 'var(--muted)';
                                e.currentTarget.style.backgroundColor = 'transparent';
                              }}
                            >
                              <Icon name="close" size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {nextCursor && (
                <div style={{ textAlign: 'center', padding: '12px 0' }}>
                  <button
                    onClick={() => loadHistory(nextCursor, true)}
                    disabled={isLoading}
                    style={{
                      padding: '8px 20px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--surface-solid)',
                      color: 'var(--fg-2)',
                      fontSize: '13px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {isLoading ? 'Loading...' : 'Load More'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Clear Browsing Data Modal */}
        {showClearModal && (
          <div
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
              zIndex: 10000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onClick={() => setShowClearModal(false)}
          >
            <div
              style={{
                width: '420px',
                backgroundColor: 'var(--surface-solid)',
                borderRadius: '12px',
                padding: '24px',
                boxShadow: '0 20px 30px rgba(0,0,0,0.25)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 style={{ margin: '0 0 12px', fontSize: '16px', fontWeight: 600, color: 'var(--fg)' }}>
                Clear Browsing Data
              </h3>
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--muted)' }}>
                Select the time range and categories to clear from your active profile.
              </p>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--fg-2)', marginBottom: '6px' }}>
                  Time Range:
                </label>
                <select
                  value={clearRange}
                  onChange={(e) => setClearRange(e.target.value as any)}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '13px',
                  }}
                >
                  <option value="hour">Last hour</option>
                  <option value="day">Last 24 hours</option>
                  <option value="week">Last 7 days</option>
                  <option value="all">All time</option>
                </select>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#334155', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={clearRelatedData}
                    onChange={(e) => setClearRelatedData(e.target.checked)}
                  />
                  Also clear recently closed tabs
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  onClick={() => setShowClearModal(false)}
                  disabled={isClearing}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--surface-solid)',
                    color: 'var(--fg-2)',
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  onClick={handleClearHistory}
                  disabled={isClearing}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: '#e11d48',
                    color: 'var(--accent-on)',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  {isClearing ? 'Clearing...' : 'Clear Data'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default HistoryPanel;
