import React, { useState, useEffect } from 'react';
import { BookmarkManager } from './BookmarkManager';
import TextInput from './TextInput';
import SelectInput from './SelectInput';
import BrowserSettingsSection from './BrowserSettingsSection';
import type { Locale } from './i18n';
import { useTranslation } from './i18n';

export interface AgentModelConfig {
  controller: string;
  perception: string;
  action: string;
  planning: string;
}

export type LayaMode = 'off' | 'shadow' | 'active';

export interface LayaSettings {
  mode: LayaMode;
  checkpoint: string;
  thresholds: {
    preExecution: number;
    postObservation: number;
    loopRecovery: number;
  };
}

export type ModelProvider = 'ollama' | 'anthropic' | 'gemini' | 'embedded';

export interface SettingsState {
  provider: ModelProvider;
  ollamaUrl: string;
  models: AgentModelConfig;
  laya?: LayaSettings;
  simulateHuman: boolean;
  aiControlEnabled: boolean;
  apiKey?: string;
  anthropicApiKey?: string;
  geminiApiKey?: string;
  aiControlConsentAt?: string;
  /** @deprecated use provider === 'embedded' */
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
  const [activeSubTab, setActiveSubTab] = useState<'browser' | 'agent'>('browser');
  const [browsers, setBrowsers] = useState<any[]>([]);
  const [selectedBrowser, setSelectedBrowser] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string>('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelsError, setModelsError] = useState<string>('');
  const [showBookmarksBar, setShowBookmarksBar] = useState<boolean>(() => BookmarkManager.isBarVisibleSync());
  const [visionStatus, setVisionStatus] = useState<'installed' | 'missing' | 'partial'>('missing');
  const [visionProgress, setVisionProgress] = useState<number>(0);
  const [isDownloadingVision, setIsDownloadingVision] = useState(false);
  const [layaStatus, setLayaStatus] = useState<string>('unavailable');
  const [layaProgress, setLayaProgress] = useState<{ file?: string; received?: number; total?: number }>({});

  // Monitorar status do modelo de visão embarcado
  useEffect(() => {
    const api = (window as any).electronBrowser;
    if (!api?.getEmbeddedModelStatus) return;

    api.getEmbeddedModelStatus('qwen3-vl-2b').then((res: any) => {
      if (res?.available && res?.status) {
        setVisionStatus(res.status);
      }
    });

    if (api?.onEmbeddedModelProgress) {
      const unsub = api.onEmbeddedModelProgress((progress: any) => {
        if (progress?.percentage !== undefined) {
          setVisionProgress(progress.percentage);
          if (progress.status === 'downloading') {
            setIsDownloadingVision(true);
          } else if (progress.status === 'completed') {
            setIsDownloadingVision(false);
            setVisionStatus('installed');
          } else if (progress.status === 'error') {
            setIsDownloadingVision(false);
          }
        }
      });
      return () => unsub();
    }
  }, []);

  useEffect(() => {
    const api = (window as any).electronBrowser;
    if (!api?.getLayaStatus) return;
    let disposed = false;
    const refresh = () => api.getLayaStatus().then((result: any) => {
      if (!disposed) setLayaStatus(result?.state ?? 'unavailable');
    }).catch(() => { if (!disposed) setLayaStatus('error'); });
    void refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [settings.laya?.mode]);

  useEffect(() => {
    const api = (window as any).electronBrowser;
    if (!api?.onLayaProgress) return;
    return api.onLayaProgress((event: any) => {
      setLayaStatus(event.state ?? 'unavailable');
      if (event.received !== undefined) setLayaProgress({ file: event.file, received: event.received, total: event.total });
    });
  }, []);

  const updateLaya = (patch: Partial<NonNullable<SettingsState['laya']>>) => {
    const current = settings.laya ?? {
      mode: 'off' as const,
      checkpoint: 'laya-english',
      thresholds: { preExecution: 0.8, postObservation: 0.85, loopRecovery: 0.9 },
    };
    onSettingsChange({ ...settings, laya: { ...current, ...patch, thresholds: { ...current.thresholds, ...(patch.thresholds ?? {}) } } });
  };

  const prepareLaya = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.prepareLaya) return;
    setLayaStatus('downloading');
    try {
      const result = await api.prepareLaya();
      setLayaStatus(result?.state ?? (result?.success ? 'ready' : 'error'));
    } catch {
      setLayaStatus('error');
    }
  };

  const cancelLayaPreparation = async () => {
    await (window as any).electronBrowser?.cancelLayaPreparation?.();
    setLayaStatus('unavailable');
  };

  const unloadLaya = async () => {
    const result = await (window as any).electronBrowser?.unloadLaya?.();
    setLayaStatus(result?.state ?? 'unavailable');
  };

  const handleDownloadVisionModel = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.downloadEmbeddedModel || isDownloadingVision) return;
    setIsDownloadingVision(true);
    setVisionProgress(0);
    try {
      const res = await api.downloadEmbeddedModel('qwen3-vl-2b');
      if (res?.success) {
        setVisionStatus('installed');
      }
    } catch {
      // erro tratado via listener de progresso
    } finally {
      setIsDownloadingVision(false);
    }
  };

  useEffect(() => {
    const api = (window as any).electronBrowser;
    if (!api?.listProviderModels) return;

    let cancelled = false;
    let retryTimer: number | undefined;
    setAvailableModels([]);
    setModelsError('');
    const fetchModels = (attempt: number) => {
      api.listProviderModels(settings.provider).then((result: any) => {
        if (cancelled) return;
        if (result?.success && Array.isArray(result.models)) {
          setAvailableModels(result.models);
        } else if (attempt < 2) {
          // Settings (chave/provider) viajam ao main via WebSocket; este IPC
          // pode chegar antes. Retenta antes de mostrar erro.
          retryTimer = window.setTimeout(() => fetchModels(attempt + 1), 700);
        } else if (result?.error) {
          setModelsError(String(result.error));
        }
      });
    };
    const debounceTimer = window.setTimeout(() => fetchModels(0), 400);
    return () => {
      cancelled = true;
      window.clearTimeout(debounceTimer);
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [settings.provider, settings.apiKey, settings.anthropicApiKey, settings.geminiApiKey, settings.ollamaUrl]);

  // Cada provider tem seu próprio conjunto de modelos; ao trocar de provider,
  // salva a seleção atual e restaura a última seleção usada naquele provider
  // (evita ex.: modelos do Ollama vazando para o Gemini).
  const MODELS_BY_PROVIDER_KEY = 'ybytu-models-by-provider';
  const handleProviderChange = (value: string) => {
    const provider = value as SettingsState['provider'];
    let stored: Record<string, AgentModelConfig> = {};
    try {
      stored = JSON.parse(localStorage.getItem(MODELS_BY_PROVIDER_KEY) ?? '{}');
    } catch {
      stored = {};
    }
    stored[settings.provider] = settings.models;
    try {
      localStorage.setItem(MODELS_BY_PROVIDER_KEY, JSON.stringify(stored));
    } catch {
      // localStorage indisponível; segue sem memória por provider
    }
    const restored = stored[provider] ?? {
      controller: '',
      perception: '',
      action: '',
      planning: '',
    };
    onSettingsChange({
      ...settings,
      provider,
      useEmbeddedModels: provider === 'embedded',
      models: restored,
    });
  };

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

  const handleAddTestBookmarks = async () => {
    const testBookmarks = [
      { title: 'Google', url: 'https://www.google.com' },
      { title: 'GitHub', url: 'https://github.com' },
      { title: 'Stack Overflow', url: 'https://stackoverflow.com' },
      { title: 'MDN Web Docs', url: 'https://developer.mozilla.org' },
      { title: 'YouTube', url: 'https://www.youtube.com' },
    ];

    const count = await BookmarkManager.import(testBookmarks);
    setImportStatus(t('settings.import.testsAdded', { count }));
  };

  const handleImport = async () => {
    if (!selectedBrowser || !window.electronBrowser?.importBrowserData) return;

    setImporting(true);
    setImportStatus(t('settings.import.importing'));

    try {
      const result = await window.electronBrowser.importBrowserData(selectedBrowser);
      if (result.success) {
        const { bookmarks, historySummary } = result.data;

        // Save bookmarks using BookmarkManager
        const importedCount = await BookmarkManager.import(bookmarks);
        let statusText = '';

        if (importedCount > 0) {
          statusText = t('settings.import.success', {
            count: importedCount,
            skipped: bookmarks.length - importedCount,
          });
        } else {
          statusText = t('settings.import.none', { total: bookmarks.length });
        }

        if (historySummary) {
          statusText += ' ' + t('settings.import.historySummary', {
            added: historySummary.added,
            merged: historySummary.merged,
            ignored: historySummary.ignored,
            failed: historySummary.failed,
          });
        }

        setImportStatus(statusText);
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
      <div className="settings-panel__subtabs">
        <button
          type="button"
          className={`settings-panel__subtab ${activeSubTab === 'browser' ? 'settings-panel__subtab--active' : ''}`}
          onClick={() => setActiveSubTab('browser')}
        >
          Browser & Profiles
        </button>
        <button
          type="button"
          className={`settings-panel__subtab ${activeSubTab === 'agent' ? 'settings-panel__subtab--active' : ''}`}
          onClick={() => setActiveSubTab('agent')}
        >
          AI Agent & Models
        </button>
      </div>

      {activeSubTab === 'browser' ? (
        <BrowserSettingsSection />
      ) : (
        <>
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

      {/* Bookmarks Section */}
      <fieldset>
        <legend>{t('settings.bookmarks.title')}</legend>
        <label className="settings-panel__checkbox-label">
          <input
            type="checkbox"
            checked={showBookmarksBar}
            onChange={(e) => {
              const visible = e.target.checked;
              setShowBookmarksBar(visible);
              BookmarkManager.setBarVisible(visible);
            }}
          />
          <span>{t('settings.bookmarks.showBar')}</span>
        </label>
        <button
          type="button"
          onClick={handleAddTestBookmarks}
          style={{ marginBottom: '6px' }}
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
              type="button"
              onClick={handleImport}
              disabled={!selectedBrowser || importing}
              style={{ marginTop: '4px' }}
            >
              {importing ? t('settings.import.importing') : t('settings.import.button')}
            </button>
            {importStatus && (
              <p style={{ marginTop: '4px', fontSize: '0.78rem', color: importStatus.includes('Error') || importStatus.includes('Erro') ? '#e53e3e' : '#2e7d32' }}>
                {importStatus}
              </p>
            )}
          </>
        ) : (
          <p className="settings-panel__section-desc">{t('settings.import.noBrowser')}</p>
        )}
      </fieldset>

      <fieldset>
        <legend>{t('settings.provider.title')}</legend>
        <SelectInput
          options={[
            { value: 'ollama', label: t('settings.provider.ollama') },
            { value: 'anthropic', label: t('settings.provider.anthropic') },
            { value: 'gemini', label: t('settings.provider.gemini') },
            { value: 'embedded', label: t('settings.provider.embedded') },
          ]}
          value={settings.provider}
          onChange={handleProviderChange}
        />

        {settings.provider === 'ollama' && (
          <>
            <label>
              {t('settings.ollama.url')}
              <TextInput
                type="url"
                value={settings.ollamaUrl}
                onChange={(event) => handleOllamaUrlChange(event.target.value)}
                placeholder="http://localhost:11434"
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
          </>
        )}

        {settings.provider === 'anthropic' && (
          <label>
            {t('settings.provider.anthropicKey')}
            <TextInput
              type="password"
              value={settings.anthropicApiKey ?? ''}
              onChange={(event) => onSettingsChange({
                ...settings,
                anthropicApiKey: event.target.value.trim() || undefined,
              })}
              placeholder="sk-ant-..."
            />
          </label>
        )}

        {settings.provider === 'gemini' && (
          <label>
            {t('settings.provider.geminiKey')}
            <TextInput
              type="password"
              value={settings.geminiApiKey ?? ''}
              onChange={(event) => onSettingsChange({
                ...settings,
                geminiApiKey: event.target.value.trim() || undefined,
              })}
              placeholder="AIza..."
            />
          </label>
        )}

        {modelsError && (
          <p style={{ color: '#ff3b30', fontSize: '0.78rem', marginTop: '2px' }}>{modelsError}</p>
        )}
      </fieldset>

      <fieldset>
        <legend>{t('settings.vision.title')}</legend>
        <p className="settings-panel__section-desc">
          {t('settings.vision.description')}
        </p>
        <div className="settings-vision-card">
          <div>
            <span className="settings-vision-status-label">Status: </span>
            <span className={`settings-vision-badge settings-vision-badge--${isDownloadingVision ? 'downloading' : visionStatus}`}>
              {isDownloadingVision
                ? t('settings.vision.status.downloading')
                : visionStatus === 'installed'
                ? t('settings.vision.status.installed')
                : visionStatus === 'partial'
                ? t('settings.vision.status.partial')
                : t('settings.vision.status.missing')}
            </span>
          </div>
          {visionStatus !== 'installed' && (
            <button
              type="button"
              className="settings-vision-btn"
              onClick={handleDownloadVisionModel}
              disabled={isDownloadingVision}
            >
              {isDownloadingVision
                ? t('settings.vision.downloading', { percentage: visionProgress })
                : t('settings.vision.download')}
            </button>
          )}
        </div>
        {isDownloadingVision && (
          <div className="settings-vision-progress">
            <div className="settings-vision-progress-bar" style={{ width: `${visionProgress}%` }} />
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>{t('settings.models.title')}</legend>
        <p className="settings-panel__section-desc">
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
                value={settings.models[role as keyof AgentModelConfig] ?? ''}
                onChange={(model) => {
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
          <div className="settings-panel__note">
            {t('settings.models.note')}
          </div>
        )}
      </fieldset>
      <fieldset>
        <legend>Laya — decisões rápidas</legend>
        <p className="settings-panel__section-desc">
          Modelo local opcional para decisões tipadas. As instruções operacionais são sempre enviadas em inglês.
        </p>
        <label>
          Modo
          <SelectInput
            options={[
              { value: 'off', label: 'Desativado' },
              { value: 'shadow', label: 'Shadow (somente avaliação)' },
              { value: 'active', label: 'Ativo (opt-in)' },
            ]}
            value={settings.laya?.mode ?? 'off'}
            onChange={(mode) => updateLaya({ mode: mode as 'off' | 'shadow' | 'active' })}
          />
        </label>
        <div className="settings-panel__note">Checkpoint: {settings.laya?.checkpoint ?? 'laya-english'} · Status: {layaStatus}</div>
        {layaStatus === 'downloading' && layaProgress.total ? (
          <div className="settings-panel__note">
            Baixando {layaProgress.file ?? 'artefato'}: {Math.round((layaProgress.received ?? 0) / layaProgress.total * 100)}% ({Math.round((layaProgress.received ?? 0) / 1024 / 1024)} / {Math.round(layaProgress.total / 1024 / 1024)} MB)
          </div>
        ) : null}
        {settings.laya?.mode && settings.laya.mode !== 'off' && layaStatus !== 'ready' && (
          <button type="button" className="settings-vision-btn" onClick={prepareLaya} disabled={layaStatus === 'downloading' || layaStatus === 'loading'}>
            {layaStatus === 'downloading' ? 'Baixando…' : 'Preparar modelo local'}
          </button>
        )}
        {(layaStatus === 'downloading' || layaStatus === 'loading') && <button type="button" className="settings-vision-btn" onClick={cancelLayaPreparation}>Cancelar preparação</button>}
        {layaStatus === 'ready' && <button type="button" className="settings-vision-btn" onClick={unloadLaya}>Descarregar modelo</button>}
        <div className="settings-panel__note">Limiares: pré-execução {settings.laya?.thresholds.preExecution ?? 0.8} · pós-observação {settings.laya?.thresholds.postObservation ?? 0.85} · recuperação {settings.laya?.thresholds.loopRecovery ?? 0.9}</div>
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
        </>
      )}
    </section>
  );
};

export default SettingsPanel;
