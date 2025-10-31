import React, { useState, useEffect } from 'react';
import { BookmarkManager } from './BookmarkManager';
import TextInput from './TextInput';
import SelectInput from './SelectInput';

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
  aiControlConsentAt?: string;
}

export interface SettingsPanelProps {
  settings: SettingsState;
  onSettingsChange: (settings: SettingsState) => void;
  onToggleAiControl: (enabled: boolean) => void;
  onToggleSimulateHuman: (enabled: boolean) => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  onSettingsChange,
  onToggleAiControl,
  onToggleSimulateHuman,
}) => {
  const [browsers, setBrowsers] = useState<any[]>([]);
  const [selectedBrowser, setSelectedBrowser] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string>('');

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
    setImportStatus(`Added ${count} test bookmarks!`);
  };

  const handleImport = async () => {
    if (!selectedBrowser || !window.electronBrowser?.importBrowserData) return;
    
    setImporting(true);
    setImportStatus('Importing...');
    
    try {
      const result = await window.electronBrowser.importBrowserData(selectedBrowser);
      if (result.success) {
        const { bookmarks } = result.data;
        
        // Save bookmarks using BookmarkManager
        const importedCount = BookmarkManager.import(bookmarks);
        
        if (importedCount > 0) {
          setImportStatus(`Imported ${importedCount} new bookmarks successfully! (${bookmarks.length - importedCount} duplicates skipped)`);
        } else {
          setImportStatus(`No new bookmarks to import. All ${bookmarks.length} bookmarks already exist.`);
        }
      } else {
        setImportStatus(`Error: ${result.error}`);
      }
    } catch (error) {
      setImportStatus(`Error: ${error}`);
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

  const handleAiControlToggle = (checked: boolean) => {
    if (checked) {
      const confirmed = window.confirm(
        'AI Control (HID) requires explicit consent. Continue enabling?',
      );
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

  return (
    <section className="settings-panel">
      <h2>Settings</h2>
      
      {/* Browser Import Section */}
      <fieldset>
        <legend>Import Browser Data</legend>
        <button 
          onClick={handleAddTestBookmarks}
          style={{ marginBottom: '1rem' }}
        >
          Add Test Bookmarks
        </button>
        {browsers.length > 0 ? (
          <>
            <label>
              Select Browser Profile
              <SelectInput
                options={[
                  { value: '', label: '-- Select a browser --' },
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
                placeholder="-- Select a browser --"
              />
            </label>
            <button 
              onClick={handleImport} 
              disabled={!selectedBrowser || importing}
              style={{ marginTop: '0.5rem' }}
            >
              {importing ? 'Importing...' : 'Import Bookmarks'}
            </button>
            {importStatus && <p style={{ marginTop: '0.5rem', color: importStatus.includes('Error') ? '#ff3b30' : '#34c759' }}>{importStatus}</p>}
          </>
        ) : (
          <p>No browsers detected. Make sure Chrome, Edge, Firefox, or other browsers are installed.</p>
        )}
      </fieldset>

      <label>
        Ollama API URL
        <TextInput
          type="url"
          value={settings.ollamaUrl}
          onChange={(event) => handleOllamaUrlChange(event.target.value)}
          placeholder="https://api.ollama.cloud/api/generate"
        />
      </label>
      <fieldset>
        <legend>Models</legend>
        <label>
          Controller
          <TextInput
            type="text"
            value={settings.models.controller}
            onChange={(event) => handleModelChange('controller', event.target.value)}
          />
        </label>
        <label>
          Perception
          <TextInput
            type="text"
            value={settings.models.perception}
            onChange={(event) => handleModelChange('perception', event.target.value)}
          />
        </label>
        <label>
          Action
          <TextInput
            type="text"
            value={settings.models.action}
            onChange={(event) => handleModelChange('action', event.target.value)}
          />
        </label>
        <label>
          Planning
          <TextInput
            type="text"
            value={settings.models.planning}
            onChange={(event) => handleModelChange('planning', event.target.value)}
          />
        </label>
      </fieldset>
      <div className="settings-panel__toggles">
        <label>
          <input
            type="checkbox"
            checked={settings.simulateHuman}
            onChange={(event) => handleSimulateHumanToggle(event.target.checked)}
          />
          Simulate human interaction (DOM)
        </label>
        <label className="settings-panel__toggle-warning">
          <input
            type="checkbox"
            checked={settings.aiControlEnabled}
            onChange={(event) => handleAiControlToggle(event.target.checked)}
          />
          Enable AI Control (HID stubs)
        </label>
        <small>
          Physical HID drivers are NOT bundled. Review the repository README before enabling.
        </small>
      </div>
      {settings.aiControlConsentAt ? (
        <p className="settings-panel__consent">
          Consent recorded at {new Date(settings.aiControlConsentAt).toLocaleString()}
        </p>
      ) : (
        <p className="settings-panel__consent">
          AI control requires explicit consent before activation.
        </p>
      )}
    </section>
  );
};

export default SettingsPanel;
