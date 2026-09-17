import React from 'react';
import Icon from './Icon';
import { useTranslation } from './i18n';

export interface Tab {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  isLoading?: boolean;
}

interface TabBarProps {
  tabs: Tab[];
  activeTabId: string | null;
  onTabClick: (tabId: string) => void;
  onTabClose: (tabId: string) => void;
  onNewTab: () => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onTabClick,
  onTabClose,
  onNewTab,
}) => {
  const { t } = useTranslation();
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

  return (
    <div className="tab-bar">
      <div className="tab-bar__drag-area" />
      <div className="tab-bar__tabs">
        {tabs.map((tab) => {
          const faviconUrl = getFaviconUrl(tab);
          return (
            <div
              key={tab.id}
              className={`tab-bar__tab ${activeTabId === tab.id ? 'tab-bar__tab--active' : ''}`}
              onClick={() => onTabClick(tab.id)}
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
