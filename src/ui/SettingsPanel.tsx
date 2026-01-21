import React, { useState, useEffect } from 'react';
import { BookmarkManager } from './BookmarkManager';
import TextInput from './TextInput';
import SelectInput from './SelectInput';
import type { Locale } from './i18n';
import { useTranslation } from './i18n';

export interface AgentModelConfig {
  controller: string;
  perception: string;
  action: string;
  planning: string;
}

export interface SettingsState {
  ollamaUrl: string;
  models: AgentModelConfig;
  simulateHuman: boolean;
  aiControlEnabled: boolean;
  apiKey?: string;
  aiControlConsentAt?: string;
  useEmbeddedModels?: boolean;
  language: Locale;
}

export interface SettingsPanelProps {
  settings: SettingsState;
  onSettingsChange: (settings: SettingsState) => void;
  onToggleAiControl: (enabled: boolean) => void;
  onToggleSimulateHuman: (enabled: boolean) => void;
  onToggleEmbeddedModels?: (enabled: boolean) => void;
}


export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  onSettingsChange,
  onToggleAiControl,
  onToggleSimulateHuman,
  onToggleEmbeddedModels,
}) => {
  const { t } = useTranslation();
  const [browsers, setBrowsers] = useState<any[]>([]);
  const [selectedBrowser, setSelectedBrowser] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string>('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);

  // Fetch available models
  useEffect(() => {
    if (window.electron?.ipcRenderer) {
      window.electron.ipcRenderer.invoke('ollama-list-models').then((result: any) => {
        if (result.success && Array.isArray(result.models)) {
          setAvailableModels(result.models);
        }
      });
    }
  }, []);

  // Detect browsers on mount
  useEffect(() => {
    if (window.electronBrowser?.detectBrowsers) {
      window.electronBrowser.detectBrowsers().then((result: any) => {
        if (result.success) {
          setBrowsers(result.browsers);
        }
      });
    }
  }, []);

  const handleAddTestBookmarks = () => {
    const testBookmarks = [
      { title: 'Google', url: 'https://www.google.com' },
      { title: 'GitHub', url: 'https://github.com' },
      { title: 'Stack Overflow', url: 'https://stackoverflow.com' },
      { title: 'MDN Web Docs', url: 'https://developer.mozilla.org' },
      { title: 'YouTube', url: 'https://www.youtube.com' },
    ];

    const count = BookmarkManager.import(testBookmarks);
    setImportStatus(t('settings.import.testsAdded', { count }));
  };

  const handleImport = async () => {
    if (!selectedBrowser || !window.electronBrowser?.importBrowserData) return;

    setImporting(true);
    setImportStatus(t('settings.import.importing'));

    try {
      const result = await window.electronBrowser.importBrowserData(selectedBrowser);
      if (result.success) {
        const { bookmarks } = result.data;

        // Save bookmarks using BookmarkManager
        const importedCount = BookmarkManager.import(bookmarks);

        if (importedCount > 0) {
          setImportStatus(
            t('settings.import.success', {
              count: importedCount,
              skipped: bookmarks.length - importedCount,
            }),
          );
        } else {
          setImportStatus(
            t('settings.import.none', { total: bookmarks.length }),
          );
        }
      } else {
        setImportStatus(
          t('settings.import.error', { error: String(result.error ?? '') }),
        );
      }
    } catch (error) {
      setImportStatus(
        t('settings.import.error', { error: String(error) }),
      );
    } finally {
      setImporting(false);
    }
  };

  const handleModelChange = (field: keyof AgentModelConfig, value: string) => {
    onSettingsChange({
      ...settings,
      models: {
        ...settings.models,
        [field]: value,
      },
    });
  };

  const handleOllamaUrlChange = (value: string) => {
    onSettingsChange({
      ...settings,
      ollamaUrl: value,
    });
  };

  const handleSimulateHumanToggle = (checked: boolean) => {
    onSettingsChange({
      ...settings,
      simulateHuman: checked,
    });
    onToggleSimulateHuman(checked);
  };

  const handleEmbeddedModelsToggle = (checked: boolean) => {
    onSettingsChange({
      ...settings,
      useEmbeddedModels: checked,
    });
    if (onToggleEmbeddedModels) {
      onToggleEmbeddedModels(checked);
    }
  };

  const handleAiControlToggle = (checked: boolean) => {
    if (checked) {
      const confirmed = window.confirm(t('settings.toggle.aiControlConfirm'));
      if (!confirmed) {
        return;
      }
      const consentAt = new Date().toISOString();
      onSettingsChange({
        ...settings,
        aiControlEnabled: true,
        aiControlConsentAt: consentAt,
      });
    } else {
      onSettingsChange({
        ...settings,
        aiControlEnabled: false,
      });
    }
    onToggleAiControl(checked);
  };

  const handleLanguageChange = (nextLocale: Locale) => {
    onSettingsChange({
      ...settings,
      language: nextLocale,
    });
  };

  return (
    <section className="settings-panel">
      <h2>{t('settings.title')}</h2>

      <fieldset>
        <legend>{t('settings.language.label')}</legend>
        <SelectInput
          options={[
            { value: 'en', label: t('settings.language.en') },
            { value: 'pt-BR', label: t('settings.language.pt') },
          ]}
          value={settings.language}
          onChange={(value) => handleLanguageChange(value as Locale)}
        />
      </fieldset>

      {/* Browser Import Section */}
      <fieldset>
        <legend>{t('settings.import.title')}</legend>
        <button
          onClick={handleAddTestBookmarks}
          style={{ marginBottom: '1rem' }}
        >
          {t('settings.import.addTests')}
        </button>
        {browsers.length > 0 ? (
          <>
            <label>
              {t('settings.import.selectLabel')}
              <SelectInput
                options={[
                  { value: '', label: t('settings.import.placeholder') },
                  ...browsers.map((browser, index) => ({
                    value: `${index}`,
                    label: `${browser.browser} - ${browser.profileName}`,
                  })),
                ]}
                value={
                  selectedBrowser
                    ? `${browsers.findIndex((browser) => browser === selectedBrowser)}`
                    : ''
                }
                onChange={(optionValue) => {
                  if (optionValue === '') {
                    setSelectedBrowser(null);
                  } else {
                    const browser = browsers[parseInt(optionValue, 10)];
                    setSelectedBrowser(browser ?? null);
                  }
                }}
                placeholder={t('settings.import.placeholder')}
              />
            </label>
            <button
              onClick={handleImport}
              disabled={!selectedBrowser || importing}
              style={{ marginTop: '0.5rem' }}
            >
              {importing ? t('settings.import.importing') : t('settings.import.button')}
            </button>
            {importStatus && <p style={{ marginTop: '0.5rem', color: importStatus.includes('Error') || importStatus.includes('Erro') ? '#ff3b30' : '#34c759' }}>{importStatus}</p>}
          </>
        ) : (
          <p>{t('settings.import.noBrowser')}</p>
        )}
      </fieldset>

      <label>
        {t('settings.ollama.url')}
        <TextInput
          type="url"
          value={settings.ollamaUrl}
          onChange={(event) => handleOllamaUrlChange(event.target.value)}
          placeholder="https://ollama.com"
        />
      </label>
      <label>
        {t('settings.ollama.key')}
        <TextInput
          type="password"
          value={settings.apiKey ?? ''}
          onChange={(event) => onSettingsChange({
            ...settings,
            apiKey: event.target.value.trim() || undefined,
          })}
          placeholder="sk-..."
        />
      </label>
      <fieldset>
        <legend>{t('settings.models.title')}</legend>
        <p style={{ fontSize: '0.9em', color: '#666', marginBottom: '1rem' }}>
          {t('settings.models.description')}
        </p>

        {['controller', 'perception', 'action', 'planning'].map((role) => (
          <label key={role}>
            {t(
              (`settings.models.role.${role}`) as
                | 'settings.models.role.controller'
                | 'settings.models.role.perception'
                | 'settings.models.role.action'
                | 'settings.models.role.planning',
            )}
            {availableModels.length > 0 ? (
              <SelectInput
                options={[
                  { value: '', label: t('settings.models.placeholder') },
                  ...availableModels.map(m => ({ value: m, label: m }))
                ]}
                value={availableModels.findIndex(m => m === settings.models[role as keyof AgentModelConfig]).toString()}
                onChange={(indexStr) => {
                  const model = availableModels[parseInt(indexStr)];
                  if (model) handleModelChange(role as keyof AgentModelConfig, model);
                }}
                placeholder={settings.models[role as keyof AgentModelConfig] || t('settings.models.placeholder')}
              />
            ) : (
              <TextInput
                type="text"
                value={settings.models[role as keyof AgentModelConfig]}
                onChange={(event) => handleModelChange(role as keyof AgentModelConfig, event.target.value)}
                placeholder={t('settings.models.manualPlaceholder')}
              />
            )}
          </label>
        ))}

        {availableModels.length === 0 && (
          <div style={{ padding: '10px', background: '#f8f9fa', borderRadius: '4px', fontSize: '0.85em', marginTop: '10px' }}>
            {t('settings.models.note')}
          </div>
        )}
      </fieldset>
      <div className="settings-panel__toggles">
        <label>
          <input
            type="checkbox"
            checked={settings.simulateHuman}
            onChange={(event) => handleSimulateHumanToggle(event.target.checked)}
          />
          {t('settings.toggle.simulateHuman')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={settings.useEmbeddedModels ?? true}
            onChange={(event) => handleEmbeddedModelsToggle(event.target.checked)}
          />
          {t('settings.toggle.embedded')}
        </label>
        <label className="settings-panel__toggle-warning">
          <input
            type="checkbox"
            checked={settings.aiControlEnabled}
            onChange={(event) => handleAiControlToggle(event.target.checked)}
          />
          {t('settings.toggle.aiControl')}
        </label>
        <small>
          {t('settings.toggle.aiControlNote')}
        </small>
      </div>
      {settings.aiControlConsentAt ? (
        <p className="settings-panel__consent">
          {t('settings.toggle.aiControlConsentRecorded', {
            timestamp: new Date(settings.aiControlConsentAt).toLocaleString(),
          })}
        </p>
      ) : (
        <p className="settings-panel__consent">
          {t('settings.toggle.aiControlConsentRequired')}
        </p>
      )}
    </section>
  );
};

export default SettingsPanel;
