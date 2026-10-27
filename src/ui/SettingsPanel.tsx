import React, { useState, useEffect, useCallback } from 'react';
import { BookmarkManager } from './BookmarkManager';
import type { Locale } from './i18n';
import type { ProfileMetadata } from '../profiles/schemas';
import { loadEmbeddedModelStatus } from './embedded_model_status';

export interface AgentModelConfig {
  controller: string;
  perception: string;
  action: string;
  planning: string;
}

export interface LayaSettings {
  mode: 'off' | 'shadow' | 'active';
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
  useEmbeddedModels?: boolean;
  allowRemoteScreenshotAnalysis?: boolean;
  language: Locale;
}

export interface SettingsPanelProps {
  settings: SettingsState;
  onSettingsChange: (settings: SettingsState) => void;
  onToggleAiControl: (enabled: boolean) => void;
  onToggleSimulateHuman: (enabled: boolean) => void;
  activeTab?: string;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  onSettingsChange,
  onToggleAiControl,
  onToggleSimulateHuman,
  activeTab = 'tab-ai-models',
}) => {
  const [browsers, setBrowsers] = useState<any[]>([]);
  const [selectedBrowser, setSelectedBrowser] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string>('');
  const [showBookmarksBar, setShowBookmarksBar] = useState<boolean>(() => BookmarkManager.isBarVisibleSync());
  const [profiles, setProfiles] = useState<ProfileMetadata[]>([]);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [tabPreferences, setTabPreferences] = useState({
    lastTabPolicy: 'new-tab' as 'new-tab' | 'close-window',
    openLinksInBackground: false,
    cycleByRecentlyUsed: false,
    overflowBehavior: 'scroll' as 'scroll' | 'search',
    maxRecentlyClosed: 50,
  });
  const [tabPreferencesError, setTabPreferencesError] = useState<string | null>(null);

  useEffect(() => {
    const api = (window as any).electronBrowser;
    api?.getBrowserSettings?.().then((result: any) => {
      if (result?.success && result.settings?.tabs) setTabPreferences((current: any) => ({ ...current, ...result.settings.tabs }));
    }).catch(() => {});
  }, []);

  const updateTabPreference = async (updates: Partial<typeof tabPreferences>) => {
    const next = { ...tabPreferences, ...updates };
    setTabPreferences(next);
    setTabPreferencesError(null);
    try {
      const api = (window as any).electronBrowser;
      const result = await api?.updateBrowserSettings?.({ tabs: next });
      if (!result?.success) throw new Error(result?.error || 'Não foi possível salvar a preferência.');
      await api?.updateTabPreferences?.(next);
    } catch (error: any) {
      setTabPreferencesError(error?.message || 'Não foi possível salvar a preferência.');
    }
  };

  // Load imported browsers
  useEffect(() => {
    const api = (window as any).electronBrowser;
    if (!api?.detectInstalledBrowsers) return;
    api.detectInstalledBrowsers().then((res: any) => {
      if (res?.success && res.browsers) {
        setBrowsers(res.browsers);
        if (res.browsers.length > 0) {
          setSelectedBrowser(res.browsers[0]);
        }
      }
    }).catch(() => { });
  }, []);

  // Load profiles list
  useEffect(() => {
    const api = (window as any).electronBrowser;
    if (!api?.listProfiles) return;
    api.listProfiles().then((res: any) => {
      if (res?.success && res.profiles) {
        setProfiles(res.profiles);
      }
    }).catch(() => { });
  }, []);

  const handleProviderChange = (newProvider: ModelProvider) => {
    onSettingsChange({
      ...settings,
      provider: newProvider,
      useEmbeddedModels: newProvider === 'embedded',
    });
  };

  const handleOllamaUrlChange = (newUrl: string) => {
    onSettingsChange({
      ...settings,
      ollamaUrl: newUrl,
    });
  };

  const handleModelRoleChange = (role: keyof AgentModelConfig, modelName: string) => {
    onSettingsChange({
      ...settings,
      models: {
        ...settings.models,
        [role]: modelName,
      },
    });
  };

  const [detectedModels, setDetectedModels] = useState<string[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(false);
  const [modelFetchError, setModelFetchError] = useState<string | null>(null);
  const [customModelMode, setCustomModelMode] = useState<Record<string, boolean>>({});

  const fetchAvailableModels = useCallback(async () => {
    const api = (window as any).electronBrowser;
    if (!api?.listProviderModels) return;
    setIsLoadingModels(true);
    setModelFetchError(null);
    try {
      const res = await api.listProviderModels(settings.provider);
      if (res?.success && Array.isArray(res.models)) {
        setDetectedModels(res.models);
      } else if (res?.error) {
        setModelFetchError(res.error);
      }
    } catch (err: any) {
      setModelFetchError(err?.message || 'Falha ao buscar modelos');
    } finally {
      setIsLoadingModels(false);
    }
  }, [settings.provider]);

  useEffect(() => {
    fetchAvailableModels();
  }, [fetchAvailableModels]);

  const [visualModelStatus, setVisualModelStatus] = useState<'ready' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error' | 'loading'>('loading');
  const [visualDownloadProgress, setVisualDownloadProgress] = useState<number | null>(null);
  const [isDownloadingVisual, setIsDownloadingVisual] = useState<boolean>(false);

  const [reasoningModelStatus, setReasoningModelStatus] = useState<'ready' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error' | 'loading'>('loading');
  const [reasoningDownloadProgress, setReasoningDownloadProgress] = useState<number | null>(null);
  const [isDownloadingReasoning, setIsDownloadingReasoning] = useState<boolean>(false);
  const [sidecarUnavailable, setSidecarUnavailable] = useState(false);

  // Load visual & reasoning model status and progress listener
  useEffect(() => {
    const api = (window as any).electronBrowser;
    let disposed = false;
    const checkingModels = new Set<string>();
    const applyModelStatus = (
      modelId: 'showui-2b' | 'qwen2.5-0.5b',
      result: any,
    ) => {
      if (disposed) return;
      const setStatus = modelId === 'showui-2b' ? setVisualModelStatus : setReasoningModelStatus;
      const setProgress = modelId === 'showui-2b' ? setVisualDownloadProgress : setReasoningDownloadProgress;
      const setDownloading = modelId === 'showui-2b' ? setIsDownloadingVisual : setIsDownloadingReasoning;
      if (result?.status) setStatus(result.status === 'installed' ? 'ready' : result.status);
      setDownloading(result?.status === 'downloading');
      if (result?.progress) {
        const pct = result.progress.percentage ?? result.progress.percent;
        if (pct !== undefined) setProgress(Math.round(pct));
      }
    };
    const refreshModelStatus = (modelId: 'showui-2b' | 'qwen2.5-0.5b') => {
      if (disposed || checkingModels.has(modelId)) return;
      checkingModels.add(modelId);
      void loadEmbeddedModelStatus(api, modelId, { shouldContinue: () => !disposed })
        .then(result => applyModelStatus(modelId, result))
        .catch(() => applyModelStatus(modelId, { status: 'error' }))
        .finally(() => checkingModels.delete(modelId));
    };
    const updateSidecarAvailability = (status: any) => {
      if (disposed) return;
      const unavailable = !status || ['error', 'stopped', 'stopping'].includes(status.state);
      setSidecarUnavailable(unavailable);
      if (unavailable) {
        setVisualModelStatus('error');
        setReasoningModelStatus('error');
        setIsDownloadingVisual(false);
        setIsDownloadingReasoning(false);
      } else if (status.state === 'ready') {
        refreshModelStatus('showui-2b');
        refreshModelStatus('qwen2.5-0.5b');
      } else {
        setVisualModelStatus('loading');
        setReasoningModelStatus('loading');
        setIsDownloadingVisual(false);
        setIsDownloadingReasoning(false);
      }
    };
    if (!api?.getRustSidecarStatus || !api?.getEmbeddedModelStatus) {
      updateSidecarAvailability(null);
      return;
    }

    const unsubscribeSidecar = api.onRustSidecarStatus?.(updateSidecarAvailability);
    api.getRustSidecarStatus().then(updateSidecarAvailability).catch(() => updateSidecarAvailability(null));
    refreshModelStatus('showui-2b');
    refreshModelStatus('qwen2.5-0.5b');

    const unsub = api.onEmbeddedModelProgress?.((data: any) => {
      const pct = data?.percentage ?? data?.percent;
      const modelId = data?.modelId || 'showui-2b';
      if (modelId === 'qwen2.5-0.5b') {
        if (pct !== undefined) {
          setReasoningDownloadProgress(Math.round(pct));
          if (data.status === 'downloading' || pct < 100) {
            setReasoningModelStatus('downloading');
            setIsDownloadingReasoning(true);
          }
          if (data.status === 'error') {
            setReasoningModelStatus('error');
            setIsDownloadingReasoning(false);
          }
        }
      } else {
        if (pct !== undefined) {
          setVisualDownloadProgress(Math.round(pct));
          if (data.status === 'downloading' || pct < 100) {
            setVisualModelStatus('downloading');
            setIsDownloadingVisual(true);
          }
          if (data.status === 'error') {
            setVisualModelStatus('error');
            setIsDownloadingVisual(false);
          }
        }
      }
    });
    return () => {
      disposed = true;
      unsub?.();
      unsubscribeSidecar?.();
    };
  }, []);

  const handleDownloadVisualModel = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.downloadEmbeddedModel || isDownloadingVisual) return;
    setIsDownloadingVisual(true);
    setVisualModelStatus('downloading');
    setVisualDownloadProgress(0);
    try {
      const res = await api.downloadEmbeddedModel('showui-2b');
      if (res?.success) {
        const status = await api.getEmbeddedModelStatus('showui-2b');
        setVisualModelStatus(status?.status === 'installed' ? 'ready' : status?.status ?? 'error');
      } else {
        setVisualModelStatus(res?.status === 'partial' ? 'partial' : 'error');
      }
    } catch {
      setVisualModelStatus('error');
    } finally {
      setIsDownloadingVisual(false);
    }
  };

  const handleDownloadReasoningModel = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.downloadEmbeddedModel || isDownloadingReasoning) return;
    setIsDownloadingReasoning(true);
    setReasoningModelStatus('downloading');
    setReasoningDownloadProgress(0);
    try {
      const res = await api.downloadEmbeddedModel('qwen2.5-0.5b');
      if (res?.success) {
        const status = await api.getEmbeddedModelStatus('qwen2.5-0.5b');
        setReasoningModelStatus(status?.status === 'installed' ? 'ready' : status?.status ?? 'error');
      } else {
        setReasoningModelStatus(res?.status === 'partial' ? 'partial' : 'error');
      }
    } catch {
      setReasoningModelStatus('error');
    } finally {
      setIsDownloadingReasoning(false);
    }
  };

  const handleCancelModelDownload = async (modelId: 'showui-2b' | 'qwen2.5-0.5b') => {
    const api = (window as any).electronBrowser;
    if (!api?.cancelEmbeddedModelDownload) return;
    try {
      const res = await api.cancelEmbeddedModelDownload(modelId);
      const status = res?.status === 'partial' ? 'partial'
        : res?.status === 'installed' ? 'ready'
          : res?.status === 'downloading' ? 'downloading' : 'missing';
      if (modelId === 'showui-2b') {
        setVisualModelStatus(status);
        setIsDownloadingVisual(status === 'downloading');
      } else {
        setReasoningModelStatus(status);
        setIsDownloadingReasoning(status === 'downloading');
      }
    } catch {
      // The download request will surface any cancellation failure in its result.
    }
  };

  const handleCheckVisualStatus = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.getEmbeddedModelStatus) return;
    try {
      const res = await api.getEmbeddedModelStatus('showui-2b');
      if (res?.status) {
        setVisualModelStatus(res.status === 'installed' ? 'ready' : res.status);
      }
    } catch {
      setVisualModelStatus('missing');
    }
  };

  const handleCheckReasoningStatus = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.getEmbeddedModelStatus) return;
    try {
      const res = await api.getEmbeddedModelStatus('qwen2.5-0.5b');
      if (res?.status) {
        setReasoningModelStatus(res.status === 'installed' ? 'ready' : res.status);
      }
    } catch {
      setReasoningModelStatus('missing');
    }
  };

  const handleImport = async () => {
    if (!selectedBrowser || importing) return;
    const api = (window as any).electronBrowser;
    if (!api?.importFromBrowser) return;

    setImporting(true);
    setImportStatus('Importando dados...');
    try {
      const res = await api.importFromBrowser(selectedBrowser.browser, selectedBrowser.userDataDir, {
        bookmarks: true,
        history: true,
      });
      if (res?.success) {
        setImportStatus(`✓ ${res.bookmarksImported || 0} favoritos importados com sucesso!`);
      } else {
        setImportStatus(`Erro: ${res?.error || 'Falha ao importar'}`);
      }
    } catch (e: any) {
      setImportStatus(`Erro: ${e.message}`);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', width: '100%' }}>
      {/* ========================================================= */}
      {/* PANE 1: Agente Oyvyo & Modelos IA                         */}
      {/* ========================================================= */}
      {activeTab === 'tab-ai-models' && (
        <>
          <div className="settings-section-head">
            <h2>Agente Oyvyo & Modelos de IA</h2>
            <p>Configure provedores neurais, orquestração por papéis e limites do Decision Gate.</p>
          </div>

          {/* Provedor Primário */}
          <div className="settings-card">
            <div className="settings-card-title">
              <span>Provedor de Inteligência Artificial</span>
              <span className={`status-badge ${settings.provider === 'ollama' ? 'online' : 'info'}`}>
                {settings.provider === 'ollama' ? 'Ollama Conectado' : settings.provider.toUpperCase()}
              </span>
            </div>
            <p className="settings-card-desc">Selecione o motor neural padrão para raciocínio multimodal e ações agênticas no navegador.</p>

            <div className="segmented-control">
              <button
                type="button"
                className={`segmented-btn ${settings.provider === 'ollama' ? 'active' : ''}`}
                onClick={() => handleProviderChange('ollama')}
              >
                Ollama (Local)
              </button>
              <button
                type="button"
                className={`segmented-btn ${settings.provider === 'anthropic' ? 'active' : ''}`}
                onClick={() => handleProviderChange('anthropic')}
              >
                Anthropic (Claude)
              </button>
              <button
                type="button"
                className={`segmented-btn ${settings.provider === 'gemini' ? 'active' : ''}`}
                onClick={() => handleProviderChange('gemini')}
              >
                Google Gemini
              </button>
              <button
                type="button"
                className={`segmented-btn ${settings.provider === 'embedded' ? 'active' : ''}`}
                onClick={() => handleProviderChange('embedded')}
              >
                Embarcado (ONNX)
              </button>
            </div>

            {settings.provider === 'ollama' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div className="form-group">
                  <label className="form-label">
                    <span>URL do Endpoint Ollama</span>
                    <span style={{ fontWeight: 400, color: 'var(--muted)' }}>Porta padrão 11434</span>
                  </label>
                  <input
                    type="url"
                    className="form-input"
                    value={settings.ollamaUrl}
                    onChange={(e) => handleOllamaUrlChange(e.target.value)}
                    placeholder="http://localhost:11434"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Chave API (obrigatória para Ollama Cloud; opcional no servidor local)</label>
                  <input
                    type="password"
                    className="form-input"
                    value={settings.apiKey ?? ''}
                    onChange={(e) => onSettingsChange({ ...settings, apiKey: e.target.value.trim() || undefined })}
                    placeholder="sk-local-... (deixe em branco se padrão)"
                  />
                </div>
              </div>
            )}

            {settings.provider === 'anthropic' && (
              <div className="form-group">
                <label className="form-label">Chave de API Anthropic</label>
                <input
                  type="password"
                  className="form-input"
                  value={settings.anthropicApiKey ?? ''}
                  onChange={(e) => onSettingsChange({ ...settings, anthropicApiKey: e.target.value.trim() || undefined })}
                  placeholder="sk-ant-..."
                />
              </div>
            )}

            {settings.provider === 'gemini' && (
              <div className="form-group">
                <label className="form-label">Chave de API Google Gemini</label>
                <input
                  type="password"
                  className="form-input"
                  value={settings.geminiApiKey ?? ''}
                  onChange={(e) => onSettingsChange({ ...settings, geminiApiKey: e.target.value.trim() || undefined })}
                  placeholder="AIza..."
                />
              </div>
            )}

            {settings.provider !== 'embedded' && (
              <label className="form-group" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 14 }}>
                <input
                  type="checkbox"
                  checked={settings.allowRemoteScreenshotAnalysis ?? false}
                  onChange={(event) => onSettingsChange({ ...settings, allowRemoteScreenshotAnalysis: event.target.checked })}
                />
                <span>
                  <strong>Permitir análise remota de screenshots</strong>
                  <span style={{ display: 'block', color: 'var(--muted)', fontSize: 12 }}>
                    Desligado por padrão. Quando ativado, imagens da página podem ser enviadas ao provider configurado para análise visual.
                  </span>
                </span>
              </label>
            )}
          </div>

          {/* Roteamento de Modelos por Papel */}
          <div className="settings-card">
            <div className="settings-card-title">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Roteamento de Modelos por Papel</span>
                <span className={`status-badge ${detectedModels.length > 0 ? 'online' : isLoadingModels ? 'info' : 'warning'}`}>
                  {isLoadingModels
                    ? 'Detectando modelos...'
                    : detectedModels.length > 0
                      ? `${detectedModels.length} modelos detectados`
                      : 'Nenhum modelo detectado'}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={fetchAvailableModels}
                disabled={isLoadingModels}
                title="Detectar modelos disponíveis no Ollama / Provedor"
              >
                {isLoadingModels ? 'Detectando...' : 'Atualizar Modelos'}
              </button>
            </div>
            <p className="settings-card-desc">Especialize qual modelo executa cada responsabilidade crítica no ciclo agêntico.</p>

            {modelFetchError && (
              <div style={{ fontSize: 12, color: 'var(--danger)', padding: '6px 10px', background: 'rgba(239, 68, 68, 0.08)', borderRadius: 6, marginBottom: 8 }}>
                {modelFetchError}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              {(
                [
                  { key: 'controller', label: '1. Controller (Orquestrador / Chat)' },
                  { key: 'perception', label: '2. Perception (Visão & DOM)' },
                  { key: 'action', label: '3. Action (Execução de Interações)' },
                  { key: 'planning', label: '4. Planning (Decomposição)' },
                ] as const
              ).map(({ key, label }) => {
                const currentValue = settings.models[key] || '';
                const isCustom = customModelMode[key];
                const hasOptions = detectedModels.length > 0;

                return (
                  <div className="form-group" key={key}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <label className="form-label" style={{ margin: 0 }}>{label}</label>
                      {hasOptions && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ fontSize: 10, padding: '1px 6px', height: '20px' }}
                          onClick={() => setCustomModelMode((prev) => ({ ...prev, [key]: !prev[key] }))}
                        >
                          {isCustom ? 'Selecionar na lista' : 'Digitar nome'}
                        </button>
                      )}
                    </div>
                    {hasOptions && !isCustom ? (
                      <select
                        className="form-input"
                        value={currentValue}
                        onChange={(e) => {
                          if (e.target.value === '__custom__') {
                            setCustomModelMode((prev) => ({ ...prev, [key]: true }));
                          } else {
                            handleModelRoleChange(key, e.target.value);
                          }
                        }}
                      >
                        {currentValue && !detectedModels.includes(currentValue) && (
                          <option value={currentValue}>{currentValue} (Atual)</option>
                        )}
                        {detectedModels.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                        <option value="__custom__">+ Outro modelo personalizado...</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        className="form-input"
                        value={currentValue}
                        onChange={(e) => handleModelRoleChange(key, e.target.value)}
                        placeholder="ex: gemma, llama3.2, deepseek-r1"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Gestão do Modelo Visual & Percepção Multimodal */}
          <div className="settings-card">
            <div className="settings-card-title">
              <span>Percepção Visual & OCR (Scout Multimodal)</span>
              <span className={`status-badge ${visualModelStatus === 'ready' ? 'online' : visualModelStatus === 'downloading' || visualModelStatus === 'verifying' ? 'info' : visualModelStatus === 'partial' ? 'warning' : 'warning'}`}>
                {sidecarUnavailable
                  ? 'Runtime indisponível'
                  : visualModelStatus === 'error'
                    ? 'Falha ao verificar'
                  : visualModelStatus === 'ready'
                  ? 'Pronto'
                  : visualModelStatus === 'downloading'
                    ? `Baixando (${visualDownloadProgress || 0}%)`
                    : visualModelStatus === 'verifying'
                      ? 'Validando integridade...'
                    : visualModelStatus === 'partial'
                      ? 'Download Incompleto'
                      : visualModelStatus === 'loading'
                        ? 'Verificando...'
                        : 'Não Instalado'}
              </span>
            </div>
            <p className="settings-card-desc">
              Melhora a percepção visual de sites complexos, imagens e elementos não textuais. Requer cerca de 2,28 GiB para ShowUI-2B e seu projetor visual.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: 'rgba(255, 255, 255, 0.7)', borderRadius: 10, border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleDownloadVisualModel}
                    disabled={isDownloadingVisual || sidecarUnavailable || visualModelStatus === 'loading' || visualModelStatus === 'verifying'}
                  >
                    {visualModelStatus === 'loading' ? 'Verificando runtime...' : visualModelStatus === 'verifying' ? 'Validando integridade...' : visualModelStatus === 'ready' ? 'Reinstalar Modelo' : visualModelStatus === 'partial' ? 'Completar Download' : isDownloadingVisual ? 'Baixando...' : 'Baixar Modelo Visual'}
                  </button>
                  {isDownloadingVisual && <button type="button" className="btn btn-secondary" onClick={() => void handleCancelModelDownload('showui-2b')}>Cancelar</button>}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleCheckVisualStatus}
                    title="Verificar arquivos no disco"
                  >
                    Verificar
                  </button>
                </div>
              </div>

              {visualModelStatus === 'downloading' && visualDownloadProgress !== null && (
                <div style={{ width: '100%', background: 'rgba(0,0,0,0.06)', borderRadius: 8, overflow: 'hidden', height: 8 }}>
                  <div
                    style={{
                      width: `${visualDownloadProgress}%`,
                      height: '100%',
                      background: 'var(--accent)',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Gestão do Modelo de Raciocínio Local (Qwen2.5 0.5B) */}
          <div className="settings-card">
            <div className="settings-card-title">
              <span>Raciocínio Local & Decisão Rápida (Fast Decision)</span>
              <span className={`status-badge ${reasoningModelStatus === 'ready' ? 'online' : reasoningModelStatus === 'downloading' || reasoningModelStatus === 'verifying' ? 'info' : reasoningModelStatus === 'partial' ? 'warning' : 'warning'}`}>
                {sidecarUnavailable
                  ? 'Runtime indisponível'
                  : reasoningModelStatus === 'error'
                    ? 'Falha ao verificar'
                  : reasoningModelStatus === 'ready'
                  ? 'Pronto'
                  : reasoningModelStatus === 'downloading'
                    ? `Baixando (${reasoningDownloadProgress || 0}%)`
                    : reasoningModelStatus === 'verifying'
                      ? 'Validando integridade...'
                    : reasoningModelStatus === 'partial'
                      ? 'Download Incompleto'
                      : reasoningModelStatus === 'loading'
                        ? 'Verificando...'
                        : 'Não Instalado'}
              </span>
            </div>
            <p className="settings-card-desc">
              Modelo ultraleve e veloz para decomposição ágil de passos, validação de inputs e raciocínio de reflexão local sem latência de nuvem.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: 'rgba(255, 255, 255, 0.7)', borderRadius: 10, border: '1px solid var(--border)' }}>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Tamanho: ~469 MiB • Raciocínio local embarcado de alta velocidade</div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleDownloadReasoningModel}
                    disabled={isDownloadingReasoning || sidecarUnavailable || reasoningModelStatus === 'loading' || reasoningModelStatus === 'verifying'}
                  >
                    {reasoningModelStatus === 'loading' ? 'Verificando runtime...' : reasoningModelStatus === 'verifying' ? 'Validando integridade...' : reasoningModelStatus === 'ready' ? 'Reinstalar Modelo' : reasoningModelStatus === 'partial' ? 'Completar Download' : isDownloadingReasoning ? 'Baixando...' : 'Baixar Modelo de Raciocínio'}
                  </button>
                  {isDownloadingReasoning && <button type="button" className="btn btn-secondary" onClick={() => void handleCancelModelDownload('qwen2.5-0.5b')}>Cancelar</button>}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleCheckReasoningStatus}
                    title="Verificar arquivos no disco"
                  >
                    Verificar
                  </button>
                </div>
              </div>

              {reasoningModelStatus === 'downloading' && reasoningDownloadProgress !== null && (
                <div style={{ width: '100%', background: 'rgba(0,0,0,0.06)', borderRadius: 8, overflow: 'hidden', height: 8 }}>
                  <div
                    style={{
                      width: `${reasoningDownloadProgress}%`,
                      height: '100%',
                      background: 'var(--accent)',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Toggles de Simulação e Controle */}
          <div className="settings-card">
            <div className="settings-card-title">Parâmetros de Automação & Segurança</div>

            <div className="toggle-row">
              <div className="toggle-info">
                <div className="toggle-title">Simular Comportamento Humano</div>
                <div className="toggle-desc">Aplica curvas Bézier de aceleração de cursor e intervalos naturais de digitação.</div>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={settings.simulateHuman}
                  onChange={(e) => onToggleSimulateHuman(e.target.checked)}
                />
                <span className="slider" />
              </label>
            </div>

            <div className="toggle-row" style={{ borderTop: '1px solid var(--border-soft)', paddingTop: '12px' }}>
              <div className="toggle-info">
                <div className="toggle-title">Controle do Sistema por IA (AI Control Mode)</div>
                <div className="toggle-desc">Permite que o agente controle o cursor e teclado do sistema operacional via robotjs.</div>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={settings.aiControlEnabled}
                  onChange={(e) => onToggleAiControl(e.target.checked)}
                />
                <span className="slider" />
              </label>
            </div>
          </div>
        </>
      )}

      {/* ========================================================= */}
      {/* PANE 2: Navegador & Geral                                 */}
      {/* ========================================================= */}
      {activeTab === 'tab-browser-general' && (
        <>
          <div className="settings-section-head">
            <h2>Navegador & Geral</h2>
            <p>Aparência da interface, idioma, favoritos e importação de outros navegadores.</p>
          </div>

          <div className="settings-card">
            <div className="settings-card-title">Aparência & Idioma</div>

            <div className="toggle-row">
              <div className="toggle-info">
                <div className="toggle-title">Exibir Barra de Favoritos</div>
                <div className="toggle-desc">Mantém a barra rápida de favoritos visível abaixo da Omnibox.</div>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={showBookmarksBar}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setShowBookmarksBar(next);
                    BookmarkManager.setBarVisible(next);
                  }}
                />
                <span className="slider" />
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginTop: '12px' }}>
              <div className="form-group">
                <label className="form-label">Idioma da Interface</label>
                <select
                  className="form-select"
                  value={settings.language}
                  onChange={(e) => onSettingsChange({ ...settings, language: e.target.value as Locale })}
                >
                  <option value="pt-BR">Português (Brasil)</option>
                  <option value="en">English (US)</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Zoom Padrão</label>
                <select
                  className="form-select"
                  value={zoomLevel}
                  onChange={(e) => setZoomLevel(parseInt(e.target.value, 10))}
                >
                  <option value={80}>80%</option>
                  <option value={90}>90%</option>
                  <option value={100}>100% (Padrão)</option>
                  <option value={110}>110%</option>
                  <option value={125}>125%</option>
                </select>
              </div>
            </div>
          </div>

          <div className="settings-card">
            <div className="settings-card-title">Abas e navegação</div>
            <p className="settings-card-desc">Escolha como novas abas, fechamento e alternância devem funcionar.</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div className="form-group">
                <label className="form-label">Ao fechar a última aba</label>
                <select className="form-select" value={tabPreferences.lastTabPolicy} onChange={(event) => void updateTabPreference({ lastTabPolicy: event.target.value as any })}>
                  <option value="new-tab">Abrir nova aba</option>
                  <option value="close-window">Fechar janela</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Abas fechadas mantidas</label>
                <input className="form-input" type="number" min={0} max={500} value={tabPreferences.maxRecentlyClosed} onChange={(event) => void updateTabPreference({ maxRecentlyClosed: Math.max(0, Math.min(500, Number(event.target.value) || 0)) })} />
              </div>
            </div>
            <div className="toggle-row">
              <div className="toggle-info"><div className="toggle-title">Abrir links em segundo plano</div><div className="toggle-desc">Mantém a aba atual e o destino CDP selecionados.</div></div>
              <label className="switch"><input type="checkbox" checked={tabPreferences.openLinksInBackground} onChange={(event) => void updateTabPreference({ openLinksInBackground: event.target.checked })} /><span className="slider" /></label>
            </div>
            <div className="toggle-row">
              <div className="toggle-info"><div className="toggle-title">Ctrl/Cmd+Tab por uso recente</div><div className="toggle-desc">Alterna usando a ordem MRU em vez da ordem visual.</div></div>
              <label className="switch"><input type="checkbox" checked={tabPreferences.cycleByRecentlyUsed} onChange={(event) => void updateTabPreference({ cycleByRecentlyUsed: event.target.checked })} /><span className="slider" /></label>
            </div>
            <div className="form-group" style={{ marginTop: 12 }}>
              <label className="form-label">Abas fora da largura disponível</label>
              <select className="form-select" value={tabPreferences.overflowBehavior} onChange={(event) => void updateTabPreference({ overflowBehavior: event.target.value as any })}>
                <option value="scroll">Rolar para alcançar</option>
                <option value="search">Abrir busca de abas</option>
              </select>
            </div>
            {tabPreferencesError && <div style={{ color: 'var(--danger)', fontSize: 12, marginTop: 8 }}>{tabPreferencesError}</div>}
          </div>

          {/* Importar dados */}
          <div className="settings-card">
            <div className="settings-card-title">
              <span>Importar Favoritos e Histórico</span>
              <span className="status-badge info">Migração Automática</span>
            </div>
            <p className="settings-card-desc">Importe dados de navegação de navegadores instalados no macOS.</p>

            {browsers.length > 0 ? (
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <select
                  className="form-select"
                  style={{ flex: 1 }}
                  value={selectedBrowser ? browsers.findIndex((b) => b === selectedBrowser) : 0}
                  onChange={(e) => setSelectedBrowser(browsers[parseInt(e.target.value, 10)])}
                >
                  {browsers.map((b, i) => (
                    <option key={i} value={i}>
                      {b.browser} ({b.profileName})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleImport}
                  disabled={importing}
                >
                  {importing ? 'Importando...' : 'Importar'}
                </button>
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>Nenhum navegador externo detectado automaticamente.</div>
            )}
            {importStatus && (
              <div style={{ fontSize: 12, color: importStatus.includes('Erro') ? 'var(--danger)' : 'var(--success)' }}>
                {importStatus}
              </div>
            )}
          </div>
        </>
      )}

      {/* ========================================================= */}
      {/* PANE 3: Mecanismos de Busca                               */}
      {/* ========================================================= */}
      {activeTab === 'tab-search-engines' && (
        <>
          <div className="settings-section-head">
            <h2>Mecanismos de Busca</h2>
            <p>Defina o motor padrão para a Omnibox e atalhos rápidos com expansão de parâmetros.</p>
          </div>

          <div className="settings-card">
            <div className="settings-card-title">Mecanismo de Busca Padrão</div>
            <select className="form-select" defaultValue="google">
              <option value="google">Google (https://www.google.com/search?q=&#123;searchTerms&#125;)</option>
              <option value="duckduckgo">DuckDuckGo — Privacidade Máxima</option>
              <option value="kagi">Kagi — Busca Paga</option>
              <option value="bing">Microsoft Bing</option>
            </select>
          </div>

          <div className="settings-card">
            <div className="settings-card-title">Atalhos de Busca Agênticos</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255, 255, 255, 0.7)', borderRadius: 10 }}>
                <div><strong>@arxiv</strong> — Repositório de Pesquisas Científicas</div>
                <kbd style={{ fontFamily: 'var(--font-mono)', fontSize: 11, background: 'rgba(0,0,0,0.06)', padding: '2px 6px', borderRadius: 4 }}>arxiv.org</kbd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255, 255, 255, 0.7)', borderRadius: 10 }}>
                <div><strong>@gh</strong> — Repositórios & Código no GitHub</div>
                <kbd style={{ fontFamily: 'var(--font-mono)', fontSize: 11, background: 'rgba(0,0,0,0.06)', padding: '2px 6px', borderRadius: 4 }}>github.com</kbd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255, 255, 255, 0.7)', borderRadius: 10 }}>
                <div><strong>@hf</strong> — Modelos & Datasets no Hugging Face</div>
                <kbd style={{ fontFamily: 'var(--font-mono)', fontSize: 11, background: 'rgba(0,0,0,0.06)', padding: '2px 6px', borderRadius: 4 }}>huggingface.co</kbd>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ========================================================= */}
      {/* PANE 4: Downloads                                         */}
      {/* ========================================================= */}
      {activeTab === 'tab-downloads' && (
        <>
          <div className="settings-section-head">
            <h2>Downloads & Arquivos</h2>
            <p>Gerencie a pasta de armazenamento e verificações de segurança.</p>
          </div>

          <div className="settings-card">
            <div className="settings-card-title">Diretório de Downloads</div>
            <input type="text" className="form-input" readOnly value="~/Downloads" />

            <div className="toggle-row" style={{ marginTop: '12px' }}>
              <div className="toggle-info">
                <div className="toggle-title">Sempre perguntar onde salvar arquivos</div>
                <div className="toggle-desc">Abre a caixa de diálogo do sistema operacional antes de cada download.</div>
              </div>
              <label className="switch">
                <input type="checkbox" defaultChecked />
                <span className="slider" />
              </label>
            </div>
          </div>
        </>
      )}

      {/* ========================================================= */}
      {/* PANE 5: Perfis & Espaços                                  */}
      {/* ========================================================= */}
      {activeTab === 'tab-profiles-spaces' && (
        <>
          <div className="settings-section-head">
            <h2>Perfis & Espaços de Trabalho</h2>
            <p>Múltiplos contextos de navegação com partições isoladas de cookies e sessões.</p>
          </div>

          <div className="settings-card">
            <div className="settings-card-title">Perfis Ativos</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {profiles.length > 0 ? (
                profiles.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      background: 'rgba(255, 255, 255, 0.8)',
                      borderRadius: 10,
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div className="avatar-circle">{p.name.charAt(0).toUpperCase()}</div>
                      <div>
                        <strong>{p.name}</strong>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>ID: {p.id}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => (window as any).electronBrowser?.switchProfile?.(p.id)}
                    >
                      Alternar
                    </button>
                  </div>
                ))
              ) : (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>Carregando perfis...</div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ========================================================= */}
      {/* PANE 6: Segurança & Decision Gate                         */}
      {/* ========================================================= */}
      {activeTab === 'tab-security-privacy' && (
        <>
          <div className="settings-section-head">
            <h2>Segurança & Decision Gate</h2>
            <p>Controle estrito de permissões, interceptação humana obrigatória e proteção de privacidade.</p>
          </div>

          <div className="settings-card">
            <div className="settings-card-title">Políticas Obrigatórias do Decision Gate</div>
            <p className="settings-card-desc">Operações que JAMAIS podem ser executadas autonomamente sem aprovação explícita do usuário.</p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' }}>
                <input type="checkbox" checked disabled />
                <span>Envio de formulários com dados de pagamento ou cartão de crédito</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' }}>
                <input type="checkbox" checked disabled />
                <span>Submissão de credenciais (usuário e senhas salvas)</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' }}>
                <input type="checkbox" checked disabled />
                <span>Download de arquivos binários (.exe, .dmg, .pkg, .sh)</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' }}>
                <input type="checkbox" checked disabled />
                <span>Navegação fora do domínio original da sessão</span>
              </label>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default SettingsPanel;
