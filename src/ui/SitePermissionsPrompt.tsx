import React, { useEffect, useRef } from 'react';
import Icon from './Icon';


export interface SitePermissionPromptData {
  requestId: string;
  tabId?: string;
  origin: string;
  capability: string;
  description: string;
}

interface SitePermissionsPromptProps {
  prompt: SitePermissionPromptData;
  onResolve: (requestId: string, decision: 'allow-once' | 'allow-always' | 'deny') => void;
}

export const SitePermissionsPrompt: React.FC<SitePermissionsPromptProps> = ({
  prompt,
  onResolve,
}) => {
  const allowOnceButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    allowOnceButtonRef.current?.focus();
  }, [prompt.requestId]);

  const getCapabilityIcon = (capability: string) => {
    switch (capability) {
      case 'camera':
        return 'camera';
      case 'microphone':
        return 'mic';
      case 'geolocation':
        return 'map-pin';
      case 'notifications':
        return 'bell';
      case 'clipboard-read':
        return 'clipboard';
      case 'screen-share':
        return 'monitor';
      default:
        return 'shield';
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="site-perm-title"
      style={{
        position: 'fixed',
        top: 48,
        left: 80,
        zIndex: 9999,
        width: 380,
        background: 'var(--surface-solid)',
        borderRadius: 12,
        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.18)',
        border: '1px solid var(--border-subtle)',
        padding: '16px 20px',
        animation: 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: '50%',
            background: 'var(--accent-soft)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--accent)',
          }}
        >
          <Icon name={getCapabilityIcon(prompt.capability) as any} size={20} />
        </div>
        <div>
          <div
            id="site-perm-title"
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'var(--fg)',
              wordBreak: 'break-all',
            }}
          >
            {prompt.origin}
          </div>
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>
            {prompt.description || 'Deseja acessar uma permissão sensível'}
          </div>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          marginTop: 16,
        }}
      >
        <button
          ref={allowOnceButtonRef}
          onClick={() => onResolve(prompt.requestId, 'allow-once')}
          style={{
            padding: '8px 12px',
            fontSize: 13,
            fontWeight: 500,
            borderRadius: 6,
            border: '1px solid var(--border-subtle)',
            background: 'var(--surface-subtle)',
            color: 'var(--fg)',
            cursor: 'pointer',
            textAlign: 'center',
            transition: 'background 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--border-subtle)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--surface-subtle)')}
        >
          Permitir desta vez
        </button>

        <button
          onClick={() => onResolve(prompt.requestId, 'allow-always')}
          style={{
            padding: '8px 12px',
            fontSize: 13,
            fontWeight: 500,
            borderRadius: 6,
            border: 'none',
            background: 'var(--accent)',
            color: 'var(--accent-on)',
            cursor: 'pointer',
            textAlign: 'center',
            transition: 'background 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--accent-hover)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'var(--accent)')}
        >
          Permitir em todas as visitas
        </button>

        <button
          onClick={() => onResolve(prompt.requestId, 'deny')}
          style={{
            padding: '8px 12px',
            fontSize: 13,
            fontWeight: 500,
            borderRadius: 6,
            border: '1px solid transparent',
            background: 'transparent',
            color: 'var(--muted)',
            cursor: 'pointer',
            textAlign: 'center',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = '#dc2626')}
          onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted)')}
        >
          Bloquear
        </button>
      </div>
    </div>
  );
};
