import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { NavigationSnapshot, OmniboxSuggestion } from '../navigation/types';
import { safeErrorNameForLog } from '../security/safe_error_name';
import { Icon } from './Icon';
import { BookmarkManager, type Bookmark } from './BookmarkManager';

interface OmniboxProps {
  snapshot?: NavigationSnapshot | null;
  url?: string;
  isLocked?: boolean;
  onNavigate: (url: string) => Promise<void>;
  onSwitchTab?: (tabId: string) => Promise<void>;
  onOpenSiteInfo?: () => void;
}

type OmniboxState = 'idle' | 'editing' | 'submitting';

export const Omnibox: React.FC<OmniboxProps> = ({
  snapshot,
  url,
  isLocked,
  onNavigate,
  onSwitchTab,
  onOpenSiteInfo,
}) => {
  const [omniboxState, setOmniboxState] = useState<OmniboxState>('idle');
  const [draftText, setDraftText] = useState<string>('');
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [suggestions, setSuggestions] = useState<OmniboxSuggestion[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const [isOpen, setIsOpen] = useState<boolean>(false);

  // Bookmark star state
  const [currentBookmark, setCurrentBookmark] = useState<Bookmark | null>(null);
  const [isStarPopoverOpen, setIsStarPopoverOpen] = useState<boolean>(false);
  const [starTitle, setStarTitle] = useState<string>('');
  const [starFolderId, setStarFolderId] = useState<string>('toolbar');
  const [availableFolders, setAvailableFolders] = useState<Array<{ id: string; title: string }>>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const sequenceIdRef = useRef<number>(0);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Derive display value: when editing or focused, show draft/committed URL; otherwise formatted displayUrl
  const currentCommitted = snapshot?.committedUrl || url || '';
  const currentDisplay = snapshot?.displayUrl || currentCommitted;
  const pendingUrl = snapshot?.isLoading ? snapshot.pendingUrl : undefined;

  const displayValue = omniboxState === 'editing'
    ? draftText
    : pendingUrl || (isFocused ? currentCommitted : currentDisplay);

  // Check bookmark status for current committed URL
  const checkBookmarkStatus = useCallback(async () => {
    if (!currentCommitted || !currentCommitted.startsWith('http')) {
      setCurrentBookmark(null);
      return;
    }
    const bm = await BookmarkManager.findByUrl(currentCommitted);
    setCurrentBookmark(bm);
    if (bm) {
      setStarTitle(bm.title);
      setStarFolderId(bm.parentId || 'toolbar');
    } else {
      setStarTitle(snapshot?.title || currentDisplay);
      setStarFolderId('toolbar');
    }
  }, [currentCommitted, snapshot?.title, currentDisplay]);

  useEffect(() => {
    let active = true;
    if (active) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void checkBookmarkStatus();
    }
    const handleBookmarkUpdate = () => {
      if (active) {
        void checkBookmarkStatus();
      }
    };
    window.addEventListener('bookmarks-updated', handleBookmarkUpdate);
    return () => {
      active = false;
      window.removeEventListener('bookmarks-updated', handleBookmarkUpdate);
    };
  }, [checkBookmarkStatus]);

  // Synchronize with external navigation commits or tab changes
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOmniboxState((prev) => {
      if (prev === 'submitting') {
        setIsOpen(false);
        return 'idle';
      }
      if (prev === 'idle') {
        setDraftText(currentCommitted);
      }
      return prev;
    });
  }, [snapshot?.committedUrl, snapshot?.revision, snapshot?.tabId, url, currentCommitted]);

  // Synchronize overlay state so BrowserView does not occlude the dropdown
  useEffect(() => {
    if (window.electronBrowser?.setOverlayState) {
      window.electronBrowser.setOverlayState('omnibox-dropdown', isOpen);
    }
    return () => {
      if (window.electronBrowser?.setOverlayState) {
        window.electronBrowser.setOverlayState('omnibox-dropdown', false);
      }
    };
  }, [isOpen]);

  // Listen for focus-location events
  useEffect(() => {
    const handleFocusLocation = () => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    };

    const unsubscribe = window.electronBrowser?.onFocusLocation?.(handleFocusLocation);
    window.addEventListener('navigation:focus-location', handleFocusLocation);

    return () => {
      unsubscribe?.();
      window.removeEventListener('navigation:focus-location', handleFocusLocation);
    };
  }, []);

  // Fetch suggestions with debouncing
  const fetchSuggestions = useCallback((query: string) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    const trimmed = query.trim();
    if (!trimmed || !window.electronBrowser?.getOmniboxSuggestions) {
      setSuggestions([]);
      setIsOpen(false);
      return;
    }

    const nextSeq = sequenceIdRef.current + 1;
    sequenceIdRef.current = nextSeq;

    debounceTimerRef.current = setTimeout(async () => {
      try {
        if (!window.electronBrowser?.getOmniboxSuggestions) return;
        const res = await window.electronBrowser.getOmniboxSuggestions({
          query: trimmed,
          sequenceId: nextSeq,
          limit: 8,
        });

        // Drop stale responses
        if (res && res.sequenceId === sequenceIdRef.current) {
          setSuggestions(res.suggestions || []);
          setIsOpen(Boolean(res.suggestions && res.suggestions.length > 0));
          setSelectedIndex(-1);
        }
      } catch (err) {
        console.warn('[Omnibox] Failed to fetch suggestions:', safeErrorNameForLog(err));
      }
    }, 150);
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVal = e.target.value;
    setDraftText(newVal);
    setOmniboxState('editing');
    fetchSuggestions(newVal);
  };

  const handleFocus = () => {
    setIsFocused(true);
    setDraftText(snapshot?.committedUrl || '');
    inputRef.current?.select();
  };

  const handleBlur = () => {
    // Delay closing to permit suggestion clicks
    setTimeout(() => {
      setIsFocused(false);
      setIsOpen(false);
      if (omniboxState === 'editing') {
        setOmniboxState('idle');
      }
    }, 200);
  };

  const submitNavigation = async (targetUrl: string, tabId?: string) => {
    if (isLocked) return;

    if (tabId && onSwitchTab) {
      setIsOpen(false);
      setOmniboxState('idle');
      await onSwitchTab(tabId);
      return;
    }

    setOmniboxState('submitting');
    setIsOpen(false);
    await onNavigate(targetUrl);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isLocked) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen && suggestions.length > 0) {
        setIsOpen(true);
      }
      if (suggestions.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % suggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setSelectedIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
        const item = suggestions[selectedIndex];
        submitNavigation(item.url, item.tabId);
      } else {
        const target = draftText.trim() || snapshot?.committedUrl || '';
        if (target) {
          submitNavigation(target);
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setOmniboxState('idle');
      setDraftText(snapshot?.committedUrl || '');
      inputRef.current?.blur();
    }
  };

  const renderSecurityIcon = () => {
    const securityState = snapshot?.securityState || 'insecure';
    const originKind = snapshot?.originKind || 'insecure-web';

    let iconName = 'alert-circle';
    let badgeClass = 'omnibox-security-badge--insecure';
    let title = 'Conexão Não Segura (HTTP) — Clique para ver informações do site';

    if (securityState === 'dangerous') {
      iconName = 'alert-triangle';
      badgeClass = 'omnibox-security-badge--dangerous';
      title = 'Conexão Perigosa ou Certificado Inválido — Clique para ver informações do site';
    } else if (originKind === 'internal') {
      iconName = 'shield';
      badgeClass = 'omnibox-security-badge--internal';
      title = 'Página Interna do Navegador';
    } else if (securityState === 'secure') {
      iconName = 'lock';
      badgeClass = 'omnibox-security-badge--secure';
      title = 'Conexão Segura (HTTPS) — Clique para ver informações do site e permissões';
    }

    return (
      <button
        type="button"
        className={`omnibox-security-badge ${badgeClass}`}
        title={title}
        aria-label={title}
        onClick={(e) => {
          e.stopPropagation();
          onOpenSiteInfo?.();
        }}
        style={{
          background: 'transparent',
          border: 'none',
          padding: 0,
          margin: 0,
          cursor: onOpenSiteInfo ? 'pointer' : 'default',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={iconName} size={14} />
      </button>
    );
  };

  const getSourceIconName = (source: string) => {
    switch (source) {
      case 'open-tab':
        return 'layers';
      case 'bookmark':
        return 'star';
      case 'history':
        return 'clock';
      case 'search':
      default:
        return 'search';
    }
  };

  const getSourceTagLabel = (source: string) => {
    switch (source) {
      case 'open-tab':
        return 'Aba Aberta';
      case 'bookmark':
        return 'Favorito';
      case 'history':
        return 'Histórico';
      default:
        return null;
    }
  };

  const handleToggleStar = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentCommitted || !currentCommitted.startsWith('http')) return;

    const snap = await BookmarkManager.getSnapshot();
    if (snap && snap.nodes) {
      const folders = Object.values(snap.nodes)
        .filter((n: any) => n.type === 'folder')
        .map((f: any) => ({ id: f.id, title: f.title }));
      setAvailableFolders(folders);
    }
    setIsStarPopoverOpen(!isStarPopoverOpen);
  };

  const handleSaveStarBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCommitted || !starTitle.trim()) return;

    if (currentBookmark) {
      await BookmarkManager.update(currentBookmark.id, {
        title: starTitle.trim(),
      });
      if (currentBookmark.parentId !== starFolderId) {
        await BookmarkManager.move(currentBookmark.id, starFolderId);
      }
    } else {
      await BookmarkManager.add({
        title: starTitle.trim(),
        url: currentCommitted,
        parentId: starFolderId,
      });
    }

    setIsStarPopoverOpen(false);
    await checkBookmarkStatus();
  };

  const handleRemoveStarBookmark = async () => {
    if (currentBookmark) {
      await BookmarkManager.remove(currentBookmark.id);
      setIsStarPopoverOpen(false);
      await checkBookmarkStatus();
    }
  };

  const isEligibleForBookmark = currentCommitted.startsWith('http') || currentCommitted.startsWith('oyvyo://');

  return (
    <div className="omnibox-wrapper" role="combobox" aria-expanded={isOpen} aria-haspopup="listbox">
      <div className="omnibox-input-container">
        {renderSecurityIcon()}
        <input
          ref={inputRef}
          type="text"
          className="omnibox-input"
          value={displayValue}
          onChange={handleInputChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          disabled={isLocked}
          spellCheck={false}
          autoComplete="off"
          aria-autocomplete="list"
          aria-controls="omnibox-suggestions-list"
          aria-activedescendant={
            selectedIndex >= 0 && suggestions[selectedIndex] ? suggestions[selectedIndex].id : undefined
          }
          placeholder="Pesquise ou digite uma URL..."
        />
        {isEligibleForBookmark && (
          <button
            type="button"
            className={`omnibox-star-btn ${currentBookmark ? 'omnibox-star-btn--active' : ''}`}
            title={currentBookmark ? 'Editar favorito desta aba' : 'Adicionar esta aba aos favoritos'}
            aria-label={currentBookmark ? 'Editar favorito' : 'Adicionar aos favoritos'}
            onClick={handleToggleStar}
          >
            <Icon name="star" size={16} />
          </button>
        )}
      </div>

      {isStarPopoverOpen && (
        <div className="omnibox-star-popover" role="dialog" aria-label="Favorito">
          <form onSubmit={handleSaveStarBookmark}>
            <div className="star-popover-header">
              <h4>{currentBookmark ? 'Editar Favorito' : 'Adicionar aos Favoritos'}</h4>
              <button
                type="button"
                className="btn-close-popover"
                onClick={() => setIsStarPopoverOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="star-popover-body">
              <div className="form-group">
                <label>Nome</label>
                <input
                  type="text"
                  value={starTitle}
                  onChange={(e) => setStarTitle(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              <div className="form-group">
                <label>Pasta</label>
                <select
                  value={starFolderId}
                  onChange={(e) => setStarFolderId(e.target.value)}
                >
                  {availableFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="star-popover-footer">
              {currentBookmark && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-danger-text"
                  onClick={handleRemoveStarBookmark}
                >
                  Remover
                </button>
              )}
              <div className="star-popover-primary-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setIsStarPopoverOpen(false)}
                >
                  Concluído
                </button>
                <button type="submit" className="btn btn-primary btn-sm">
                  Salvar
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {isOpen && suggestions.length > 0 && (
        <div id="omnibox-suggestions-list" className="omnibox-suggestions-dropdown" role="listbox">
          {suggestions.map((item, idx) => {
            const isSelected = idx === selectedIndex;
            const tagLabel = getSourceTagLabel(item.source);
            return (
              <div
                key={item.id}
                id={item.id}
                role="option"
                aria-selected={isSelected}
                className={`omnibox-suggestion-item ${isSelected ? 'omnibox-suggestion-item--active' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  submitNavigation(item.url, item.tabId);
                }}
              >
                <div className="omnibox-suggestion-icon">
                  <Icon name={getSourceIconName(item.source)} size={15} />
                </div>
                <div className="omnibox-suggestion-content">
                  <div className="omnibox-suggestion-title">{item.title}</div>
                  <div className="omnibox-suggestion-url">{item.displayUrl}</div>
                </div>
                {tagLabel && (
                  <span className={`omnibox-suggestion-tag omnibox-suggestion-tag--${item.source}`}>
                    {tagLabel}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
