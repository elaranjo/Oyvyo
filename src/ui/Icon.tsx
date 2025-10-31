import React from 'react';

interface IconProps {
  name: string;
  category?: 'navigation' | 'tabs' | 'security' | 'bookmarks' | 'menu' | 'actions' | 'ui' | 'aqua';
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Icon component for Aqua Flow Design System
 * Renders inline SVG for proper color control via currentColor
 */
const Icon: React.FC<IconProps> = ({ 
  name, 
  category = 'ui', 
  size = 24, 
  className = '', 
  style = {} 
}) => {
  // Map of icon names to their SVG paths
  const iconPaths: Record<string, string> = {
    // Navigation
    'back': 'M19 12H5M12 19l-7-7 7-7',
    'forward': 'M5 12h14M12 5l7 7-7 7',
    'refresh': 'M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2',
    'home': 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    'history': 'M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
    
    // Tabs
    'new_tab': 'M12 5v14m-7-7h14',
    'close_tab': 'M18 6L6 18M6 6l12 12',
    
    // Security
    'lock': 'M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2zM7 11V7a5 5 0 0 1 10 0v4',
    'unlock': 'M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2zM7 11V7a5 5 0 0 1 9.9-1',
    'shield': 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    
    // Bookmarks
    'star': 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
    'star_filled': 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
    
    // Menu
    'menu': 'M3 12h18M3 6h18M3 18h18',
    'more_vertical': 'M12 12h.01M12 6h.01M12 18h.01',
    'more_horizontal': 'M12 12h.01M6 12h.01M18 12h.01',
    
    // Actions
    'download': 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5l5 5 5-5m-5 5V3',
    'upload': 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m14-7l-5-5-5 5m5-5v12',
    'share': 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4m4-4v13',
    'print': 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
    
    // UI
    'search': 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
    'settings': 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'zoom_in': 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35M11 8v6m-3-3h6',
    'zoom_out': 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35M8 11h6',
    'eye': 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z',
    'eye_off': 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24M1 1l22 22',
    'puzzle': 'M19.439 15.439v4.122a1.44 1.44 0 0 1-1.439 1.439h-4.122m0-14.122V2.756a1.44 1.44 0 0 0-1.439-1.439h-4.122m0 14.122v4.122a1.44 1.44 0 0 1-1.439 1.439H2.756',
    
    // Aqua
    'water_drop': 'M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z',
    'waves': 'M2 12c.6-.6 1.5-1 2.5-1s1.9.4 2.5 1c.6.6 1.5 1 2.5 1s1.9-.4 2.5-1c.6-.6 1.5-1 2.5-1s1.9.4 2.5 1c.6.6 1.5 1 2.5 1s1.9-.4 2.5-1M2 18c.6-.6 1.5-1 2.5-1s1.9.4 2.5 1c.6.6 1.5 1 2.5 1s1.9-.4 2.5-1c.6-.6 1.5-1 2.5-1s1.9.4 2.5 1c.6.6 1.5 1 2.5 1s1.9-.4 2.5-1',
    
    // Additional icons
    'send': 'M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z',
    'user': 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    'bot': 'M12 8V4m0 0H8m4 0h4M3 12a9 9 0 0 1 9-9m-9 9a9 9 0 0 0 9 9m-9-9h18m-9-9a9 9 0 0 1 9 9m-9-9v18m9-9a9 9 0 0 1-9 9',
    'close': 'M18 6L6 18M6 6l12 12',
  };

  const pathData = iconPaths[name] || iconPaths['search'];
  const fill = name === 'star_filled' ? 'currentColor' : 'none';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`icon ${className}`}
      style={{
        display: 'inline-block',
        verticalAlign: 'middle',
        ...style
      }}
    >
      <path d={pathData} />
    </svg>
  );
};

export default Icon;
