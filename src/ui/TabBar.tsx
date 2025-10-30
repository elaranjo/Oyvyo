import React from 'react';
import Icon from './Icon';

export interface Tab {
  id: string;
  url: string;
  title: string;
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
  const getTabTitle = (tab: Tab): string => {
    if (tab.title && tab.title !== 'New Tab') {
      return tab.title;
    }
    try {
      const url = new URL(tab.url);
      return url.hostname || tab.url;
    } catch {
      return tab.url || 'New Tab';
    }
  };

  return (
    <div className="tab-bar">
      <div className="tab-bar__drag-area" />
      <div className="tab-bar__tabs">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`tab-bar__tab ${activeTabId === tab.id ? 'tab-bar__tab--active' : ''}`}
            onClick={() => onTabClick(tab.id)}
          >
            <span className="tab-bar__tab-title">{getTabTitle(tab)}</span>
            <button
              className="tab-bar__tab-close"
              onClick={(e) => {
                e.stopPropagation();
                onTabClose(tab.id);
              }}
              title="Close tab"
            >
              <Icon name="close_tab" category="tabs" size={14} />
            </button>
          </div>
        ))}
      </div>
      <div className="tab-bar__drag-spacer" />
      <button className="tab-bar__new-tab" onClick={onNewTab} title="New tab (Ctrl+T)">
        <Icon name="new_tab" category="tabs" size={18} />
      </button>
    </div>
  );
};

export default TabBar;
