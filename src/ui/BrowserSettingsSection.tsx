import React, { useState, useEffect, useCallback } from 'react';
import type { BrowserDefaultSettings, SearchProvider, StartupMode } from '../profiles/settings_schemas';
import { DEFAULT_BROWSER_SETTINGS, isSafeStartupUrl, isValidSearchTemplate } from '../profiles/settings_schemas';
import type { ProfileContext } from '../profiles/schemas';
import type { DefaultBrowserCheckResult } from '../profiles/default_browser_adapter';
import ProfileSelector from './ProfileSelector';
import TextInput from './TextInput';
import SelectInput from './SelectInput';
import { logUiError } from './safe_error_log';

export interface BrowserSettingsSectionProps {
  onSettingsSaved?: (settings: BrowserDefaultSettings) => void;
}

export const BrowserSettingsSection: React.FC<BrowserSettingsSectionProps> = ({ onSettingsSaved }) => {
  const [settings, setSettings] = useState<BrowserDefaultSettings>(DEFAULT_BROWSER_SETTINGS);
  const [profile, setProfile] = useState<ProfileContext | null>(null);
  const [defaultBrowserStatus, setDefaultBrowserStatus] = useState<DefaultBrowserCheckResult | null>(null);
  const [newHomePageUrl, setNewHomePageUrl] = useState('');
  const [newSearchName, setNewSearchName] = useState('');
  const [newSearchUrl, setNewSearchUrl] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isAddingSearch, setIsAddingSearch] = useState(false);

  const loadProfileAndSettings = useCallback(async () => {
    if (!window.electronBrowser) return;

    try {
      if (window.electronBrowser.getCurrentProfile) {
        const pRes = await window.electronBrowser.getCurrentProfile();
        if (pRes?.success && pRes.profile) {
          setProfile(pRes.profile);
        }
      }

      if (window.electronBrowser.getBrowserSettings) {
        const sRes = await window.electronBrowser.getBrowserSettings();
        if (sRes?.success && sRes.settings) {
          setSettings(sRes.settings);
        }
      }

      if (window.electronBrowser.checkDefaultBrowser) {
        const dRes = await window.electronBrowser.checkDefaultBrowser();
        setDefaultBrowserStatus(dRes);
      }
    } catch (err: any) {
      logUiError('[BrowserSettingsSection] Failed to load settings', err, 'warn');
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadProfileAndSettings();
  }, [loadProfileAndSettings]);

  const saveSettings = async (next: BrowserDefaultSettings) => {
    setSettings(next);
    setErrorMessage(null);
    setStatusMessage(null);

    if (window.electronBrowser?.updateBrowserSettings) {
      try {
        const res = await window.electronBrowser.updateBrowserSettings(next);
        if (res?.success && res.settings) {
          setSettings(res.settings);
          setStatusMessage('Settings saved.');
          onSettingsSaved?.(res.settings);
        } else {
          setErrorMessage(res?.error || 'Failed to save settings.');
        }
      } catch (err: any) {
        setErrorMessage(err?.message || 'Error saving settings.');
      }
    }
  };

  // 1. Startup Mode
  const handleStartupModeChange = (mode: StartupMode) => {
    const next: BrowserDefaultSettings = {
      ...settings,
      startup: {
        ...settings.startup,
        mode,
      },
    };
    saveSettings(next);
  };

  const handleAddHomePage = () => {
    const trimmed = newHomePageUrl.trim();
    if (!trimmed) return;

    if (!isSafeStartupUrl(trimmed)) {
      setErrorMessage(`Invalid or unsafe URL: '${trimmed}'. Only http://, https://, and about:blank are permitted.`);
      return;
    }

    const nextPages = [...settings.startup.homePages, trimmed];
    const next: BrowserDefaultSettings = {
      ...settings,
      startup: {
        ...settings.startup,
        homePages: nextPages,
      },
    };
    setNewHomePageUrl('');
    saveSettings(next);
  };

  const handleRemoveHomePage = (index: number) => {
    const nextPages = settings.startup.homePages.filter((_, i) => i !== index);
    if (nextPages.length === 0 && settings.startup.mode === 'home-pages') {
      setErrorMessage('Home pages list cannot be empty when "home-pages" mode is active.');
      return;
    }
    const next: BrowserDefaultSettings = {
      ...settings,
      startup: {
        ...settings.startup,
        homePages: nextPages.length > 0 ? nextPages : ['about:blank'],
      },
    };
    saveSettings(next);
  };

  const handleMoveHomePage = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= settings.startup.homePages.length) return;

    const nextPages = [...settings.startup.homePages];
    const temp = nextPages[index];
    nextPages[index] = nextPages[targetIdx];
    nextPages[targetIdx] = temp;

    const next: BrowserDefaultSettings = {
      ...settings,
      startup: {
        ...settings.startup,
        homePages: nextPages,
      },
    };
    saveSettings(next);
  };

  // 2. Search Engines
  const handleDefaultProviderChange = (providerId: string) => {
    const next: BrowserDefaultSettings = {
      ...settings,
      search: {
        ...settings.search,
        defaultProviderId: providerId,
      },
    };
    saveSettings(next);
  };

  const handleAddCustomSearchProvider = () => {
    const name = newSearchName.trim();
    const url = newSearchUrl.trim();

    if (!name || !url) {
      setErrorMessage('Search engine name and URL template are required.');
      return;
    }

    if (!isValidSearchTemplate(url)) {
      setErrorMessage("Search URL template must be a valid HTTPS URL containing '{searchTerms}'.");
      return;
    }

    const id = 'custom_' + Date.now().toString(36);
    const newProvider: SearchProvider = {
      id,
      name,
      searchUrlTemplate: url,
      isBuiltIn: false,
    };

    const next: BrowserDefaultSettings = {
      ...settings,
      search: {
        ...settings.search,
        providers: [...settings.search.providers, newProvider],
      },
    };

    setNewSearchName('');
    setNewSearchUrl('');
    setIsAddingSearch(false);
    saveSettings(next);
  };

  // 3. Downloads
  const handleAskEveryTimeToggle = (checked: boolean) => {
    const next: BrowserDefaultSettings = {
      ...settings,
      downloads: {
        ...settings.downloads,
        askEveryTime: checked,
      },
    };
    saveSettings(next);
  };

  const handleDownloadDirectoryChange = (dir: string) => {
    const next: BrowserDefaultSettings = {
      ...settings,
      downloads: {
        ...settings.downloads,
        downloadDirectory: dir.trim() || undefined,
      },
    };
    saveSettings(next);
  };

  // 4. Appearance
  const handleZoomChange = (zoomStr: string) => {
    const zoom = parseFloat(zoomStr);
    if (Number.isNaN(zoom)) return;
    const next: BrowserDefaultSettings = {
      ...settings,
      appearance: {
        ...settings.appearance,
        defaultZoomLevel: zoom,
      },
    };
    saveSettings(next);
  };

  const handleFontSizeChange = (minOrStd: 'min' | 'std', sizeStr: string) => {
    const val = parseInt(sizeStr, 10);
    if (Number.isNaN(val)) return;

    let min = settings.appearance.minFontSize;
    let std = settings.appearance.standardFontSize;

    if (minOrStd === 'min') {
      min = Math.max(6, Math.min(24, val));
      if (min > std) std = min;
    } else {
      std = Math.max(9, Math.min(72, val));
      if (std < min) min = std;
    }

    const next: BrowserDefaultSettings = {
      ...settings,
      appearance: {
        ...settings.appearance,
        minFontSize: min,
        standardFontSize: std,
      },
    };
    saveSettings(next);
  };

  // 5. Default Browser
  const handleRequestDefaultBrowser = async () => {
    if (window.electronBrowser?.requestSetDefaultBrowser) {
      try {
        const res = await window.electronBrowser.requestSetDefaultBrowser();
        if (res.message) {
          setStatusMessage(res.message);
        }
        if (window.electronBrowser.checkDefaultBrowser) {
          const dRes = await window.electronBrowser.checkDefaultBrowser();
          setDefaultBrowserStatus(dRes);
        }
      } catch (err: any) {
        setErrorMessage(err?.message || 'Failed to request default browser.');
      }
    }
  };

  return (
    <div className="browser-settings-section">
      {errorMessage && (
        <div className="settings-panel__alert settings-panel__alert--error" role="alert">
          {errorMessage}
        </div>
      )}
      {statusMessage && (
        <div className="settings-panel__alert settings-panel__alert--success" role="status">
          {statusMessage}
        </div>
      )}

      {/* 1. Profile Administration */}
      <fieldset className="settings-panel__fieldset">
        <legend>Active Profile</legend>
        <div className="settings-profile-card">
          <div className="settings-profile-card__info">
            <span className="settings-profile-card__label">Current profile:</span>
            <strong className="settings-profile-card__name">{profile?.name || 'Default'}</strong>
            {profile?.isDefault && <span className="settings-profile-card__badge">Default</span>}
          </div>
          <ProfileSelector
            currentProfile={profile ?? undefined}
            onProfileSwitched={loadProfileAndSettings}
          />
        </div>
      </fieldset>

      {/* 2. On Startup */}
      <fieldset className="settings-panel__fieldset">
        <legend>On Startup</legend>
        <div className="settings-radio-group">
          <label className="settings-radio-label">
            <input
              type="radio"
              name="startupMode"
              value="new-tab"
              checked={settings.startup.mode === 'new-tab'}
              onChange={() => handleStartupModeChange('new-tab')}
            />
            <span>Open the New Tab page</span>
          </label>

          <label className="settings-radio-label">
            <input
              type="radio"
              name="startupMode"
              value="restore"
              checked={settings.startup.mode === 'restore'}
              onChange={() => handleStartupModeChange('restore')}
            />
            <span>Continue where you left off</span>
          </label>

          <label className="settings-radio-label">
            <input
              type="radio"
              name="startupMode"
              value="home-pages"
              checked={settings.startup.mode === 'home-pages'}
              onChange={() => handleStartupModeChange('home-pages')}
            />
            <span>Open a specific page or set of pages</span>
          </label>
        </div>

        {settings.startup.mode === 'home-pages' && (
          <div className="settings-home-pages-editor">
            <div className="settings-home-pages-list">
              {settings.startup.homePages.map((url, idx) => (
                <div key={`${url}-${idx}`} className="settings-home-page-row">
                  <span className="settings-home-page-url">{url}</span>
                  <div className="settings-home-page-actions">
                    <button
                      type="button"
                      className="settings-mini-btn"
                      onClick={() => handleMoveHomePage(idx, 'up')}
                      disabled={idx === 0}
                      title="Move up"
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      className="settings-mini-btn"
                      onClick={() => handleMoveHomePage(idx, 'down')}
                      disabled={idx === settings.startup.homePages.length - 1}
                      title="Move down"
                    >
                      ▼
                    </button>
                    <button
                      type="button"
                      className="settings-mini-btn settings-mini-btn--danger"
                      onClick={() => handleRemoveHomePage(idx)}
                      title="Remove URL"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="settings-home-page-add">
              <TextInput
                type="text"
                placeholder="https://example.com"
                value={newHomePageUrl}
                onChange={(e) => setNewHomePageUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddHomePage();
                }}
              />
              <button
                type="button"
                className="settings-btn-action"
                onClick={handleAddHomePage}
              >
                Add Page
              </button>
            </div>
          </div>
        )}
      </fieldset>

      {/* 3. Search Engine */}
      <fieldset className="settings-panel__fieldset">
        <legend>Search Engine</legend>
        <p className="settings-panel__section-desc">
          Search engine used in the address bar and omnibox.
        </p>

        <label className="settings-field-label">
          <span>Default Search Engine:</span>
          <SelectInput
            value={settings.search.defaultProviderId}
            onChange={handleDefaultProviderChange}
            options={settings.search.providers.map((p) => ({
              value: p.id,
              label: p.name + (p.isBuiltIn ? '' : ' (Custom)'),
            }))}
          />
        </label>

        <div className="settings-search-providers-manager">
          <div className="settings-search-providers-header">
            <strong>Registered Engines:</strong>
            {!isAddingSearch && (
              <button
                type="button"
                className="settings-mini-btn"
                onClick={() => setIsAddingSearch(true)}
              >
                + Add Custom
              </button>
            )}
          </div>

          {isAddingSearch && (
            <div className="settings-custom-search-form">
              <TextInput
                type="text"
                placeholder="Search engine name (e.g. My Search)"
                value={newSearchName}
                onChange={(e) => setNewSearchName(e.target.value)}
              />
              <TextInput
                type="text"
                placeholder="URL with {searchTerms} (e.g. https://search.example.com?q={searchTerms})"
                value={newSearchUrl}
                onChange={(e) => setNewSearchUrl(e.target.value)}
              />
              <div className="settings-custom-search-actions">
                <button
                  type="button"
                  className="settings-btn-action"
                  onClick={handleAddCustomSearchProvider}
                >
                  Save Engine
                </button>
                <button
                  type="button"
                  className="settings-mini-btn"
                  onClick={() => setIsAddingSearch(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </fieldset>

      {/* 4. Downloads */}
      <fieldset className="settings-panel__fieldset">
        <legend>Downloads</legend>
        <label className="settings-field-label">
          <span>Location:</span>
          <TextInput
            type="text"
            placeholder="Default downloads folder"
            value={settings.downloads.downloadDirectory || ''}
            onChange={(e) => handleDownloadDirectoryChange(e.target.value)}
          />
        </label>

        <label className="settings-checkbox-label">
          <input
            type="checkbox"
            checked={settings.downloads.askEveryTime}
            onChange={(e) => handleAskEveryTimeToggle(e.target.checked)}
          />
          <span>Ask where to save each file before downloading</span>
        </label>
      </fieldset>

      {/* 5. Appearance & Zoom */}
      <fieldset className="settings-panel__fieldset">
        <legend>Appearance</legend>
        <label className="settings-field-label">
          <span>Page Zoom:</span>
          <SelectInput
            value={String(settings.appearance.defaultZoomLevel)}
            onChange={handleZoomChange}
            options={[
              { value: '0.5', label: '50%' },
              { value: '0.75', label: '75%' },
              { value: '0.9', label: '90%' },
              { value: '1', label: '100%' },
              { value: '1.1', label: '110%' },
              { value: '1.25', label: '125%' },
              { value: '1.5', label: '150%' },
              { value: '1.75', label: '175%' },
              { value: '2', label: '200%' },
            ]}
          />
        </label>

        <div className="settings-font-sizes-row">
          <label className="settings-field-label">
            <span>Font Size (Standard: {settings.appearance.standardFontSize}px):</span>
            <input
              type="range"
              min="9"
              max="72"
              value={settings.appearance.standardFontSize}
              onChange={(e) => handleFontSizeChange('std', e.target.value)}
            />
          </label>

          <label className="settings-field-label">
            <span>Minimum Font Size ({settings.appearance.minFontSize}px):</span>
            <input
              type="range"
              min="6"
              max="24"
              value={settings.appearance.minFontSize}
              onChange={(e) => handleFontSizeChange('min', e.target.value)}
            />
          </label>
        </div>
      </fieldset>

      {/* 6. Default Browser */}
      <fieldset className="settings-panel__fieldset">
        <legend>Default Browser</legend>
        <div className="settings-default-browser-card">
          <div>
            <span>Status: </span>
            <strong>
              {defaultBrowserStatus?.isDefault
                ? 'Oyvyo is your default browser.'
                : defaultBrowserStatus?.status === 'requires-external-confirmation'
                ? 'Action needed in System Settings'
                : 'Oyvyo is not currently your default browser.'}
            </strong>
          </div>
          {!defaultBrowserStatus?.isDefault && (
            <button
              type="button"
              className="settings-btn-action"
              onClick={handleRequestDefaultBrowser}
            >
              Make Default
            </button>
          )}
        </div>
      </fieldset>

      {/* 7. Privacy & Site Permissions */}
      <fieldset className="settings-panel__fieldset">
        <legend>Privacy & Site Data</legend>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0 }}>
            Gerencie cookies de terceiros, histórico de armazenamento e permissões concedidas a sites.
          </p>
          <button
            type="button"
            className="settings-btn-action"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => {
              window.dispatchEvent(new CustomEvent('openPrivacyManager'));
            }}
          >
            Abrir Gerenciador de Privacidade
          </button>
        </div>
      </fieldset>
    </div>
  );
};


export default BrowserSettingsSection;
