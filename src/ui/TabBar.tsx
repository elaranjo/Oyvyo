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
  const [dragOverTabId, setDragOverTabId] = React.useState<string | null>(null);
  const [dropPosition, setDropPosition] = React.useState<'left' | 'right' | null>(null);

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

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, tabId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    if (!draggedTabId || draggedTabId === tabId) {
      setDragOverTabId(null);
      setDropPosition(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const midX = rect.left + rect.width / 2;
    const isLeft = e.clientX < midX;

    setDragOverTabId(tabId);
    setDropPosition(isLeft ? 'left' : 'right');
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>, tabId: string) => {
    if (dragOverTabId === tabId) {
      setDragOverTabId(null);
      setDropPosition(null);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, targetTabId: string) => {
    e.preventDefault();
    const sourceTabId = draggedTabId || e.dataTransfer.getData('text/plain');
    if (!sourceTabId || sourceTabId === targetTabId || !onReorderTabs) {
      setDraggedTabId(null);
      setDragOverTabId(null);
      setDropPosition(null);
      return;
    }

    const sourceIndex = tabs.findIndex((t) => t.id === sourceTabId);
    const targetIndex = tabs.findIndex((t) => t.id === targetTabId);
    if (sourceIndex === -1 || targetIndex === -1) {
      setDraggedTabId(null);
      setDragOverTabId(null);
      setDropPosition(null);
      return;
    }

    const newTabs = [...tabs];
    const [movedTab] = newTabs.splice(sourceIndex, 1);
    
    // Determine insertion index based on drop position
    let insertIndex = newTabs.findIndex((t) => t.id === targetTabId);
    if (dropPosition === 'right') {
      insertIndex += 1;
    }
    newTabs.splice(insertIndex, 0, movedTab);

    setDraggedTabId(null);
    setDragOverTabId(null);
    setDropPosition(null);

    onReorderTabs(newTabs.map((t) => t.id));
  };

  const handleDragEnd = () => {
    setDraggedTabId(null);
    setDragOverTabId(null);
    setDropPosition(null);
  };

  return (
    <div className="tab-bar">
      <div className="tab-bar__drag-area" />
      <div className="tab-bar__tabs">
        {tabs.map((tab) => {
          const faviconUrl = getFaviconUrl(tab);
          const isDragging = draggedTabId === tab.id;
          const isOver = dragOverTabId === tab.id;
          const dropClass = isOver && dropPosition ? `tab-bar__tab--drop-${dropPosition}` : '';

          return (
            <div
              key={tab.id}
              className={`tab-bar__tab ${activeTabId === tab.id ? 'tab-bar__tab--active' : ''} ${isDragging ? 'tab-bar__tab--dragging' : ''} ${dropClass}`}
              onClick={() => onTabClick(tab.id)}
              draggable={true}
              onDragStart={(e) => handleDragStart(e, tab.id)}
              onDragOver={(e) => handleDragOver(e, tab.id)}
              onDragLeave={(e) => handleDragLeave(e, tab.id)}
              onDrop={(e) => handleDrop(e, tab.id)}
              onDragEnd={handleDragEnd}
            >
              {tab.isLoading ? (
                <span className="tab-bar__tab-spinner" />
              ) : (
                faviconUrl && (
                  <img
                    src={faviconUrl}
                    className="tab-bar__tab-favicon"
                    alt=""
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.display = 'none';
                    }}
                  />
                )
              )}
              <span className="tab-bar__tab-title">{getTabTitle(tab)}</span>
              <button
                className="tab-bar__tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  onTabClose(tab.id);
                }}
                title={t('tabs.closeTitle')}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="tab-bar__drag-spacer" />
      <button className="tab-bar__new-tab" onClick={onNewTab} title={t('tabs.newTitle')}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  );
};

export default TabBar;
