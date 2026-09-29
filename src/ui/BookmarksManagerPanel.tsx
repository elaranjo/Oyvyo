import React, { useState, useEffect, useCallback } from 'react';
import { BookmarkManager, type BookmarksSnapshot } from './BookmarkManager';
import { Icon } from './Icon';

interface BookmarksManagerPanelProps {
  onClose?: () => void;
  onNavigate?: (url: string) => void;
}

export const BookmarksManagerPanel: React.FC<BookmarksManagerPanelProps> = ({
  onClose,
  onNavigate,
}) => {
  const [snapshot, setSnapshot] = useState<BookmarksSnapshot | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string>('toolbar');
  const [editingBookmark, setEditingBookmark] = useState<{ id: string; title: string; url: string; parentId: string } | null>(null);
  const [isAddingFolder, setIsAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [isAddingBookmark, setIsAddingBookmark] = useState(false);
  const [newBmTitle, setNewBmTitle] = useState('');
  const [newBmUrl, setNewBmUrl] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const snap = await BookmarkManager.refresh();
    if (snap) {
      setSnapshot(snap);
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('bookmarks-manager', true);
    }

    BookmarkManager.refresh().then((snap) => {
      if (active && snap) {
        setSnapshot(snap);
      }
    });
    const handleUpdate = () => {
      void BookmarkManager.refresh().then((snap) => {
        if (active && snap) {
          setSnapshot(snap);
        }
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingBookmark) {
          setEditingBookmark(null);
        } else if (isAddingBookmark) {
          setIsAddingBookmark(false);
        } else if (isAddingFolder) {
          setIsAddingFolder(false);
        } else {
          onClose?.();
        }
      }
    };

    window.addEventListener('bookmarks-updated', handleUpdate);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      active = false;
      window.removeEventListener('bookmarks-updated', handleUpdate);
      window.removeEventListener('keydown', handleKeyDown);
      if (window.electronBrowser?.setOverlayState) {
        window.electronBrowser.setOverlayState('bookmarks-manager', false);
      }
    };
  }, [editingBookmark, isAddingBookmark, isAddingFolder, onClose]);

  const nodes = snapshot?.nodes || {};

  const folders = Object.values(nodes).filter((n) => n.type === 'folder');

  const filteredBookmarks = Object.values(nodes).filter((n) => {
    if (n.type !== 'bookmark') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return n.title.toLowerCase().includes(q) || (n.url && n.url.toLowerCase().includes(q));
    }
    return n.parentId === selectedFolderId;
  });

  const getFolderDisplayTitle = (folder: any) => {
    if (!folder) return '';
    if (folder.id === 'toolbar' || folder.title === 'Bookmarks Bar' || folder.title === 'Barra de Favoritos') return 'Barra de Favoritos';
    if (folder.id === 'other' || folder.title === 'Other Bookmarks' || folder.title === 'Outros Favoritos') return 'Outros Favoritos';
    if (folder.id === 'root' || folder.title === 'Root') return 'Todos os Favoritos';
    return folder.title;
  };

  const handleCreateBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBmTitle.trim() || !newBmUrl.trim()) return;

    await BookmarkManager.add({
      title: newBmTitle.trim(),
      url: newBmUrl.trim(),
      parentId: selectedFolderId,
    });

    setNewBmTitle('');
    setNewBmUrl('');
    setIsAddingBookmark(false);
    await loadData();
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;

    await BookmarkManager.addFolder({
      title: newFolderName.trim(),
      parentId: selectedFolderId,
    });

    setNewFolderName('');
    setIsAddingFolder(false);
    await loadData();
  };

  const handleRemove = async (id: string, isFolder: boolean) => {
    const node = nodes[id];
    if (isFolder) {
      const hasChildren = node?.children && node.children.length > 0;
      if (hasChildren) {
        if (!window.confirm(`A pasta "${getFolderDisplayTitle(node)}" contém itens. Deseja excluir a pasta e todos os seus itens?`)) {
          return;
        }
      }
    }

    await BookmarkManager.remove(id);
    await loadData();
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBookmark) return;

    await BookmarkManager.update(editingBookmark.id, {
      title: editingBookmark.title,
      url: editingBookmark.url,
    });

    if (editingBookmark.parentId !== nodes[editingBookmark.id]?.parentId) {
      await BookmarkManager.move(editingBookmark.id, editingBookmark.parentId);
    }

    setEditingBookmark(null);
    await loadData();
  };

  const handleExport = async () => {
    if (window.electronBrowser?.exportBookmarksHtml) {
      const res = await window.electronBrowser.exportBookmarksHtml();
      if (res.success && res.html) {
        const blob = new Blob([res.html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `bookmarks_${new Date().toISOString().slice(0, 10)}.html`;
        a.click();
        URL.revokeObjectURL(url);
        setStatusMessage('Favoritos exportados com sucesso!');
        setTimeout(() => setStatusMessage(null), 3000);
      }
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      if (content && window.electronBrowser?.importBookmarksHtml) {
        const res = await window.electronBrowser.importBookmarksHtml(content);
        if (res.success && res.summary) {
          setStatusMessage(
            `Importação concluída: ${res.summary.added} adicionados, ${res.summary.skippedDuplicates} duplicados ignorados.`
          );
          await loadData();
          setTimeout(() => setStatusMessage(null), 4000);
        }
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="bookmarks-manager-overlay">
      <div className="bookmarks-manager-modal" role="dialog" aria-label="Gerenciador de Favoritos">
        <div className="bookmarks-manager-header">
          <div className="bookmarks-manager-title">
            <Icon name="star" size={20} />
            <h2>Gerenciador de Favoritos</h2>
          </div>
          <div className="bookmarks-manager-actions">
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleExport}
              title="Exportar para arquivo HTML"
            >
              <Icon name="download" size={14} /> Exportar HTML
            </button>
            <label className="btn btn-secondary btn-sm" title="Importar de arquivo HTML" style={{ cursor: 'pointer' }}>
              <Icon name="upload" size={14} /> Importar HTML
              <input type="file" accept=".html,.htm" style={{ display: 'none' }} onChange={handleImportFile} />
            </label>
            <button className="btn-close" onClick={onClose} aria-label="Fechar" title="Fechar (ESC)">
              ✕
            </button>
          </div>
        </div>

        {statusMessage && <div className="bookmarks-manager-status">{statusMessage}</div>}

        <div className="bookmarks-manager-body">
          {/* Sidebar with Folder Hierarchy */}
          <div className="bookmarks-manager-sidebar">
            <div className="sidebar-header">
              <h3>Pastas</h3>
              <button
                className="btn btn-icon btn-sm"
                onClick={() => setIsAddingFolder(true)}
                title="Criar Nova Pasta"
              >
                <Icon name="folder-plus" size={16} />
              </button>
            </div>

            {isAddingFolder && (
              <form onSubmit={handleCreateFolder} className="folder-create-form">
                <input
                  type="text"
                  placeholder="Nome da pasta"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  autoFocus
                />
                <div className="form-actions">
                  <button type="submit" className="btn btn-primary btn-xs">Criar</button>
                  <button type="button" className="btn btn-secondary btn-xs" onClick={() => setIsAddingFolder(false)}>Cancelar</button>
                </div>
              </form>
            )}

            <div className="folder-tree">
              {folders.map((folder) => {
                const isSelected = folder.id === selectedFolderId;
                return (
                  <div
                    key={folder.id}
                    className={`folder-item ${isSelected ? 'folder-item--selected' : ''}`}
                    onClick={() => {
                      setSelectedFolderId(folder.id);
                      setSearchQuery('');
                    }}
                  >
                    <Icon name="folder" size={16} />
                    <span className="folder-title">{getFolderDisplayTitle(folder)}</span>
                    {folder.id !== 'toolbar' && folder.id !== 'other' && folder.id !== 'root' && (
                      <button
                        className="btn-delete-folder"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRemove(folder.id, true);
                        }}
                        title="Excluir Pasta"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Main Bookmarks List */}
          <div className="bookmarks-manager-content">
            <div className="content-toolbar">
              <div className="search-box">
                <Icon name="search" size={16} />
                <input
                  type="text"
                  placeholder="Pesquisar favoritos..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button className="btn-clear-search" onClick={() => setSearchQuery('')}>✕</button>
                )}
              </div>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => setIsAddingBookmark(true)}
              >
                <Icon name="plus" size={14} /> Novo Favorito
              </button>
            </div>

            {isAddingBookmark && (
              <form onSubmit={handleCreateBookmark} className="bookmark-form-card">
                <h4>Adicionar Favorito</h4>
                <div className="form-group">
                  <label>Título</label>
                  <input
                    type="text"
                    value={newBmTitle}
                    onChange={(e) => setNewBmTitle(e.target.value)}
                    placeholder="Título do favorito"
                    required
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label>URL</label>
                  <input
                    type="url"
                    value={newBmUrl}
                    onChange={(e) => setNewBmUrl(e.target.value)}
                    placeholder="https://..."
                    required
                  />
                </div>
                <div className="form-actions">
                  <button type="submit" className="btn btn-primary btn-sm">Salvar</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsAddingBookmark(false)}>Cancelar</button>
                </div>
              </form>
            )}

            <div className="bookmarks-items-list">
              {filteredBookmarks.length === 0 ? (
                <div className="empty-state">
                  <Icon name="star" size={32} />
                  <p>{searchQuery ? 'Nenhum favorito encontrado para esta pesquisa.' : 'Esta pasta está vazia.'}</p>
                </div>
              ) : (
                filteredBookmarks.map((bm) => (
                  <div key={bm.id} className="bookmark-card">
                    <div
                      className="bookmark-card-main"
                      onClick={() => onNavigate?.(bm.url)}
                      style={{ cursor: onNavigate ? 'pointer' : 'default' }}
                    >
                      <div className="bookmark-card-icon">
                        {bm.favicon ? (
                          <img src={bm.favicon} alt="" width={16} height={16} />
                        ) : (
                          <Icon name="star" size={16} />
                        )}
                      </div>
                      <div className="bookmark-card-text">
                        <div className="bookmark-card-title">{bm.title}</div>
                        <div className="bookmark-card-url">{bm.url}</div>
                      </div>
                    </div>

                    <div className="bookmark-card-actions">
                      <button
                        className="btn-icon"
                        onClick={() =>
                          setEditingBookmark({
                            id: bm.id,
                            title: bm.title,
                            url: bm.url,
                            parentId: bm.parentId || 'toolbar',
                          })
                        }
                        title="Editar"
                      >
                        <Icon name="edit" size={15} />
                      </button>
                      <button
                        className="btn-icon btn-icon--danger"
                        onClick={() => void handleRemove(bm.id, false)}
                        title="Excluir"
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Edit Modal Dialog */}
        {editingBookmark && (
          <div className="modal-backdrop">
            <div className="modal-dialog" role="dialog" aria-label="Editar Favorito">
              <form onSubmit={handleSaveEdit}>
                <h3>Editar Favorito</h3>
                <div className="form-group">
                  <label>Título</label>
                  <input
                    type="text"
                    value={editingBookmark.title}
                    onChange={(e) => setEditingBookmark({ ...editingBookmark, title: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>URL</label>
                  <input
                    type="url"
                    value={editingBookmark.url}
                    onChange={(e) => setEditingBookmark({ ...editingBookmark, url: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Pasta</label>
                  <select
                    value={editingBookmark.parentId}
                    onChange={(e) => setEditingBookmark({ ...editingBookmark, parentId: e.target.value })}
                  >
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="modal-actions">
                  <button type="submit" className="btn btn-primary">Salvar</button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setEditingBookmark(null)}
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
