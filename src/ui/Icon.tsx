import React from 'react';

interface IconProps {
  name: string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  alt?: string;
}

// Store SVG paths directly
const SVG_ICONS: Record<string, React.ReactNode> = {};

const normalizeName = (name: string) => name.trim().toLowerCase();

const registerIcon = (keys: string[], svgContent: React.ReactNode) => {
  keys.forEach((key) => {
    SVG_ICONS[normalizeName(key)] = svgContent;
  });
};

// actions
registerIcon(['send'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M22 2L11 13"/> <path d="M22 2l-7 20-4-9-9-4z"/> </svg>
);

// aqua
registerIcon(['water_drop', 'water-drop', 'water-drop', 'water'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2C9 6 6 10 6 14a6 6 0 0 0 12 0c0-4-3-8-6-12z"/></svg>
);

// navigation
registerIcon(['back'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M15 18l-6-6 6-6"/> </svg>
);
registerIcon(['forward'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M9 6l6 6-6 6"/> </svg>
);
registerIcon(['refresh', 'reload'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <polyline points="23 4 23 10 17 10"/> <polyline points="1 20 1 14 7 14"/> <path d="M3.51 9a9 9 0 0 1 14.13-3.36L23 10"/> <path d="M20.49 15a9 9 0 0 1-14.13 3.36L1 14"/> </svg>
);

// tabs
registerIcon(['close_tab', 'close-tab', 'close', 'x'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
);
registerIcon(['new_tab', 'new-tab', 'plus', 'add'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
);

// ui
registerIcon(['devtools'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <circle cx="12" cy="12" r="9"/> <path d="M9 9l-3 3 3 3"/> <path d="M15 9l3 3-3 3"/> <path d="M12 8v8"/> </svg>
);
registerIcon(['profile', 'user'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <circle cx="12" cy="7" r="4"/> <path d="M5.5 21a6.5 6.5 0 0 1 13 0"/> </svg>
);
registerIcon(['settings', 'gear'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <circle cx="12" cy="12" r="3"/> <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l0 0a2 2 0 1 1-2.83 2.83l0 0a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v0a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l0 0a2 2 0 1 1-2.83-2.83l0 0a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h0a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l0 0a2 2 0 1 1 2.83-2.83l0 0a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v0a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l0 0a2 2 0 1 1 2.83 2.83l0 0a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h0a1.65 1.65 0 0 0-1.51 1z"/> </svg>
);
registerIcon(['sparkles', 'sparkle', 'agent', 'ai', 'bot'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/> <path d="M20 3v4"/> <path d="M22 5h-4"/> <path d="M4 17v2"/> <path d="M5 18H3"/> </svg>
);

const Icon: React.FC<IconProps> = ({
  name,
  size = 24,
  className = '',
  style = {},
  alt = '',
}) => {
  const normalized = normalizeName(name);
  const icon = SVG_ICONS[normalized] ?? SVG_ICONS['settings'];
  
  if (!icon) {
    console.warn('[Icon] No icon found for:', name);
    return null;
  }

  return (
    <div
      className={`icon ${className}`}
      style={{
        display: 'inline-block',
        verticalAlign: 'middle',
        width: size,
        height: size,
        ...style,
      }}
      aria-hidden={alt ? undefined : true}
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
    >
      {React.cloneElement(icon as React.ReactElement, {
        width: size,
        height: size,
      })}
    </div>
  );
};

export { Icon };
export default Icon;
