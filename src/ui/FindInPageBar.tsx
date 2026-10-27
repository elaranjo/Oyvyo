import React, { useState, useEffect, useRef, useCallback } from 'react';
import Icon from './Icon';

interface FindInPageBarProps {
  onClose?: () => void;
}

export const FindInPageBar: React.FC<FindInPageBarProps> = ({ onClose }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [activeOrdinal, setActiveOrdinal] = useState(0);
  const [totalMatches, setTotalMatches] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);

  // Close find bar and stop find in page
  const handleClose = useCallback(() => {
    setIsOpen(false);
    setQuery('');
    setActiveOrdinal(0);
    setTotalMatches(0);
    if (window.electronBrowser?.stopFind) {
      window.electronBrowser.stopFind('clearSelection').catch(() => {});
    }
    if (onClose) onClose();
  }, [onClose]);

  // Execute find query
  const runFind = useCallback(
    (text: string, isMatchCase: boolean, findNext = false, forward = true) => {
      if (!text.trim()) {
        setActiveOrdinal(0);
        setTotalMatches(0);
        if (window.electronBrowser?.stopFind) {
          window.electronBrowser.stopFind('clearSelection').catch(() => {});
        }
        return;
      }

      if (window.electronBrowser?.findInPage) {
        window.electronBrowser
          .findInPage({
            text,
            matchCase: isMatchCase,
            forward,
            findNext,
          })
          .catch(() => {});
      }
    },
    []
  );

  // Go to next match
  const handleNext = useCallback(() => {
    if (window.electronBrowser?.findNext) {
      window.electronBrowser.findNext(true).catch(() => {});
    } else {
      runFind(query, matchCase, true, true);
    }
  }, [query, matchCase, runFind]);

  // Go to previous match
  const handlePrev = useCallback(() => {
    if (window.electronBrowser?.findPrevious) {
      window.electronBrowser.findPrevious().catch(() => {});
    } else if (window.electronBrowser?.findNext) {
      window.electronBrowser.findNext(false).catch(() => {});
    } else {
      runFind(query, matchCase, true, false);
    }
  }, [query, matchCase, runFind]);

  // Toggle case sensitivity
  const handleToggleCase = useCallback(() => {
    const nextCase = !matchCase;
    setMatchCase(nextCase);
    runFind(query, nextCase, false, true);
  }, [matchCase, query, runFind]);

  // Listen for main process find events
  useEffect(() => {
    const unsubOpen = window.electronBrowser?.onOpenFind?.(() => {
      setIsOpen(true);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
    });

    const unsubClose = window.electronBrowser?.onCloseFind?.(() => {
      handleClose();
    });

    const unsubResult = window.electronBrowser?.onFindResult?.((result) => {
      if (result) {
        setActiveOrdinal(result.activeMatchOrdinal || 0);
        setTotalMatches(result.matches || 0);
      }
    });

    return () => {
      if (unsubOpen) unsubOpen();
      if (unsubClose) unsubClose();
      if (unsubResult) unsubResult();
    };
  }, [handleClose]);

  // Global keyboard shortcut inside renderer: Ctrl/Cmd + F
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const cmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

      if (cmdOrCtrl && !e.altKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        setIsOpen(true);
        setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 50);
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen) return null;

  return (
    <div
      className="find-in-page-bar"
      role="search"
      aria-label="Buscar na página"
      style={{
        position: 'absolute',
        top: '48px',
        right: '24px',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        background: 'var(--color-surface, #ffffff)',
        color: 'var(--color-text, #1e293b)',
        padding: '6px 12px',
        borderRadius: '8px',
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.15)',
        border: '1px solid var(--color-border, #e2e8f0)',
        fontSize: '13px',
      }}
    >
      <input
        ref={inputRef}
        type="text"
        placeholder="Localizar na página..."
        value={query}
        onChange={(e) => {
          const val = e.target.value;
          setQuery(val);
          runFind(val, matchCase);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) {
              handlePrev();
            } else {
              handleNext();
            }
          }
        }}
        style={{
          border: '1px solid var(--color-border, #cbd5e1)',
          borderRadius: '4px',
          padding: '4px 8px',
          fontSize: '13px',
          outline: 'none',
          width: '180px',
          background: 'var(--color-input-bg, #f8fafc)',
          color: 'inherit',
        }}
      />

      <span
        style={{
          minWidth: '55px',
          textAlign: 'center',
          fontSize: '12px',
          color: totalMatches === 0 && query ? '#ef4444' : '#64748b',
          userSelect: 'none',
        }}
      >
        {query ? `${activeOrdinal}/${totalMatches}` : ''}
      </span>

      <button
        type="button"
        title="Diferenciar maiúsculas/minúsculas"
        aria-pressed={matchCase}
        onClick={handleToggleCase}
        style={{
          background: matchCase ? 'var(--color-primary-light, #e0e7ff)' : 'transparent',
          border: '1px solid',
          borderColor: matchCase ? 'var(--color-primary, #6366f1)' : 'transparent',
          color: matchCase ? 'var(--color-primary, #6366f1)' : 'inherit',
          borderRadius: '4px',
          padding: '2px 6px',
          cursor: 'pointer',
          fontWeight: 600,
          fontSize: '11px',
        }}
      >
        Aa
      </button>

      <button
        type="button"
        title="Anterior (Shift+Enter)"
        aria-label="Correspondência anterior"
        disabled={totalMatches === 0}
        onClick={handlePrev}
        style={{
          background: 'transparent',
          border: 'none',
          cursor: totalMatches > 0 ? 'pointer' : 'default',
          opacity: totalMatches > 0 ? 1 : 0.4,
          padding: '4px',
          display: 'flex',
          alignItems: 'center',
          color: 'inherit',
        }}
      >
        <Icon name="chevron-down" size={14} style={{ transform: 'rotate(180deg)' }} />
      </button>

      <button
        type="button"
        title="Próxima (Enter)"
        aria-label="Próxima correspondência"
        disabled={totalMatches === 0}
        onClick={handleNext}
        style={{
          background: 'transparent',
          border: 'none',
          cursor: totalMatches > 0 ? 'pointer' : 'default',
          opacity: totalMatches > 0 ? 1 : 0.4,
          padding: '4px',
          display: 'flex',
          alignItems: 'center',
          color: 'inherit',
        }}
      >
        <Icon name="chevron-down" size={14} />
      </button>

      <button
        type="button"
        title="Fechar busca (Escape)"
        aria-label="Fechar busca"
        onClick={handleClose}
        style={{
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          padding: '4px',
          display: 'flex',
          alignItems: 'center',
          color: '#94a3b8',
        }}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  );
};
