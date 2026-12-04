import React, { useState, useEffect, useCallback, useRef } from 'react';
import { BookmarkManager } from './BookmarkManager';
import { useTranslation, type Locale } from './i18n';
import type { ProfileMetadata } from '../profiles/schemas';
import { isValidOllamaEndpoint } from '../security/ollama_endpoint';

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

export type ModelProvider = 'ollama' | 'anthropic' | 'gemini' | 'openai' | 'embedded';
export type ThemeMode = 'light' | 'dark' | 'system';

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
  openaiApiKey?: string;
  aiControlConsentAt?: string;
  useEmbeddedModels?: boolean;
  allowRemoteScreenshotAnalysis?: boolean;
  language: Locale;
  theme?: ThemeMode;
}

export interface SettingsPanelProps {
  settings: SettingsState;
  settingsReady: boolean;
  settingsError?: string | null;
  onSettingsChange: (settings: SettingsState) => void;
  onToggleAiControl: (enabled: boolean) => void;
  onToggleSimulateHuman: (enabled: boolean) => void;
  activeTab?: string;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  settingsReady,
  settingsError,
  onSettingsChange,
  onToggleAiControl,
  onToggleSimulateHuman,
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
  const modelRequestGeneration = useRef(0);

  const fetchAvailableModels = useCallback(async () => {
    const api = (window as any).electronBrowser;
    if (!api?.listProviderModels) return;
    const generation = ++modelRequestGeneration.current;
    setDetectedModels([]);
    setIsLoadingModels(true);
    setModelFetchError(null);
    try {
      const res = await api.listProviderModels(settings.provider);
      if (generation !== modelRequestGeneration.current) return;
      if (res?.success && Array.isArray(res.models)) {
        setDetectedModels(res.models);
      } else if (res?.error) {
        setModelFetchError(res.error);
      }
    } catch (err: any) {
      if (generation === modelRequestGeneration.current) setModelFetchError(err?.message || 'Falha ao buscar modelos');
    } finally {
      if (generation === modelRequestGeneration.current) setIsLoadingModels(false);
    }
  }, [settings.provider]);

  useEffect(() => {
    if (!settingsReady) return;
    void fetchAvailableModels();
    return () => {
      modelRequestGeneration.current += 1;
    };
  }, [fetchAvailableModels, settingsReady]);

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
          {settingsError && <p role="alert" style={{ color: 'var(--danger, #c0392b)' }}>{settingsError}</p>}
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
                className={`segmented-btn ${settings.provider === 'openai' ? 'active' : ''}`}
                onClick={() => handleProviderChange('openai')}
              >OpenAI</button>
              <button
                type="button"
                className={`segmented-btn ${settings.provider === 'gemini' ? 'active' : ''}`}
                onClick={() => handleProviderChange('gemini')}
              >
                Google Gemini
              </button>
              {settings.provider === 'embedded' && (
                <p role="status">Os modelos embarcados estão desativados. Selecione um provedor acima.</p>
              )}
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
                    aria-invalid={!isValidOllamaEndpoint(settings.ollamaUrl)}
                    aria-describedby={!isValidOllamaEndpoint(settings.ollamaUrl) ? 'ollama-endpoint-error' : undefined}
                  />
                  {!isValidOllamaEndpoint(settings.ollamaUrl) && <span id="ollama-endpoint-error" role="alert" style={{ color: 'var(--danger)' }}>
                    Use uma URL HTTP(S) sem usuário, senha, parâmetros ou fragmento. Informe a chave no campo abaixo.
                  </span>}
                </div>
                <div className="form-group">
                  <label className="form-label">Chave API (obrigatória para Ollama Cloud; opcional no servidor local)</label>
                  <input
                    type="password"
                    className="form-input"
                    value={settings.apiKey ?? ''}
                    onChange={(e) => onSettingsChange({ ...settings, apiKey: e.target.value.trim() })}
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
                  onChange={(e) => onSettingsChange({ ...settings, anthropicApiKey: e.target.value.trim() })}
                  placeholder="sk-ant-..."
                />
              </div>
            )}

            {settings.provider === 'openai' && (
              <div className="form-group">
                <label className="form-label" htmlFor="openai-api-key">Chave de API OpenAI</label>
                <input id="openai-api-key" type="password" className="form-input" autoComplete="off"
                  value={settings.openaiApiKey ?? ''}
                  onChange={(e) => { setModelFetchError(null); onSettingsChange({ ...settings, openaiApiKey: e.target.value.trim() }); }}
                  placeholder="sk-..." />
              </div>
            )}

            {settings.provider === 'gemini' && (
              <div className="form-group">
                <label className="form-label">Chave de API Google Gemini</label>
                <input
                  type="password"
                  className="form-input"
                  value={settings.geminiApiKey ?? ''}
                  onChange={(e) => onSettingsChange({ ...settings, geminiApiKey: e.target.value.trim() })}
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

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginTop: '12px' }}>
              <div className="form-group">
                <label className="form-label">{t('settings.theme.label')}</label>
                <select
                  className="form-select"
                  value={settings.theme ?? 'light'}
                  onChange={(e) => onSettingsChange({ ...settings, theme: e.target.value as ThemeMode })}
                >
                  <option value="light">{t('settings.theme.light')}</option>
                  <option value="dark">{t('settings.theme.dark')}</option>
                  <option value="system">{t('settings.theme.system')}</option>
                </select>
              </div>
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
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'var(--control-bg)', borderRadius: 10 }}>
                <div><strong>@arxiv</strong> — Repositório de Pesquisas Científicas</div>
                <kbd style={{ fontFamily: 'var(--font-mono)', fontSize: 11, background: 'var(--surface-subtle)', padding: '2px 6px', borderRadius: 4 }}>arxiv.org</kbd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'var(--control-bg)', borderRadius: 10 }}>
                <div><strong>@gh</strong> — Repositórios & Código no GitHub</div>
                <kbd style={{ fontFamily: 'var(--font-mono)', fontSize: 11, background: 'var(--surface-subtle)', padding: '2px 6px', borderRadius: 4 }}>github.com</kbd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'var(--control-bg)', borderRadius: 10 }}>
                <div><strong>@hf</strong> — Modelos & Datasets no Hugging Face</div>
                <kbd style={{ fontFamily: 'var(--font-mono)', fontSize: 11, background: 'var(--surface-subtle)', padding: '2px 6px', borderRadius: 4 }}>huggingface.co</kbd>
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
                      background: 'var(--control-bg)',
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
