import React from 'react';
import Icon from './Icon';
import { useTranslation } from './i18n';

export interface CrashRecoveryPromptProps {
  tabCount?: number;
  onRestore: () => void;
  onDiscard: () => void;
}

export const CrashRecoveryPrompt: React.FC<CrashRecoveryPromptProps> = ({
  tabCount = 0,
  onRestore,
  onDiscard,
}) => {
  const { t } = useTranslation();

  return (
    <div
      className="browser-view__crash-recovery-banner"
      role="alert"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#fffbeb',
        borderBottom: '1px solid #fde68a',
        padding: '8px 16px',
        gap: '12px',
        flexShrink: 0,
        zIndex: 5,
        boxShadow: '0 2px 4px rgba(0, 0, 0, 0.03)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
        <div
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '6px',
            backgroundColor: '#fef3c7',
            color: '#b45309',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Icon name="refresh" size={15} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 }}>
          <span style={{ fontSize: '13px', fontWeight: 600, color: '#92400e', whiteSpace: 'nowrap' }}>
            {t('recovery.title')}
          </span>
          <span style={{ fontSize: '12px', color: '#b45309' }}>
            {tabCount === 1
              ? t('recovery.descriptionSingular')
              : t('recovery.description', { count: tabCount > 0 ? tabCount : '' })}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        <button
          type="button"
          onClick={onDiscard}
          style={{
            padding: '5px 12px',
            borderRadius: '6px',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--surface-solid)',
            color: 'var(--fg-2)',
            fontSize: '12px',
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--surface-hover)')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--surface-solid)')}
        >
          {t('recovery.discard')}
        </button>
        <button
          type="button"
          onClick={onRestore}
          style={{
            padding: '5px 14px',
            borderRadius: '6px',
            border: 'none',
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-on)',
            fontSize: '12px',
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'background-color 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--accent-hover)')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--accent)')}
        >
          {t('recovery.restore')}
        </button>
      </div>
    </div>
  );
};

export default CrashRecoveryPrompt;
