import React from 'react';
import Icon from './Icon';
import { useTranslation } from './i18n';
import type { NavigationSnapshot } from '../navigation/types';

export interface Tab {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  isLoading?: boolean;
  snapshot?: NavigationSnapshot;
  isPinned?: boolean;
  agentActive?: boolean;
}

interface TabBarProps {
  tabs: Tab[];
  activeTabId: string | null;
  onTabClick: (tabId: string) => void;
  onTabClose: (tabId: string) => void;
  onNewTab: () => void;
  onReorderTabs?: (orderedTabIds: string[]) => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onTabClick,
  onTabClose,
  onNewTab,
  onReorderTabs,
}) => {
  const { t } = useTranslation();
  const [draggedTabId, setDraggedTabId] = React.useState<string | null>(null);

  const getTabTitle = (tab: Tab): string => {
    if (tab.title && tab.title !== t('tabs.new')) {
      return tab.title;
    }
    try {
      const url = new URL(tab.url);
      return url.hostname || tab.url;
    } catch {
      return tab.url || t('tabs.new');
    }
  };

  const getFaviconUrl = (tab: Tab): string | null => {
    if (tab.favicon) return tab.favicon;
    if (tab.url && (tab.url.startsWith('http://') || tab.url.startsWith('https://'))) {
      try {
        return `${new URL(tab.url).origin}/favicon.ico`;
      } catch {
        return null;
      }
    }
    return null;
  };

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, tabId: string) => {
    setDraggedTabId(tabId);
    e.dataTransfer.setData('text/plain', tabId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, targetTabId: string) => {
    e.preventDefault();
    const sourceTabId = draggedTabId || e.dataTransfer.getData('text/plain');
    if (!sourceTabId || sourceTabId === targetTabId || !onReorderTabs) {
      setDraggedTabId(null);
      return;
    }

    const sourceIndex = tabs.findIndex((t) => t.id === sourceTabId);
    const targetIndex = tabs.findIndex((t) => t.id === targetTabId);
    if (sourceIndex === -1 || targetIndex === -1) {
      setDraggedTabId(null);
      return;
    }

    const newTabs = [...tabs];
    const [movedTab] = newTabs.splice(sourceIndex, 1);
    newTabs.splice(targetIndex, 0, movedTab);

    setDraggedTabId(null);
    onReorderTabs(newTabs.map((t) => t.id));
  };

  const pinnedTabs = tabs.filter((t) => t.isPinned);
  const regularTabs = tabs.filter((t) => !t.isPinned);

  return (
    <div className="sidebar-scroll">
      {/* Pinned Tabs Section (if any and not shown in grid) */}
      {pinnedTabs.length > 0 && (
        <>
          <div className="sidebar-section-title">
            <span>Fixadas</span>
            <span style={{ fontSize: 10, color: 'var(--muted)' }}>{pinnedTabs.length}</span>
          </div>
          <div className="tabs-list">
            {pinnedTabs.map((tab) => renderTabItem(tab))}
          </div>
        </>
      )}

      {/* Regular Tabs Section (Hoje / Abertas) */}
      <div className="sidebar-section-title" style={{ marginTop: pinnedTabs.length > 0 ? 8 : 0 }}>
        <span>Abas Abertas</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNewTab();
          }}
          style={{
            border: 'none',
            background: 'rgba(79, 140, 255, 0.12)',
            color: 'var(--accent)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 20,
            height: 20,
            borderRadius: 6,
            transition: 'background 0.15s ease',
          }}
          title={t('tabs.newTitle')}
        >
          <Icon name="plus" size={12} />
        </button>
      </div>

      <div className="tabs-list">
        {regularTabs.map((tab) => renderTabItem(tab))}

        {/* Quick New Tab Button at the end of the list */}
        <button
          type="button"
          className="tab-item-new-btn"
          onClick={(e) => {
            e.stopPropagation();
            onNewTab();
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 10px',
            borderRadius: 8,
            border: '1px dashed var(--border-soft)',
            background: 'transparent',
            color: 'var(--muted)',
            fontSize: 12,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            marginTop: 4,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = 'var(--accent)';
            e.currentTarget.style.color = 'var(--accent)';
            e.currentTarget.style.background = 'rgba(79, 140, 255, 0.08)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = 'var(--border-soft)';
            e.currentTarget.style.color = 'var(--muted)';
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <Icon name="plus" size={12} />
          <span>Nova Aba</span>
        </button>
      </div>
    </div>
  );

  function renderTabItem(tab: Tab) {
    const faviconUrl = getFaviconUrl(tab);
    const isActive = activeTabId === tab.id;

    return (
      <div
        key={tab.id}
        className={`tab-item ${isActive ? 'active' : ''}`}
        onPointerDown={(e) => {
          if (e.button === 0) {
            onTabClick(tab.id);
          }
        }}
        onMouseDown={(e) => {
          // Middle click closes tab
          if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            onTabClose(tab.id);
          }
        }}
        onClick={(e) => {
          e.preventDefault();
          onTabClick(tab.id);
        }}
        draggable
        onDragStart={(e) => handleDragStart(e, tab.id)}
        onDragOver={handleDragOver}
        onDrop={(e) => handleDrop(e, tab.id)}
      >
        <div className="tab-icon">
          {tab.isLoading ? (
            <span
              style={{
                width: 12,
                height: 12,
                border: '2px solid var(--accent)',
                borderTopColor: 'transparent',
                borderRadius: '50%',
                display: 'inline-block',
                animation: 'spin 1s linear infinite',
              }}
            />
          ) : faviconUrl ? (
            <img
              src={faviconUrl}
              alt=""
              onError={(e) => {
                (e.currentTarget as HTMLElement).style.display = 'none';
              }}
            />
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
            </svg>
          )}
        </div>
        <span className="tab-title">{getTabTitle(tab)}</span>
        {tab.agentActive && (
          <span className="agent-status-indicator" title="Agente Oyvyo ativo nesta aba" />
        )}
        <button
          type="button"
          className="tab-close-btn"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onTabClose(tab.id);
          }}
          title={t('tabs.closeTitle')}
        >
          <Icon name="close" size={10} />
        </button>
      </div>
    );
  }
};

export default TabBar;
