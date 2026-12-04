import React, { useState, useEffect, useRef, useCallback } from 'react';
import Icon from './Icon';
import type { ProfileContext, ProfileMetadata } from '../profiles/schemas';
import { logUiError } from './safe_error_log';

export interface ProfileSelectorProps {
  currentProfile?: ProfileContext;
  onProfileSwitched?: (profileId: string) => void;
  className?: string;
}

export const ProfileSelector: React.FC<ProfileSelectorProps> = ({
  currentProfile: initialCurrentProfile,
  onProfileSwitched,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [currentProfile, setCurrentProfile] = useState<ProfileContext | undefined>(initialCurrentProfile);
  const [profiles, setProfiles] = useState<ProfileMetadata[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [isRenaming, setIsRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const loadData = useCallback(async () => {
    if (!window.electronBrowser) return;

    try {
      if (window.electronBrowser.getCurrentProfile) {
        const res = await window.electronBrowser.getCurrentProfile();
        if (res?.success && res.profile) {
          setCurrentProfile(res.profile);
        }
      }

      if (window.electronBrowser.listProfiles) {
        const res = await window.electronBrowser.listProfiles();
        if (res?.success && res.profiles) {
          setProfiles(res.profiles);
        }
      }
    } catch (err: any) {
      logUiError('[ProfileSelector] Failed to load profile list', err, 'warn');
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
  }, [loadData]);

  // Handle clicking outside to close
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsCreating(false);
        setIsRenaming(null);
        setDeleteConfirmId(null);
        setErrorMessage(null);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleToggleOpen = () => {
    const next = !isOpen;
    setIsOpen(next);
    if (next) {
      loadData();
      setFocusedIndex(0);
    } else {
      setIsCreating(false);
      setIsRenaming(null);
      setDeleteConfirmId(null);
      setErrorMessage(null);
    }
  };

  const handleSwitch = async (profileId: string) => {
    setErrorMessage(null);
    if (profileId === currentProfile?.id) {
      setIsOpen(false);
      return;
    }

    try {
      if (window.electronBrowser?.switchProfile) {
        const res = await window.electronBrowser.switchProfile(profileId);
        if (res?.success) {
          setIsOpen(false);
          if (!res.windowId) onProfileSwitched?.(profileId);
          loadData();
        } else {
          setErrorMessage(res?.message || 'Failed to switch profile.');
        }
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error switching profile.');
    }
  };

  const handleCreate = async () => {
    const name = newProfileName.trim();
    if (!name) return;

    setErrorMessage(null);
    try {
      if (window.electronBrowser?.createProfile) {
        const res = await window.electronBrowser.createProfile({ name });
        if (res?.success && res.profile) {
          setNewProfileName('');
          setIsCreating(false);
          await loadData();
        } else {
          setErrorMessage(res?.error || 'Failed to create profile.');
        }
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error creating profile.');
    }
  };

  const handleRename = async (id: string) => {
    const name = renameValue.trim();
    if (!name) return;

    setErrorMessage(null);
    try {
      if (window.electronBrowser?.renameProfile) {
        const res = await window.electronBrowser.renameProfile({ id, name });
        if (res?.success && res.profile) {
          setIsRenaming(null);
          setRenameValue('');
          await loadData();
        } else {
          setErrorMessage(res?.error || 'Failed to rename profile.');
        }
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error renaming profile.');
    }
  };

  const handleDelete = async (profileId: string) => {
    setErrorMessage(null);
    try {
      if (window.electronBrowser?.deleteProfile) {
        const res = await window.electronBrowser.deleteProfile(profileId);
        if (res?.success) {
          setDeleteConfirmId(null);
          await loadData();
        } else {
          setErrorMessage(res?.error || 'Failed to delete profile.');
        }
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error deleting profile.');
    }
  };

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        handleToggleOpen();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev < profiles.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex((prev) => (prev > 0 ? prev - 1 : profiles.length - 1));
    }
  };

  const activeName = currentProfile?.name || 'Default';

  return (
    <div className={`profile-selector ${className}`} ref={containerRef} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        className="profile-selector__trigger"
        onClick={handleToggleOpen}
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-label={`Profile: ${activeName}`}
        title={`Profile: ${activeName}`}
      >
        <span className="profile-selector__avatar">
          <Icon name="profile" size={16} />
        </span>
        <span className="profile-selector__name">{activeName}</span>
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          className="profile-selector__menu"
          role="menu"
          aria-label="Profiles list"
        >
          <div className="profile-selector__header">
            <div className="profile-selector__current-info">
              <span className="profile-selector__current-label">Current Profile</span>
              <strong className="profile-selector__current-title">{activeName}</strong>
            </div>
          </div>

          {errorMessage && (
            <div className="profile-selector__error" role="alert">
              {errorMessage}
            </div>
          )}

          <div className="profile-selector__list">
            {profiles.map((p, idx) => {
              const isActive = p.id === currentProfile?.id;
              const isDefault = p.id === 'Default' || p.name === 'Default';
              const isPendingDelete = p.status === 'pending-deletion';

              return (
                <div
                  key={p.id}
                  className={`profile-selector__item ${isActive ? 'profile-selector__item--active' : ''} ${
                    focusedIndex === idx ? 'profile-selector__item--focused' : ''
                  }`}
                  role="menuitem"
                  tabIndex={0}
                >
                  {isRenaming === p.id ? (
                    <div className="profile-selector__inline-form">
                      <input
                        type="text"
                        className="profile-selector__input"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleRename(p.id);
                          if (e.key === 'Escape') setIsRenaming(null);
                        }}
                        autoFocus
                      />
                      <button
                        className="profile-selector__btn-save"
                        onClick={() => handleRename(p.id)}
                      >
                        Save
                      </button>
                      <button
                        className="profile-selector__btn-cancel"
                        onClick={() => setIsRenaming(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : deleteConfirmId === p.id ? (
                    <div className="profile-selector__confirm-delete">
                      <span>Delete &quot;{p.name}&quot;?</span>
                      <button
                        className="profile-selector__btn-danger"
                        onClick={() => handleDelete(p.id)}
                      >
                        Confirm
                      </button>
                      <button
                        className="profile-selector__btn-cancel"
                        onClick={() => setDeleteConfirmId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="profile-selector__item-row">
                      <button
                        className="profile-selector__select-btn"
                        onClick={() => handleSwitch(p.id)}
                        disabled={isPendingDelete}
                      >
                        <span className="profile-selector__item-avatar">
                          <Icon name="profile" size={14} />
                        </span>
                        <span className="profile-selector__item-name">
                          {p.name}
                          {isPendingDelete && <em className="profile-selector__pending-tag"> (pending delete)</em>}
                        </span>
                        {isActive && <span className="profile-selector__badge">✓</span>}
                      </button>

                      <div className="profile-selector__actions">
                        <button
                          className="profile-selector__action-btn"
                          title="Rename profile"
                          aria-label={`Rename ${p.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsRenaming(p.id);
                            setRenameValue(p.name);
                          }}
                        >
                          ✎
                        </button>
                        {!isDefault && (
                          <button
                            className="profile-selector__action-btn profile-selector__action-btn--delete"
                            title="Delete profile"
                            aria-label={`Delete ${p.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteConfirmId(p.id);
                            }}
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="profile-selector__footer">
            {isCreating ? (
              <div className="profile-selector__create-form">
                <input
                  type="text"
                  className="profile-selector__input"
                  placeholder="New profile name"
                  value={newProfileName}
                  onChange={(e) => setNewProfileName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreate();
                    if (e.key === 'Escape') setIsCreating(false);
                  }}
                  autoFocus
                />
                <div className="profile-selector__create-actions">
                  <button className="profile-selector__btn-save" onClick={handleCreate}>
                    Create
                  </button>
                  <button
                    className="profile-selector__btn-cancel"
                    onClick={() => setIsCreating(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="profile-selector__add-btn"
                onClick={() => {
                  setIsCreating(true);
                  setNewProfileName('');
                }}
              >
                <Icon name="plus" size={14} />
                <span>Add New Profile</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfileSelector;
