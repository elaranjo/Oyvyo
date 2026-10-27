import React, { useState, useEffect, useRef } from 'react';
import { BookmarkManager, type BookmarksSnapshot } from './BookmarkManager';
import { Icon } from './Icon';

interface BookmarkBarProps {
  onNavigate?: (url: string) => void;
  onOpenBookmarksManager?: () => void;
}

export const BookmarkBar: React.FC<BookmarkBarProps> = ({ onNavigate, onOpenBookmarksManager }) => {
  const [snapshot, setSnapshot] = useState<BookmarksSnapshot | null>(null);
  const [activeFolderMenuId, setActiveFolderMenuId] = useState<string | null>(null);
  const [isOverflowOpen, setIsOverflowOpen] = useState<boolean>(false);
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    BookmarkManager.initialize().then(() => {
      return BookmarkManager.getSnapshot();
    }).then((snap) => {
      if (active && snap) {
        setSnapshot(snap);
      }
    });

    const handleUpdate = (e: any) => {
      if (e.detail) {
        setSnapshot(e.detail);
      } else {
        BookmarkManager.getSnapshot().then((snap) => {
          if (active && snap) setSnapshot(snap);
        });
      }
    };

    window.addEventListener('bookmarks-updated', handleUpdate);
    return () => {
      active = false;
      window.removeEventListener('bookmarks-updated', handleUpdate);
    };
  }, []);

  // Close open dropdowns on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setActiveFolderMenuId(null);
        setIsOverflowOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!snapshot || snapshot.barPreferences?.visible === false) {
    return null;
  }

  const nodes = snapshot.nodes || {};
  const toolbarFolder = nodes['toolbar'];
  const toolbarChildIds: string[] = toolbarFolder?.children || [];

  const items = toolbarChildIds.map((id) => nodes[id]).filter(Boolean);

  // Split into visible items and overflow items
  const maxVisibleCount = 8;
  const visibleItems = items.slice(0, maxVisibleCount);
  const overflowItems = items.slice(maxVisibleCount);

  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedNodeId(id);
    e.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedNodeId || draggedNodeId === targetId) return;

    const currentOrder = [...toolbarChildIds];
    const sourceIndex = currentOrder.indexOf(draggedNodeId);
    const targetIndex = currentOrder.indexOf(targetId);

    if (sourceIndex !== -1 && targetIndex !== -1) {
      currentOrder.splice(sourceIndex, 1);
      currentOrder.splice(targetIndex, 0, draggedNodeId);
      await BookmarkManager.reorder('toolbar', currentOrder);
    }
    setDraggedNodeId(null);
  };

  const handleItemClick = (node: any) => {
    if (node.type === 'folder') {
      setActiveFolderMenuId(activeFolderMenuId === node.id ? null : node.id);
    } else if (node.url) {
      onNavigate?.(node.url);
    }
  };

  const renderFolderMenu = (folderNode: any) => {
    const childrenIds: string[] = folderNode.children || [];
    const childrenNodes = childrenIds.map((id) => nodes[id]).filter(Boolean);

    return (
      <div className="bookmark-bar-folder-dropdown" role="menu">
        {childrenNodes.length === 0 ? (
          <div className="folder-dropdown-empty">Pasta vazia</div>
        ) : (
          childrenNodes.map((child) => (
            <div
              key={child.id}
              className="folder-dropdown-item"
              role="menuitem"
              tabIndex={0}
              onClick={() => {
                setActiveFolderMenuId(null);
                if (child.type === 'bookmark' && child.url) {
                  onNavigate?.(child.url);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setActiveFolderMenuId(null);
                  if (child.type === 'bookmark' && child.url) {
                    onNavigate?.(child.url);
                  }
                }
              }}
            >
              <span className="item-icon">
                {child.favicon ? (
                  <img src={child.favicon} alt="" width={14} height={14} />
                ) : child.type === 'folder' ? (
                  <Icon name="folder" size={14} />
                ) : (
                  <Icon name="star" size={14} />
                )}
              </span>
              <span className="item-title">{child.title}</span>
            </div>
          ))
        )}
      </div>
    );
  };

  return (
    <div className="bookmark-bar" ref={barRef} role="toolbar" aria-label="Barra de favoritos">
      <div className="bookmark-bar__items">
        {visibleItems.map((item) => {
          const isFolderOpen = activeFolderMenuId === item.id;
          return (
            <div
              key={item.id}
              className={`bookmark-bar__item ${isFolderOpen ? 'bookmark-bar__item--active' : ''}`}
              draggable
              onDragStart={(e) => handleDragStart(e, item.id)}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, item.id)}
              onClick={() => handleItemClick(item)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleItemClick(item);
              }}
              tabIndex={0}
              role={item.type === 'folder' ? 'button' : 'link'}
              aria-haspopup={item.type === 'folder'}
              aria-expanded={isFolderOpen}
              title={item.type === 'folder' ? `Pasta: ${item.title}` : `${item.title}\n${item.url}`}
            >
              <span className="bookmark-bar__item-icon">
                {item.favicon ? (
                  <img src={item.favicon} alt="" width={14} height={14} />
                ) : item.type === 'folder' ? (
                  <Icon name="folder" size={14} />
                ) : (
                  <Icon name="star" size={14} />
                )}
              </span>
              <span className="bookmark-bar__item-title">{item.title}</span>
              {item.type === 'folder' && isFolderOpen && renderFolderMenu(item)}
            </div>
          );
        })}

        {overflowItems.length > 0 && (
          <div className="bookmark-bar__overflow">
            <button
              className="bookmark-bar__overflow-btn"
              onClick={() => setIsOverflowOpen(!isOverflowOpen)}
              title="Mais favoritos"
              aria-label="Mais favoritos"
              aria-expanded={isOverflowOpen}
            >
              <Icon name="chevron-right" size={14} />
            </button>
            {isOverflowOpen && (
              <div className="bookmark-bar-overflow-dropdown" role="menu">
                {overflowItems.map((item) => (
                  <div
                    key={item.id}
                    className="overflow-dropdown-item"
                    role="menuitem"
                    tabIndex={0}
                    onClick={() => {
                      setIsOverflowOpen(false);
                      if (item.type === 'bookmark' && item.url) {
                        onNavigate?.(item.url);
                      }
                    }}
                  >
                    <span className="item-icon">
                      {item.favicon ? (
                        <img src={item.favicon} alt="" width={14} height={14} />
                      ) : item.type === 'folder' ? (
                        <Icon name="folder" size={14} />
                      ) : (
                        <Icon name="star" size={14} />
                      )}
                    </span>
                    <span className="item-title">{item.title}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {onOpenBookmarksManager && (
          <button
            className="bookmark-bar__manager-shortcut"
            onClick={onOpenBookmarksManager}
            title="Abrir Gerenciador de Favoritos"
            aria-label="Abrir Gerenciador de Favoritos"
          >
            <Icon name="folder" size={14} />
          </button>
        )}
      </div>
    </div>
  );
};

export default BookmarkBar;
