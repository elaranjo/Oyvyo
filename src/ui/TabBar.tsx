import React from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { useTranslation } from './i18n';
import type { NavigationSnapshot } from '../navigation/types';
import { clampContextMenuPosition, splitPinnedTabs } from './tab_layout';

export interface Tab {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  isLoading?: boolean;
  rendererState?: 'unresponsive' | 'crashed';
  snapshot?: NavigationSnapshot;
  isPinned?: boolean;
  groupId?: string;
  groupName?: string;
  muted?: boolean;
  audible?: boolean;
  windowId?: string;
  profileId?: string;
  lastAccessed?: number;
  agentActive?: boolean;
}

interface TabBarProps {
  tabs: Tab[];
  activeTabId: string | null;
  onTabClick: (tabId: string) => void;
  onTabClose: (tabId: string) => void;
  onNewTab: () => void;
  onOpenPrivateWindow?: () => void;
  onReorderTabs?: (orderedTabIds: string[]) => void;
  onDuplicateTab?: (tabId: string) => void;
  onPinTab?: (tabId: string, pinned: boolean) => void;
  onMuteTab?: (tabId: string, muted: boolean) => void;
  onCloseOthers?: (tabId: string) => void;
  onCloseRight?: (tabId: string) => void;
  onCloseSelected?: (tabIds: string[]) => void;
  onSaveTabs?: (tabIds: string[]) => void;
  onCreateGroup?: (tab: Tab) => void;
  onMoveTabToGroup?: (tabId: string, groupId: string | null) => void;
  onOpenWindow?: (tabId: string) => void;
}

export const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onTabClick,
  onTabClose,
  onNewTab,
  onOpenPrivateWindow,
  onReorderTabs,
  onDuplicateTab,
  onPinTab,
  onMuteTab,
  onCloseOthers,
  onCloseRight,
  onCloseSelected,
  onSaveTabs,
  onCreateGroup,
  onMoveTabToGroup,
  onOpenWindow,
}) => {
  const { t } = useTranslation();
  const [draggedTabId, setDraggedTabId] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState('');
  const [selectedTabIds, setSelectedTabIds] = React.useState<string[]>([]);
  const [contextMenu, setContextMenu] = React.useState<{ tabId: string; x: number; y: number } | null>(null);
  const [collapsedGroups, setCollapsedGroups] = React.useState<Set<string>>(new Set());
  const tabElementRefs = React.useRef(new Map<string, HTMLDivElement>());

  React.useEffect(() => {
    if (activeTabId) tabElementRefs.current.get(activeTabId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeTabId]);

  React.useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  // Electron's BrowserView is a native surface and always paints above the
  // renderer DOM. Hide that surface while the menu is open so the portaled
  // menu can extend past the sidebar without being occluded by page content.
  React.useEffect(() => {
    const setOverlayState = window.electronBrowser?.setOverlayState;
    if (!setOverlayState) return;

    void setOverlayState('tab-context-menu', Boolean(contextMenu));
    return () => {
      void setOverlayState('tab-context-menu', false);
    };
  }, [contextMenu]);

  React.useEffect(() => {
    if (!contextMenu) return;
    document.querySelector<HTMLButtonElement>('.tab-context-menu [role="menuitem"]')?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
        tabElementRefs.current.get(contextMenu.tabId)?.focus();
      }
    };
    document.addEventListener('keydown', closeOnEscape, true);
    return () => document.removeEventListener('keydown', closeOnEscape, true);
  }, [contextMenu]);

  React.useEffect(() => {
    setSelectedTabIds((current) => current.filter((id) => tabs.some((tab) => tab.id === id)));
  }, [tabs]);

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

  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleTabs = normalizedSearch
    ? tabs.filter((tab) => `${tab.title} ${tab.url}`.toLocaleLowerCase().includes(normalizedSearch))
    : tabs;
  const { pinned: pinnedTabs, regular: regularTabs } = splitPinnedTabs(visibleTabs);
  const groups = new Map<string, Tab[]>();
  regularTabs.forEach((tab) => {
    if (tab.groupId) groups.set(tab.groupId, [...(groups.get(tab.groupId) ?? []), tab]);
  });
  const knownGroupIds = [...groups.keys()];

  const toggleSelection = (tabId: string, event: React.MouseEvent) => {
    const ordered = tabs.filter((tab) => !tab.isPinned).map((tab) => tab.id);
    if (event.shiftKey && selectedTabIds.length > 0) {
      const anchor = selectedTabIds[selectedTabIds.length - 1];
      const start = ordered.indexOf(anchor);
      const end = ordered.indexOf(tabId);
      if (start >= 0 && end >= 0) {
        const [from, to] = start < end ? [start, end] : [end, start];
        setSelectedTabIds(ordered.slice(from, to + 1));
        return;
      }
    }
    if (event.metaKey || event.ctrlKey) {
      setSelectedTabIds((current) => current.includes(tabId) ? current.filter((id) => id !== tabId) : [...current, tabId]);
      return;
    }
    setSelectedTabIds([tabId]);
  };

  const contextTarget = contextMenu ? tabs.find((tab) => tab.id === contextMenu.tabId) : undefined;
  const contextSelection = contextMenu && selectedTabIds.includes(contextMenu.tabId) ? selectedTabIds : (contextMenu ? [contextMenu.tabId] : []);

  return (
    <div className="sidebar-scroll" onKeyDown={(event) => {
      if (event.key === 'Escape') {
        setSelectedTabIds([]);
        setContextMenu(null);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        (event.currentTarget.querySelector('input[aria-label="Buscar abas"]') as HTMLInputElement | null)?.focus();
      }
    }}>
      {pinnedTabs.length > 0 && (
        <div className="pinned-apps" role="tablist" aria-label="Abas fixadas">
          {pinnedTabs.map(tab => renderTabItem(tab))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
        <input
          aria-label="Buscar abas"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar abas"
          style={{ flex: 1, minWidth: 0, background: 'var(--surface-2)', border: '1px solid var(--border-soft)', borderRadius: 6, padding: '5px 8px', color: 'var(--text)', fontSize: 12 }}
        />
        {selectedTabIds.length > 1 && (
          <button type="button" className="btn btn-secondary btn-icon" title="Fechar abas selecionadas" onClick={() => onCloseSelected?.(selectedTabIds)}>
            <Icon name="close" size={11} />
          </button>
        )}
      </div>
      <div className="sidebar-section-title">
        <span>Abas Abertas</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNewTab();
          }}
          style={{
            border: 'none',
            background: 'var(--accent-soft)',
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
        {onOpenPrivateWindow && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenPrivateWindow();
            }}
            aria-label="Abrir janela privada"
            title="Abrir janela privada"
            style={{
              border: 'none',
              background: 'rgba(120, 120, 140, 0.14)',
              color: 'var(--muted)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 20,
              height: 20,
              borderRadius: 6,
            }}
          >
            <Icon name="shield" size={12} />
          </button>
        )}
      </div>

      <div className="tabs-list">
        {regularTabs.filter((tab) => !tab.groupId).map((tab) => renderTabItem(tab))}
        {[...groups.entries()].map(([groupId, groupTabs]) => (
          <React.Fragment key={groupId}>
            <button
              type="button"
              draggable
              aria-expanded={!collapsedGroups.has(groupId)}
              aria-label={`Grupo ${groupTabs[0]?.groupName ?? groupId}`}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(event) => {
                event.preventDefault();
                const sourceTabId = draggedTabId || event.dataTransfer.getData('text/plain');
                if (sourceTabId && sourceTabId !== groupId) onMoveTabToGroup?.(sourceTabId, groupId);
                setDraggedTabId(null);
              }}
              onClick={() => setCollapsedGroups((current) => {
                const next = new Set(current);
                if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
                return next;
              })}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' && collapsedGroups.has(groupId)) {
                  event.preventDefault();
                  setCollapsedGroups((current) => { const next = new Set(current); next.delete(groupId); return next; });
                }
                if (event.key === 'ArrowLeft' && !collapsedGroups.has(groupId)) {
                  event.preventDefault();
                  setCollapsedGroups((current) => new Set(current).add(groupId));
                }
              }}
              style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 6, border: 0, background: 'transparent', color: 'var(--muted)', padding: '5px 8px', fontSize: 11, textAlign: 'left', cursor: 'pointer' }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 99, background: 'var(--accent)' }} />
              <span style={{ flex: 1 }}>{groupTabs[0]?.groupName ?? groupId}</span>
              <span>{groupTabs.length}</span>
            </button>
            {!collapsedGroups.has(groupId) && groupTabs.map((tab) => renderTabItem(tab))}
          </React.Fragment>
        ))}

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
            e.currentTarget.style.background = 'var(--accent-soft)';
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
      {returnContextMenu()}
    </div>
  );

  function renderTabItem(tab: Tab) {
    const faviconUrl = getFaviconUrl(tab);
    const isActive = activeTabId === tab.id;

    return (
      <div
        key={tab.id}
        className={`${tab.isPinned ? 'app-icon-tile' : 'tab-item'} ${isActive ? 'active' : ''}`}
        aria-label={getTabTitle(tab)}
        title={tab.isPinned ? getTabTitle(tab) : undefined}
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
          toggleSelection(tab.id, e);
          onTabClick(tab.id);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!selectedTabIds.includes(tab.id)) setSelectedTabIds([tab.id]);
          setContextMenu({ tabId: tab.id, x: event.clientX, y: event.clientY });
        }}
        onKeyDown={(event) => {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            setSelectedTabIds([tab.id]);
            setContextMenu({ tabId: tab.id, x: rect.left, y: rect.bottom });
          }
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onTabClick(tab.id);
          }
          if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            onTabClose(tab.id);
          }
        }}
        role="tab"
        tabIndex={0}
        aria-selected={isActive}
        ref={(element) => {
          if (element) tabElementRefs.current.set(tab.id, element);
          else tabElementRefs.current.delete(tab.id);
        }}
        draggable
        onDragStart={(e) => handleDragStart(e, tab.id)}
        onDragOver={handleDragOver}
        onDrop={(e) => handleDrop(e, tab.id)}
      >
        {tab.isPinned ? (
          <span className="pinned-tab-icon" aria-hidden="true">
            {getTabTitle(tab).charAt(0).toUpperCase()}
            {tab.favicon && <img key={tab.favicon} src={tab.favicon} alt="" onError={event => { event.currentTarget.hidden = true; }} />}
          </span>
        ) : <div className="tab-icon">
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
        </div>}
        {!tab.isPinned && <>
          <span className="tab-title">{getTabTitle(tab)}</span>
          {tab.audible && <span className="tab-state-icon" title="Esta aba está reproduzindo áudio" aria-label="Áudio">🔊</span>}
          {tab.muted && <span className="tab-state-icon" title="Esta aba está silenciada" aria-label="Silenciada">🔇</span>}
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
        </>}
      </div>
    );
  }

  function returnContextMenu() {
    if (!contextMenu || !contextTarget) return null;
    const position = clampContextMenuPosition(
      contextMenu.x,
      contextMenu.y,
      {
        width: typeof window === 'undefined' ? 1024 : window.innerWidth,
        height: typeof window === 'undefined' ? 768 : window.innerHeight,
      },
      { width: 224, height: 420, margin: 8 },
    );
    return createPortal(
      <div
        role="menu"
        aria-label="Menu da aba"
        onClick={(event) => event.stopPropagation()}
        className="tab-context-menu"
        style={{ left: position.left, top: position.top }}
      >
        <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onDuplicateTab?.(contextTarget.id); setContextMenu(null); }}>Duplicar aba</button>
        <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onPinTab?.(contextTarget.id, !contextTarget.isPinned); setContextMenu(null); }}>{contextTarget.isPinned ? 'Desfixar' : 'Fixar'} aba</button>
        <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onMuteTab?.(contextTarget.id, !contextTarget.muted); setContextMenu(null); }}>{contextTarget.muted ? 'Ativar áudio' : 'Silenciar'} aba</button>
        {!contextTarget.isPinned && onCreateGroup && <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onCreateGroup(contextTarget); setContextMenu(null); }}>Criar grupo com esta aba</button>}
        {!contextTarget.isPinned && onMoveTabToGroup && knownGroupIds.filter(id => id !== contextTarget.groupId).map(id =>
          <button key={id} type="button" role="menuitem" className="context-menu-item" onClick={() => { onMoveTabToGroup(contextTarget.id, id); setContextMenu(null); }}>Mover para {groups.get(id)?.[0].groupName ?? id}</button>)}
        {contextTarget.groupId && onMoveTabToGroup && <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onMoveTabToGroup(contextTarget.id, null); setContextMenu(null); }}>Remover do grupo</button>}
        <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onCloseSelected?.(contextSelection); setContextMenu(null); }}>Fechar selecionadas</button>
        <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onCloseOthers?.(contextTarget.id); setContextMenu(null); }}>Fechar outras</button>
        <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onCloseRight?.(contextTarget.id); setContextMenu(null); }}>Fechar à direita</button>
        <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onSaveTabs?.(contextSelection); setContextMenu(null); }}>Salvar abas em favoritos</button>
        {onOpenWindow && <button type="button" role="menuitem" className="context-menu-item" onClick={() => { onOpenWindow(contextTarget.id); setContextMenu(null); }}>Abrir em nova janela</button>}
      </div>,
      document.body,
    );
  }
};

export default TabBar;
