import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { NavigationSnapshot, OmniboxSuggestion } from '../navigation/types';
import { Icon } from './Icon';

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

  const inputRef = useRef<HTMLInputElement>(null);
  const sequenceIdRef = useRef<number>(0);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Derive display value: when editing or focused, show draft/committed URL; otherwise formatted displayUrl
  const currentCommitted = snapshot?.committedUrl || url || '';
  const currentDisplay = snapshot?.displayUrl || currentCommitted;

  const displayValue = isFocused || omniboxState === 'editing'
    ? (omniboxState === 'editing' ? draftText : currentCommitted)
    : currentDisplay;

  // Synchronize with external navigation commits or tab changes
  useEffect(() => {
    if (omniboxState === 'submitting') {
      setOmniboxState('idle');
      setIsOpen(false);
    } else if (omniboxState === 'idle') {
      setDraftText(currentCommitted);
    }
  }, [snapshot?.committedUrl, snapshot?.revision, snapshot?.tabId, url]);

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
        console.warn('[Omnibox] Failed to fetch suggestions:', err);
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
      </div>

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
