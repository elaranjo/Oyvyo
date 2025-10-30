import React from 'react';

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
      <label>
        Ollama API URL
        <input
          type="text"
          value={settings.ollamaUrl}
          onChange={(event) => handleOllamaUrlChange(event.target.value)}
          placeholder="https://api.ollama.cloud/api/generate"
        />
      </label>
      <fieldset>
        <legend>Models</legend>
        <label>
          Controller
          <input
            type="text"
            value={settings.models.controller}
            onChange={(event) => handleModelChange('controller', event.target.value)}
          />
        </label>
        <label>
          Perception
          <input
            type="text"
            value={settings.models.perception}
            onChange={(event) => handleModelChange('perception', event.target.value)}
          />
        </label>
        <label>
          Action
          <input
            type="text"
            value={settings.models.action}
            onChange={(event) => handleModelChange('action', event.target.value)}
          />
        </label>
        <label>
          Planning
          <input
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
