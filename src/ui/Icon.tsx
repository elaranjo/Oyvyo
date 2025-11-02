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
registerIcon(['copy'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><rect x="3" y="3" width="13" height="13" rx="2"/></svg>
);
registerIcon(['download'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v14M6 11l6 6 6-6M5 21h14"/></svg>
);
registerIcon(['paste'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2z"/><path d="M9 5V3h6v2"/></svg>
);
registerIcon(['print'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H3v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6h-3"/><rect x="6" y="14" width="12" height="8" rx="2"/></svg>
);
registerIcon(['send'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M22 2L11 13"/> <path d="M22 2l-7 20-4-9-9-4z"/> </svg>
);
registerIcon(['share'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 3.9M15.4 6.6L8.6 10.5"/></svg>
);
registerIcon(['upload'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21V7M6 13l6-6 6 6M5 3h14"/></svg>
);

// aqua
registerIcon(['water_drop', 'water-drop', 'water-drop', 'water'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2C9 6 6 10 6 14a6 6 0 0 0 12 0c0-4-3-8-6-12z"/></svg>
);
registerIcon(['waves'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12c2 2 4 2 6 0s4-2 6 0 4 2 6 0 4-2 6 0"/><path d="M2 18c2 2 4 2 6 0s4-2 6 0 4 2 6 0 4-2 6 0"/></svg>
);

// bookmarks
registerIcon(['favorite', 'star'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" > <path d="M12 4l2.6 4.9 5.4.8-3.9 3.8.9 5.5L12 16.9 7 19.9l.9-5.5L4 9.7l5.4-.8L12 4z"/> </svg>
);
registerIcon(['favorite_filled', 'favorite-filled', 'star_filled', 'bookmark'], 
  <svg viewBox="0 0 24 24" fill="#00BCD4" fillOpacity="0.2" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M12 4l2.6 4.9 5.4.8-3.9 3.8.9 5.5L12 16.9 7 19.9l.9-5.5L4 9.7l5.4-.8L12 4z"/> </svg>
);

// menu
registerIcon(['grid'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/></svg>
);
registerIcon(['list'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>
);
registerIcon(['menu'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
);
registerIcon(['more_horizontal', 'more-horizontal'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>
);
registerIcon(['more_vertical', 'more-vertical'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>
);

// navigation
registerIcon(['back'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M15 18l-6-6 6-6"/> </svg>
);
registerIcon(['forward'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M9 6l6 6-6 6"/> </svg>
);
registerIcon(['history'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v5l3 2"/><path d="M6 12H4"/><path d="M20 12h-2"/></svg>
);
registerIcon(['home'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M3 10L12 3L21 10" /> <path d="M5 10V21H19V10" /> </svg>
);
registerIcon(['refresh', 'reload'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <polyline points="23 4 23 10 17 10"/> <polyline points="1 20 1 14 7 14"/> <path d="M3.51 9a9 9 0 0 1 14.13-3.36L23 10"/> <path d="M20.49 15a9 9 0 0 1-14.13 3.36L1 14"/> </svg>
);

// security
registerIcon(['lock'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <rect x="4" y="11" width="16" height="10" rx="2" ry="2"/> <path d="M12 16v2"/> <path d="M8 11V7a4 4 0 0 1 8 0v4"/> </svg>
);
registerIcon(['shield'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" > <path d="M12 3l6 3v6c0 4.2-2.7 7.4-6 8.5-3.3-1.1-6-4.3-6-8.5V6l6-3z"/> </svg>
);
registerIcon(['unlock'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7 0"/><path d="M12 15v3"/></svg>
);

// tabs
registerIcon(['close_tab', 'close-tab', 'close', 'x'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="6" width="12" height="12" rx="2" />
      <rect x="9" y="4" width="12" height="12" rx="2" />
      <path d="M16.5 6l2.5 2.5M19 6l-2.5 2.5" />
    </svg>
);
registerIcon(['new_tab', 'new-tab', 'plus', 'add'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="6" width="12" height="12" rx="2" />
      <rect x="9" y="4" width="12" height="12" rx="2" />
      <path d="M15 10h6M18 7v6" />
    </svg>
);

// ui
registerIcon(['bell'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 5-3 7-3 7h18s-3-2-3-7"/><path d="M13.5 20a1.5 1.5 0 0 1-3 0"/></svg>
);
registerIcon(['camera'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="7" width="18" height="12" rx="3"/><path d="M7 7l2-2h6l2 2"/><circle cx="12" cy="13" r="3.5"/></svg>
);
registerIcon(['devtools'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <circle cx="12" cy="12" r="9"/> <path d="M9 9l-3 3 3 3"/> <path d="M15 9l3 3-3 3"/> <path d="M12 8v8"/> </svg>
);
registerIcon(['exit_fullscreen', 'exit-fullscreen'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M9 9H5V5"/><path d="M15 9h4V5"/><path d="M9 15H5v4"/><path d="M15 15h4v4"/></svg>
);
registerIcon(['eye'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/> <circle cx="12" cy="12" r="3"/> </svg>
);
registerIcon(['eye_off', 'eye-off', 'eye-off', 'visibility_off'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a20.3 20.3 0 0 1 5.1-6.35"/> <path d="M1 1l22 22"/> <path d="M9.88 9.88A3 3 0 0 0 12 15a3 3 0 0 0 2.12-.88"/> </svg>
);
registerIcon(['fullscreen'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M5 9V5h4"/><path d="M19 9V5h-4"/><path d="M5 15v4h4"/><path d="M19 15v4h-4"/></svg>
);
registerIcon(['image', 'picture'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/> <circle cx="8.5" cy="8.5" r="1.5"/> <path d="M21 15l-5-5L5 21"/> </svg>
);
registerIcon(['maximize'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="7" width="14" height="10" rx="2"/><path d="M9 7h6"/></svg>
);
registerIcon(['minimize'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/></svg>
);
registerIcon(['moon', 'dark_mode'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M16.5 14.5A6.5 6.5 0 0 1 9.5 7.5 6.5 6.5 0 1 0 16.5 14.5z"/></svg>
);
registerIcon(['notification'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/> <path d="M13.73 21a2 2 0 0 1-3.46 0"/> </svg>
);
registerIcon(['profile', 'user'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <circle cx="12" cy="7" r="4"/> <path d="M5.5 21a6.5 6.5 0 0 1 13 0"/> </svg>
);
registerIcon(['puzzle', 'extensions'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3a2 2 0 1 1 4 0h3a2 2 0 0 1 2 2v2a1.5 1.5 0 1 0 0 3v3a2 2 0 0 1-2 2h-2a1.5 1.5 0 1 0-3 0H9a2 2 0 0 1-2-2v-2a1.5 1.5 0 1 0 0-3V5a2 2 0 0 1 2-2z"/></svg>
);
registerIcon(['search'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" > <circle cx="11" cy="11" r="5"/> <path d="M15.5 15.5c1.5 1.5 3 3 4.5 4.5"/> </svg>
);
registerIcon(['settings', 'gear'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <circle cx="12" cy="12" r="3"/> <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l0 0a2 2 0 1 1-2.83 2.83l0 0a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v0a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l0 0a2 2 0 1 1-2.83-2.83l0 0a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h0a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l0 0a2 2 0 1 1 2.83-2.83l0 0a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v0a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l0 0a2 2 0 1 1 2.83 2.83l0 0a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h0a1.65 1.65 0 0 0-1.51 1z"/> </svg>
);
registerIcon(['shield'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l6 3v6c0 4.5-3 8-6 9-3-1-6-4.5-6-9V6l6-3z"/></svg>
);
registerIcon(['sun', 'light_mode'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3.5"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21"/><path d="M5.2 5.2l1.8 1.8M17 17l1.8 1.8"/><path d="M18.8 5.2L17 7M7 17l-1.8 1.8"/></svg>
);
registerIcon(['trash', 'delete'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <polyline points="3 6 5 6 21 6"/> <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/> <path d="M10 11v6M14 11v6"/> </svg>
);
registerIcon(['video'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"> <rect x="3" y="5" width="15" height="14" rx="2" ry="2"/> <polygon points="20 8 20 16 23 18 23 6 20 8"/> </svg>
);
registerIcon(['zoom_in', 'zoom-in'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="5"/><path d="M20 20l-3.5-3.5"/><path d="M11 9v4M9 11h4"/></svg>
);
registerIcon(['zoom_out', 'zoom-out'], 
  <svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="5"/><path d="M20 20l-3.5-3.5"/><path d="M9 11h4"/></svg>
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

export default Icon;
