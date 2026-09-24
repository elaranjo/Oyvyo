import React, { useState, useEffect } from 'react';
import { BookmarkManager } from './BookmarkManager';
import type { Locale } from './i18n';
import { useTranslation } from './i18n';
import type { ProfileMetadata } from '../profiles/schemas';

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
  useEmbeddedModels?: boolean;
  language: Locale;
}

export interface SettingsPanelProps {
  settings: SettingsState;
  onSettingsChange: (settings: SettingsState) => void;
  onToggleAiControl: (enabled: boolean) => void;
  onToggleSimulateHuman: (enabled: boolean) => void;
  onToggleEmbeddedModels?: (enabled: boolean) => void;
  activeTab?: string;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  onSettingsChange,
  onToggleAiControl,
  onToggleSimulateHuman,
  onToggleEmbeddedModels,
  activeTab = 'tab-ai-models',
}) => {
  const { t } = useTranslation();
  const [browsers, setBrowsers] = useState<any[]>([]);
  const [selectedBrowser, setSelectedBrowser] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<string>('');
  const [showBookmarksBar, setShowBookmarksBar] = useState<boolean>(() => BookmarkManager.isBarVisibleSync());
  const [profiles, setProfiles] = useState<ProfileMetadata[]>([]);
  const [zoomLevel, setZoomLevel] = useState<number>(100);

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

  const [layaLifecycleStatus, setLayaLifecycleStatus] = useState<string>('idle');

  // Load Laya lifecycle status if available
  useEffect(() => {
    const api = (window as any).electronBrowser;
    if (!api?.getLayaStatus) return;
    api.getLayaStatus().then((res: any) => {
      if (res?.status) setLayaLifecycleStatus(res.status);
    }).catch(() => { });
  }, []);

  const handlePrepareLaya = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.prepareLaya) return;
    setLayaLifecycleStatus('preparing');
    try {
      await api.prepareLaya(settings.laya?.checkpoint || 'laya-english');
      setLayaLifecycleStatus('ready');
    } catch {
      setLayaLifecycleStatus('error');
    }
  };

  const handleCancelLaya = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.cancelLayaPreparation) return;
    await api.cancelLayaPreparation();
    setLayaLifecycleStatus('cancelled');
  };

  const handleUnloadLaya = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.unloadLaya) return;
    await api.unloadLaya();
    setLayaLifecycleStatus('unloaded');
  };

  const [visualModelStatus, setVisualModelStatus] = useState<'ready' | 'missing' | 'downloading' | 'error' | 'loading'>('loading');
  const [visualDownloadProgress, setVisualDownloadProgress] = useState<number | null>(null);
  const [isDownloadingVisual, setIsDownloadingVisual] = useState<boolean>(false);

  // Load visual model status and progress listener
  useEffect(() => {
    const api = (window as any).electronBrowser;
    if (!api?.getEmbeddedModelStatus) return;

    api.getEmbeddedModelStatus('qwen3-vl-2b').then((res: any) => {
      if (res?.status) {
        setVisualModelStatus(res.status === 'installed' ? 'ready' : res.status);
      }
      if (res?.progress) {
        const pct = res.progress.percentage ?? res.progress.percent;
        if (pct !== undefined) {
          setVisualDownloadProgress(Math.round(pct));
          if (res.progress.status === 'downloading') {
            setVisualModelStatus('downloading');
            setIsDownloadingVisual(true);
          }
        }
      }
    }).catch(() => {
      setVisualModelStatus('missing');
    });

    const unsub = api.onEmbeddedModelProgress?.((data: any) => {
      const pct = data?.percentage ?? data?.percent;
      if (pct !== undefined) {
        setVisualDownloadProgress(Math.round(pct));
        if (data.status === 'downloading' || pct < 100) {
          setVisualModelStatus('downloading');
          setIsDownloadingVisual(true);
        }
        if (data.status === 'completed' || pct >= 100) {
          setVisualModelStatus('ready');
          setIsDownloadingVisual(false);
        } else if (data.status === 'error') {
          setVisualModelStatus('error');
          setIsDownloadingVisual(false);
        }
      }
    });
    return () => {
      unsub?.();
    };
  }, []);

  const handleDownloadVisualModel = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.downloadEmbeddedModel || isDownloadingVisual) return;
    setIsDownloadingVisual(true);
    setVisualModelStatus('downloading');
    setVisualDownloadProgress(0);
    try {
      const res = await api.downloadEmbeddedModel('qwen3-vl-2b');
      if (res?.success) {
        setVisualModelStatus('ready');
      } else {
        setVisualModelStatus('error');
      }
    } catch {
      setVisualModelStatus('error');
    } finally {
      setIsDownloadingVisual(false);
    }
  };

  const handleCheckVisualStatus = async () => {
    const api = (window as any).electronBrowser;
    if (!api?.getEmbeddedModelStatus) return;
    try {
      const res = await api.getEmbeddedModelStatus('qwen3-vl-2b');
      if (res?.status) setVisualModelStatus(res.status);
    } catch {
      setVisualModelStatus('missing');
    }
  };

  const handleResetDecisionGateDefaults = () => {
    onSettingsChange({
      ...settings,
      laya: {
        mode: 'active',
        checkpoint: 'laya-english',
        thresholds: {
          preExecution: 0.80,
          postObservation: 0.85,
          loopRecovery: 0.90,
        },
      },
    });
  };

  const handleLayaModeChange = (mode: LayaMode) => {
    const current = settings.laya ?? {
      mode: 'active' as const,
      checkpoint: 'laya-english',
      thresholds: { preExecution: 0.8, postObservation: 0.85, loopRecovery: 0.9 },
    };
    onSettingsChange({
      ...settings,
      laya: {
        ...current,
        mode,
      },
    });
  };

  const updateThreshold = (field: 'preExecution' | 'postObservation' | 'loopRecovery', val: number) => {
    const current = settings.laya ?? {
      mode: 'active' as const,
      checkpoint: 'laya-english',
      thresholds: { preExecution: 0.8, postObservation: 0.85, loopRecovery: 0.9 },
    };
    onSettingsChange({
      ...settings,
      laya: {
        ...current,
        thresholds: {
          ...current.thresholds,
          [field]: val,
        },
      },
    });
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

  const currentPre = settings.laya?.thresholds?.preExecution ?? 0.8;
  const currentPost = settings.laya?.thresholds?.postObservation ?? 0.85;
  const currentLoop = settings.laya?.thresholds?.loopRecovery ?? 0.9;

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
                  <label className="form-label">Chave de Autenticação / Bearer (Opcional)</label>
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
          </div>

          {/* Roteamento de Modelos por Papel */}
          <div className="settings-card">
            <div className="settings-card-title">
              <span>Roteamento de Modelos por Papel</span>
              <span style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>Oyvyo Architecture</span>
            </div>
            <p className="settings-card-desc">Especialize qual modelo executa cada responsabilidade crítica no ciclo agêntico.</p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">1. Controller (Orquestrador)</label>
                <input
                  type="text"
                  className="form-input"
                  value={settings.models.controller}
                  onChange={(e) => handleModelRoleChange('controller', e.target.value)}
                  placeholder="llama3.2"
                />
              </div>
              <div className="form-group">
                <label className="form-label">2. Perception (Visão & DOM)</label>
                <input
                  type="text"
                  className="form-input"
                  value={settings.models.perception}
                  onChange={(e) => handleModelRoleChange('perception', e.target.value)}
                  placeholder="llama3.2"
                />
              </div>
              <div className="form-group">
                <label className="form-label">3. Action (Execução de Interações)</label>
                <input
                  type="text"
                  className="form-input"
                  value={settings.models.action}
                  onChange={(e) => handleModelRoleChange('action', e.target.value)}
                  placeholder="llama3.2"
                />
              </div>
              <div className="form-group">
                <label className="form-label">4. Planning (Decomposição)</label>
                <input
                  type="text"
                  className="form-input"
                  value={settings.models.planning}
                  onChange={(e) => handleModelRoleChange('planning', e.target.value)}
                  placeholder="llama3.2"
                />
              </div>
            </div>
          </div>

          {/* Gestão do Modelo Visual & Percepção Multimodal */}
          <div className="settings-card">
            <div className="settings-card-title">
              <span>Percepção Visual & OCR (Scout Multimodal)</span>
              <span className={`status-badge ${visualModelStatus === 'ready' ? 'online' : visualModelStatus === 'downloading' ? 'info' : 'warning'}`}>
                {visualModelStatus === 'ready'
                  ? 'Qwen3-VL 2B Pronto'
                  : visualModelStatus === 'downloading'
                    ? `Baixando (${visualDownloadProgress || 0}%)`
                    : visualModelStatus === 'loading'
                      ? 'Verificando...'
                      : 'Não Instalado'}
              </span>
            </div>
            <p className="settings-card-desc">
              Motor multimodal dedicado para análise de screenshots em alta fidelidade, localização espacial de elementos e validação visual de cliques.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: 'rgba(255, 255, 255, 0.7)', borderRadius: 10, border: '1px solid var(--border)' }}>
                <div>
                  <strong style={{ fontSize: 13, color: 'var(--fg)' }}>Modelo de percepção visual & OCR</strong>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Tamanho: ~1.83 GB • Inferência visual local</div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleDownloadVisualModel}
                    disabled={isDownloadingVisual}
                  >
                    {visualModelStatus === 'ready' ? 'Reinstalar Modelo' : isDownloadingVisual ? 'Baixando...' : 'Baixar Modelo Visual'}
                  </button>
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

          {/* Motor de Decisões Oyvyo */}
          <div className="settings-card">
            <div className="settings-card-title">
              <span>Motor de Decisões em Tempo Real</span>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleResetDecisionGateDefaults}
                  style={{ fontSize: 11, padding: '2px 8px', height: 24 }}
                  title="Restaurar limiares padrão recomendados (0.80 / 0.85 / 0.90)"
                >
                  Restaurar Padrões
                </button>
                <span className="status-badge info">Decision Gate</span>
              </div>
            </div>
            <p className="settings-card-desc">Ajuste os limiares de confiança para validação e interceptação antes de cada ação na página.</p>

            <div style={{ marginBottom: '14px' }}>
              <label className="form-label" style={{ marginBottom: '8px' }}>Modo de Operação do Decision Gate</label>
              <div className="segmented-control">
                <button
                  type="button"
                  className={`segmented-btn ${(settings.laya?.mode ?? 'active') === 'off' ? 'active' : ''}`}
                  onClick={() => handleLayaModeChange('off')}
                >
                  Desativado
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${(settings.laya?.mode ?? 'active') === 'shadow' ? 'active' : ''}`}
                  onClick={() => handleLayaModeChange('shadow')}
                >
                  Shadow (Observação)
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${(settings.laya?.mode ?? 'active') === 'active' ? 'active' : ''}`}
                  onClick={() => handleLayaModeChange('active')}
                >
                  Active (Intervenção)
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '14px' }}>
              <button type="button" className="btn btn-secondary" onClick={handlePrepareLaya}>
                Carregar Modelo
              </button>
              <button type="button" className="btn btn-secondary" onClick={handleCancelLaya}>
                Cancelar
              </button>
              <button type="button" className="btn btn-secondary" onClick={handleUnloadLaya}>
                Descarregar
              </button>
              <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 'auto' }}>
                Status: {layaLifecycleStatus}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="form-group">
                <div className="form-label">
                  <span>Limiar de Pré-Execução</span>
                  <span className="range-badge">{currentPre.toFixed(2)}</span>
                </div>
                <div className="range-control">
                  <input
                    type="range"
                    min="0.5"
                    max="0.99"
                    step="0.01"
                    value={currentPre}
                    onChange={(e) => updateThreshold('preExecution', parseFloat(e.target.value))}
                  />
                </div>
              </div>
              <div className="form-group">
                <div className="form-label">
                  <span>Limiar de Pós-Observação</span>
                  <span className="range-badge">{currentPost.toFixed(2)}</span>
                </div>
                <div className="range-control">
                  <input
                    type="range"
                    min="0.5"
                    max="0.99"
                    step="0.01"
                    value={currentPost}
                    onChange={(e) => updateThreshold('postObservation', parseFloat(e.target.value))}
                  />
                </div>
              </div>
              <div className="form-group">
                <div className="form-label">
                  <span>Recuperação de Loop</span>
                  <span className="range-badge">{currentLoop.toFixed(2)}</span>
                </div>
                <div className="range-control">
                  <input
                    type="range"
                    min="0.5"
                    max="0.99"
                    step="0.01"
                    value={currentLoop}
                    onChange={(e) => updateThreshold('loopRecovery', parseFloat(e.target.value))}
                  />
                </div>
              </div>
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
