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

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onResolve(prompt.requestId, 'deny');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [prompt.requestId, onResolve]);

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
        background: '#ffffff',
        borderRadius: 12,
        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.18)',
        border: '1px solid #e2e8f0',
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
            background: '#eff6ff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#2563eb',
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
              color: '#0f172a',
              wordBreak: 'break-all',
            }}
          >
            {prompt.origin}
          </div>
          <div style={{ fontSize: 13, color: '#64748b' }}>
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
            border: '1px solid #cbd5e1',
            background: '#f8fafc',
            color: '#1e293b',
            cursor: 'pointer',
            textAlign: 'center',
            transition: 'background 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = '#e2e8f0')}
          onMouseLeave={(e) => (e.currentTarget.style.background = '#f8fafc')}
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
            background: '#2563eb',
            color: '#ffffff',
            cursor: 'pointer',
            textAlign: 'center',
            transition: 'background 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = '#1d4ed8')}
          onMouseLeave={(e) => (e.currentTarget.style.background = '#2563eb')}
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
            color: '#64748b',
            cursor: 'pointer',
            textAlign: 'center',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = '#dc2626')}
          onMouseLeave={(e) => (e.currentTarget.style.color = '#64748b')}
        >
          Bloquear
        </button>
      </div>
    </div>
  );
};
