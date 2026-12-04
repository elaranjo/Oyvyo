import React, { useCallback, useState, useEffect } from 'react';
import Icon from './Icon';
import { logUiError } from './safe_error_log';


interface SitePermissionRecord {
  origin: string;
  capability: string;
  decision: 'allow-always' | 'deny';
  updatedAt: string;
}

interface SitePermissionsPanelProps {
  origin: string;
  onClose: () => void;
  onOpenPrivacyManager?: () => void;
}

const COMMON_CAPABILITIES = [
  { id: 'camera', label: 'Câmera', icon: 'camera' },
  { id: 'microphone', label: 'Microfone', icon: 'mic' },
  { id: 'geolocation', label: 'Localização', icon: 'map-pin' },
  { id: 'notifications', label: 'Notificações', icon: 'bell' },
  { id: 'clipboard-read', label: 'Área de transferência', icon: 'clipboard' },
];

export const SitePermissionsPanel: React.FC<SitePermissionsPanelProps> = ({
  origin,
  onClose,
  onOpenPrivacyManager,
}) => {
  const [permissions, setPermissions] = useState<Record<string, 'allow-always' | 'deny' | 'default'>>({});
  const [loading, setLoading] = useState(true);

  const loadPermissions = useCallback(async () => {
    try {
      setLoading(true);
      const res = await (window as any).electronBrowser.getSitePermissions(origin);
      if (res?.success && Array.isArray(res.permissions)) {
        const map: Record<string, 'allow-always' | 'deny' | 'default'> = {};
        for (const p of res.permissions as SitePermissionRecord[]) {
          map[p.capability] = p.decision;
        }
        setPermissions(map);
      }
    } catch (err) {
      logUiError('[SitePermissionsPanel] Failed to load permissions', err, 'warn');
    } finally {
      setLoading(false);
    }
  }, [origin]);

  useEffect(() => {
    if (origin) {
      void loadPermissions();
    }
  }, [loadPermissions, origin]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[role="dialog"]') && !target.closest('.browser-view__site-permissions-btn')) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleDecisionChange = async (capability: string, newDecision: string) => {
    try {
      if (newDecision === 'default') {
        await (window as any).electronBrowser.revokeSitePermission(origin, capability);
        setPermissions((prev) => {
          const next = { ...prev };
          delete next[capability];
          return next;
        });
      } else {
        await (window as any).electronBrowser.setSitePermission(origin, capability, newDecision);
        setPermissions((prev) => ({
          ...prev,
          [capability]: newDecision as 'allow-always' | 'deny',
        }));
      }
    } catch (err) {
      logUiError('[SitePermissionsPanel] Failed to update permission', err);
    }
  };

  const handleClearSiteData = async () => {
    if (window.confirm(`Tem certeza de que deseja remover todos os dados salvos para ${origin}?`)) {
      try {
        await (window as any).electronBrowser.clearPrivacyData({
          origin,
          categories: ['cookies', 'cache', 'storage', 'service_workers'],
          timeframe: 'all',
        });
        alert(`Dados de ${origin} foram limpos com sucesso.`);
      } catch (err) {
        alert(`Erro ao limpar dados: ${String(err)}`);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Permissões do site"
      style={{
        position: 'absolute',
        top: '100%',
        left: 0,
        marginTop: 6,
        width: 340,
        background: 'var(--surface-solid)',
        borderRadius: 12,
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.15)',
        border: '1px solid var(--border-subtle)',
        padding: '16px',
        zIndex: 1000,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--fg)' }}>Informações do site</div>
          <div style={{ fontSize: 12, color: 'var(--muted)', wordBreak: 'break-all' }}>{origin}</div>
        </div>
        <button
          onClick={onClose}
          style={{
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--muted)',
            padding: 4,
          }}
        >
          <Icon name="x" size={16} />
        </button>
      </div>

      <div style={{ height: 1, background: 'var(--surface-subtle)', margin: '8px 0 12px' }} />

      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--fg-2)', marginBottom: 8, textTransform: 'uppercase' }}>
        Permissões
      </div>

      {loading ? (
        <div style={{ fontSize: 13, color: 'var(--muted)', padding: '12px 0', textAlign: 'center' }}>Carregando...</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {COMMON_CAPABILITIES.map((cap) => {
            const currentDecision = permissions[cap.id] || 'default';
            return (
              <div key={cap.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#334155' }}>
                  <Icon name={cap.icon as any} size={16} />
                  <span>{cap.label}</span>
                </div>
                <select
                  value={currentDecision}
                  onChange={(e) => handleDecisionChange(cap.id, e.target.value)}
                  style={{
                    fontSize: 12,
                    padding: '4px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--surface-subtle)',
                    color: currentDecision === 'allow-always' ? '#16a34a' : currentDecision === 'deny' ? '#dc2626' : 'var(--fg-2)',
                    cursor: 'pointer',
                  }}
                >
                  <option value="default">Perguntar (padrão)</option>
                  <option value="allow-always">Permitir</option>
                  <option value="deny">Bloquear</option>
                </select>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ height: 1, background: 'var(--surface-subtle)', margin: '14px 0 10px' }} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button
          onClick={handleClearSiteData}
          style={{
            padding: '6px 10px',
            fontSize: 12,
            fontWeight: 500,
            borderRadius: 6,
            border: '1px solid #fecaca',
            background: '#fff1f2',
            color: '#e11d48',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          Limpar dados e cookies deste site
        </button>

        {onOpenPrivacyManager && (
          <button
            onClick={() => {
              onClose();
              onOpenPrivacyManager();
            }}
            style={{
              padding: '6px 10px',
              fontSize: 12,
              fontWeight: 500,
              borderRadius: 6,
              border: 'none',
              background: 'transparent',
              color: 'var(--accent)',
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            Gerenciar privacidade global →
          </button>
        )}
      </div>
    </div>
  );
};
