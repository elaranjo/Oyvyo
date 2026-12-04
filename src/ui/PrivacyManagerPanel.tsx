import React, { useCallback, useState, useEffect } from 'react';
import Icon from './Icon';
import { logUiError } from './safe_error_log';


interface OriginDataSummary {
  origin: string;
  categories: string[];
  cookieCount: number;
  approximateSizeBytes?: number;
}

interface PrivacyInventory {
  origins: OriginDataSummary[];
  totalCacheSizeBytes: number;
  totalCookiesCount: number;
}

interface PrivacyManagerPanelProps {
  onClose: () => void;
}

export const PrivacyManagerPanel: React.FC<PrivacyManagerPanelProps> = ({
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'settings' | 'clear' | 'inventory'>('settings');
  const [blockThirdParty, setBlockThirdParty] = useState(false);
  const [inventory, setInventory] = useState<PrivacyInventory | null>(null);
  const [searchFilter, setSearchFilter] = useState('');
  const [loading, setLoading] = useState(false);

  // Clear data form state
  const [selectedCategories, setSelectedCategories] = useState<Record<string, boolean>>({
    cookies: true,
    cache: true,
    storage: true,
    service_workers: false,
  });
  const [timeframe, setTimeframe] = useState<string>('all');
  const [clearStatus, setClearStatus] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const policyRes = await (window as any).electronBrowser.getCookiePolicy();
      if (policyRes?.success) {
        setBlockThirdParty(policyRes.blockThirdPartyCookies);
      }

      const invRes = await (window as any).electronBrowser.getPrivacyDataInventory();
      if (invRes?.success && invRes.inventory) {
        setInventory(invRes.inventory);
      }
    } catch (err) {
      logUiError('[PrivacyManagerPanel] Failed to load data', err, 'warn');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleBlockThirdParty = async (checked: boolean) => {
    try {
      setBlockThirdParty(checked);
      await (window as any).electronBrowser.setCookiePolicy({
        blockThirdPartyCookies: checked,
      });
    } catch (err) {
      logUiError('[PrivacyManagerPanel] Error setting cookie policy', err);
    }
  };

  const handleClearData = async () => {
    const categoriesToClear = Object.keys(selectedCategories).filter((c) => selectedCategories[c]);
    if (categoriesToClear.length === 0) {
      alert('Selecione ao menos uma categoria para limpar.');
      return;
    }

    try {
      setClearStatus('Limpando...');
      const res = await (window as any).electronBrowser.clearPrivacyData({
        categories: categoriesToClear,
        timeframe,
        preservePreferences: true,
      });

      if (res?.success) {
        setClearStatus('Dados limpos com sucesso!');
        await loadData();
        setTimeout(() => setClearStatus(null), 3000);
      } else {
        setClearStatus(`Falha na limpeza: ${res?.error || 'Erro desconhecido'}`);
      }
    } catch (err) {
      setClearStatus(`Erro: ${String(err)}`);
    }
  };

  const handleClearSingleOrigin = async (origin: string) => {
    if (window.confirm(`Remover dados armazenados para ${origin}?`)) {
      try {
        await (window as any).electronBrowser.clearPrivacyData({
          origin,
          categories: ['cookies', 'cache', 'storage', 'service_workers'],
          timeframe: 'all',
        });
        await loadData();
      } catch (err) {
        alert(`Erro ao limpar origem: ${String(err)}`);
      }
    }
  };

  const filteredOrigins = (inventory?.origins || []).filter((o) =>
    o.origin.toLowerCase().includes(searchFilter.toLowerCase())
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Gerenciador de Privacidade e Dados de Sites"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.45)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div
        style={{
          width: 620,
          maxHeight: '85vh',
          background: 'var(--surface-solid)',
          borderRadius: 16,
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.2)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="shield" size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: 16, fontWeight: 600, color: 'var(--fg)', margin: 0 }}>
                Privacidade & Dados de Sites
              </h2>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                Gerencie cookies, rastreamento e armazenamento local
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--muted)',
              padding: 6,
            }}
          >
            <Icon name="x" size={20} />
          </button>
        </div>

        {/* Tab switcher */}
        <div
          style={{
            display: 'flex',
            gap: 16,
            padding: '0 24px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--surface-subtle)',
          }}
        >
          <button
            onClick={() => setActiveTab('settings')}
            style={{
              padding: '12px 0',
              fontSize: 13,
              fontWeight: 500,
              color: activeTab === 'settings' ? 'var(--accent)' : 'var(--muted)',
              border: 'none',
              borderBottom: activeTab === 'settings' ? '2px solid var(--accent)' : '2px solid transparent',
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            Política de Cookies
          </button>
          <button
            onClick={() => setActiveTab('clear')}
            style={{
              padding: '12px 0',
              fontSize: 13,
              fontWeight: 500,
              color: activeTab === 'clear' ? 'var(--accent)' : 'var(--muted)',
              border: 'none',
              borderBottom: activeTab === 'clear' ? '2px solid var(--accent)' : '2px solid transparent',
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            Limpar Dados
          </button>
          <button
            onClick={() => setActiveTab('inventory')}
            style={{
              padding: '12px 0',
              fontSize: 13,
              fontWeight: 500,
              color: activeTab === 'inventory' ? 'var(--accent)' : 'var(--muted)',
              border: 'none',
              borderBottom: activeTab === 'inventory' ? '2px solid var(--accent)' : '2px solid transparent',
              background: 'transparent',
              cursor: 'pointer',
            }}
          >
            Inventário de Sites ({inventory?.origins.length || 0})
          </button>
        </div>

        {/* Body content */}
        <div style={{ padding: 24, overflowY: 'auto', flex: 1 }}>
          {activeTab === 'settings' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--surface-solid)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--fg)' }}>
                      Bloquear cookies de terceiros
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4, maxWidth: 440 }}>
                      Impede que scripts e rastreadores incorporados gravem ou enviem cookies entre sites diferentes.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={blockThirdParty}
                    onChange={(e) => handleToggleBlockThirdParty(e.target.checked)}
                    style={{ width: 18, height: 18, cursor: 'pointer' }}
                  />
                </div>

                <div
                  style={{
                    marginTop: 14,
                    padding: 10,
                    background: 'var(--surface-subtle)',
                    borderRadius: 6,
                    fontSize: 12,
                    color: 'var(--fg-2)',
                  }}
                >
                  ℹ️ <strong>Nota:</strong> Ativar ou desativar esta opção afeta apenas novas solicitações de armazenamento. Cookies gravados anteriormente permanecem salvos até serem explicitamente limpos na aba <em>Limpar Dados</em>.
                </div>
              </div>
            </div>
          )}

          {activeTab === 'clear' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label style={{ fontSize: 13, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 6 }}>
                  Período de tempo:
                </label>
                <select
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    fontSize: 13,
                    background: 'var(--surface-solid)',
                  }}
                >
                  <option value="last-hour">Última hora</option>
                  <option value="last-24h">Últimas 24 horas</option>
                  <option value="last-7d">Últimos 7 dias</option>
                  <option value="last-4w">Últimas 4 semanas</option>
                  <option value="all">Todo o período</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: 13, fontWeight: 600, color: '#334155', display: 'block', marginBottom: 8 }}>
                  Categorias de dados:
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {[
                    { id: 'cookies', label: 'Cookies e dados de sites', desc: 'Desconecta da maioria dos sites' },
                    { id: 'cache', label: 'Imagens e arquivos em cache', desc: 'Libera espaço em disco' },
                    { id: 'storage', label: 'Armazenamento local e IndexedDB', desc: 'Dados mantidos por aplicações web' },
                    { id: 'service_workers', label: 'Service Workers e offline cache', desc: 'Registros de background workers' },
                  ].map((cat) => (
                    <label
                      key={cat.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 10,
                        cursor: 'pointer',
                        padding: 8,
                        borderRadius: 6,
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={!!selectedCategories[cat.id]}
                        onChange={(e) =>
                          setSelectedCategories((prev) => ({
                            ...prev,
                            [cat.id]: e.target.checked,
                          }))
                        }
                        style={{ marginTop: 2 }}
                      />
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--fg)' }}>{cat.label}</div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{cat.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {clearStatus && (
                <div
                  style={{
                    padding: 10,
                    borderRadius: 6,
                    background: clearStatus.includes('sucesso') ? '#ecfdf5' : '#fff1f2',
                    color: clearStatus.includes('sucesso') ? '#047857' : '#be123c',
                    fontSize: 13,
                    fontWeight: 500,
                  }}
                >
                  {clearStatus}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                <button
                  onClick={handleClearData}
                  style={{
                    padding: '10px 18px',
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: 'none',
                    background: '#e11d48',
                    color: 'var(--accent-on)',
                    cursor: 'pointer',
                  }}
                >
                  Confirmar Limpeza
                </button>
              </div>
            </div>
          )}

          {activeTab === 'inventory' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <input
                type="text"
                placeholder="Pesquisar origens armazenadas..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  fontSize: 13,
                  boxSizing: 'border-box',
                }}
              />

              {loading ? (
                <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Carregando dados...</div>
              ) : filteredOrigins.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Nenhum dado encontrado.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {filteredOrigins.map((item) => (
                    <div
                      key={item.origin}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 14px',
                        borderRadius: 8,
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--surface-solid)',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--fg)' }}>{item.origin}</div>
                        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                          {item.cookieCount} cookies • Categorias: {item.categories.join(', ')}
                        </div>
                      </div>
                      <button
                        onClick={() => handleClearSingleOrigin(item.origin)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: '#e11d48',
                          cursor: 'pointer',
                          padding: 6,
                          borderRadius: 4,
                        }}
                        title="Remover dados deste site"
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
