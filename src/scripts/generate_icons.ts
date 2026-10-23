import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { t } from '../i18n/i18n';

const readdir = promisify(fs.readdir);
const readFile = promisify(fs.readFile);
const writeFile = promisify(fs.writeFile);
const stat = promisify(fs.stat);

const ICONS_DIR = path.join(__dirname, '../../dist/ui/assets/icons/svg');
const ICON_COMPONENT_PATH = path.join(__dirname, '../ui/Icon.tsx');

// Template para o início do arquivo Icon.tsx
const HEADER_TEMPLATE = `import React from 'react';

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
`;

// Template para o final do arquivo Icon.tsx
const FOOTER_TEMPLATE = `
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
      className={\`icon \${className}\`}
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
      {React.cloneElement(icon as React.ReactElement<{ width?: number | string; height?: number | string }>, {
        width: size,
        height: size,
      })}
    </div>
  );
};

export { Icon };
export default Icon;
`;


// Built-in standard SVGs for icons used across browser UI
const BUILTIN_ICONS: Record<string, { aliases: string[]; svg: string }> = {
  shield: {
    aliases: ['shield', 'security', 'security_shield', 'security-shield', 'badge'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>`,
  },
  lock: {
    aliases: ['lock', 'secure', 'https'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>`,
  },
  'alert-triangle': {
    aliases: ['alert-triangle', 'alert_triangle', 'warning', 'insecure', 'alert'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>`,
  },
  star: {
    aliases: ['star', 'favorite', 'bookmark_border'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>`,
  },
  star_filled: {
    aliases: ['star_filled', 'star-filled', 'favorite_filled', 'favorite-filled', 'bookmark'],
    svg: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>`,
  },
  search: {
    aliases: ['search', 'find'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>`,
  },
  clock: {
    aliases: ['clock', 'history', 'time'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>`,
  },
  layers: {
    aliases: ['layers', 'tabs', 'tab'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>`,
  },
  folder: {
    aliases: ['folder', 'directory'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>`,
  },
  'folder-plus': {
    aliases: ['folder-plus', 'folder_plus', 'new_folder'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
      <line x1="12" y1="11" x2="12" y2="17" />
      <line x1="9" y1="14" x2="15" y2="14" />
    </svg>`,
  },
  globe: {
    aliases: ['globe', 'web', 'internet', 'url'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="2" y1="12" x2="22" y2="12" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>`,
  },
  download: {
    aliases: ['download'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>`,
  },
  upload: {
    aliases: ['upload'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>`,
  },
  edit: {
    aliases: ['edit', 'pencil'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>`,
  },
  trash: {
    aliases: ['trash', 'delete', 'remove'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>`,
  },
  'chevron-right': {
    aliases: ['chevron-right', 'chevron_right', 'arrow-right'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6" />
    </svg>`,
  },
  'chevron-down': {
    aliases: ['chevron-down', 'chevron_down', 'arrow-down'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>`,
  },
  home: {
    aliases: ['home'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>`,
  },
  info: {
    aliases: ['info', 'information'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>`,
  },
  eye: {
    aliases: ['eye', 'visibility'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>`,
  },
  'eye-off': {
    aliases: ['eye-off', 'eye_off', 'visibility_off'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>`,
  },
  camera: {
    aliases: ['camera', 'video'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>`,
  },
  microphone: {
    aliases: ['microphone', 'mic'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>`,
  },
  geolocation: {
    aliases: ['geolocation', 'location', 'pin'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>`,
  },
  notifications: {
    aliases: ['notifications', 'notification', 'bell'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>`,
  },
  clipboard: {
    aliases: ['clipboard', 'copy'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
    </svg>`,
  },
  midi: {
    aliases: ['midi', 'music'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18V5l12-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="16" r="3" />
    </svg>`,
  },
  bluetooth: {
    aliases: ['bluetooth'],
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5" />
    </svg>`,
  },
};

// Função para converter nome de arquivo para nome de ícone
function fileNameToIconName(fileName: string): string {
  return path.basename(fileName, '.svg')
    .replace(/_/g, '_')
    .toLowerCase();
}

// Função para gerar aliases para ícones
function generateAliases(iconName: string): string[] {
  const aliases = [iconName];
  
  // Adiciona alias com underscores substituídos por hífens
  if (iconName.includes('_')) {
    aliases.push(iconName.replace(/_/g, '-'));
  }
  
  // Adiciona aliases específicos
  switch (iconName) {
    case 'close_tab':
      aliases.push('close', 'x');
      break;
    case 'new_tab':
      aliases.push('plus', 'add');
      break;
    case 'refresh':
      aliases.push('reload');
      break;
    case 'favorite':
      aliases.push('star');
      break;
    case 'favorite_filled':
      aliases.push('star_filled', 'bookmark');
      break;
    case 'water_drop':
      aliases.push('water-drop', 'water');
      break;
    case 'sparkles':
      aliases.push('sparkle', 'agent', 'ai', 'bot');
      break;
    case 'eye_off':
      aliases.push('eye-off', 'visibility_off');
      break;
    case 'moon':
      aliases.push('dark_mode');
      break;
    case 'sun':
      aliases.push('light_mode');
      break;
    case 'trash':
      aliases.push('delete');
      break;
    case 'image':
      aliases.push('picture');
      break;
    case 'profile':
      aliases.push('user');
      break;
    case 'puzzle':
      aliases.push('extensions');
      break;
    case 'settings':
      aliases.push('gear');
      break;
    case 'security_shield':
      aliases.push('shield');
      break;
  }
  
  return aliases;
}

// Função para criar um SVG simples para um ícone de aba
function createTabIcon(isClose: boolean): string {
  if (isClose) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>`;
  } else {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14M5 12h14" />
    </svg>`;
  }
}

// Função para extrair apenas o elemento SVG de um arquivo SVG
async function readSvgFile(filePath: string): Promise<string> {
  // Tratamento especial para ícones de abas que são problemáticos
  if (filePath.includes('tabs/close_tab.svg')) {
    return createTabIcon(true);
  }
  if (filePath.includes('tabs/new_tab.svg')) {
    return createTabIcon(false);
  }
  
  const content = await readFile(filePath, 'utf8');
  
  // Extrai apenas o elemento SVG usando regex
  const svgMatch = content.match(/<svg[\s\S]*?<\/svg>/i);
  if (!svgMatch) {
    throw new Error(`Não foi possível encontrar o elemento SVG em ${filePath}`);
  }
  
  // Limpa o SVG e converte atributos para camelCase para React
  return svgMatch[0]
    .replace(/<!--.*?-->/gs, '') // Remove comentários
    .replace(/\n\s*/g, ' ') // Remove quebras de linha e espaços extras
    .replace(/xmlns(:\w+)?=".*?"/g, '') // Remove namespaces
    .replace(/version=".*?"/g, '') // Remove versão
    .replace(/id=".*?"/g, '') // Remove IDs
    .replace(/sodipodi:.*?=".*?"/g, '') // Remove atributos sodipodi
    .replace(/inkscape:.*?=".*?"/g, '') // Remove atributos inkscape
    .replace(/borderopacity=".*?"/g, '') // Remove borderopacity
    .replace(/pagecolor=".*?"/g, '') // Remove pagecolor
    .replace(/inkscape:[^=]*="[^"]*"/g, '') // Remove todos os atributos inkscape
    .replace(/sodipodi:[^=]*="[^"]*"/g, '') // Remove todos os atributos sodipodi
    .replace(/style="[^"]*"/g, '') // Remove atributos de estilo
    .replace(/stroke="#[0-9a-fA-F]{3,6}"/gi, 'stroke="currentColor"') // Assegura uso de currentColor
    .replace(/stroke-width/g, 'strokeWidth')
    .replace(/stroke-linecap/g, 'strokeLinecap')
    .replace(/stroke-linejoin/g, 'strokeLinejoin')
    .replace(/fill-rule/g, 'fillRule')
    .replace(/clip-rule/g, 'clipRule')
    .replace(/fill-opacity/g, 'fillOpacity')
    .trim();
}

// Função para percorrer diretórios recursivamente
async function walkDirectory(dir: string): Promise<string[]> {
  const files: string[] = [];
  if (!fs.existsSync(dir)) return files;
  const entries = await readdir(dir);
  
  for (const entry of entries) {
    const fullPath = path.join(dir, entry);
    const stats = await stat(fullPath);
    
    if (stats.isDirectory()) {
      const subFiles = await walkDirectory(fullPath);
      files.push(...subFiles);
    } else if (stats.isFile() && entry.endsWith('.svg')) {
      files.push(fullPath);
    }
  }
  
  return files;
}

// Função principal
async function generateIconsCode() {
  try {
    // Encontra todos os arquivos SVG
    const svgFiles = await walkDirectory(ICONS_DIR);
    
    // Agrupa ícones por categoria
    const iconsByCategory: Record<string, { path: string; name: string }[]> = {};
    const registeredNames = new Set<string>();
    
    for (const filePath of svgFiles) {
      const relativePath = path.relative(ICONS_DIR, filePath);
      const category = path.dirname(relativePath);
      const iconName = fileNameToIconName(path.basename(relativePath));
      
      if (!iconsByCategory[category]) {
        iconsByCategory[category] = [];
      }
      
      iconsByCategory[category].push({
        path: filePath,
        name: iconName
      });
      registeredNames.add(iconName);
    }
    
    // Gera o código para cada categoria
    let iconRegistrations = '';
    
    for (const [category, icons] of Object.entries(iconsByCategory)) {
      iconRegistrations += `\n// ${category === '.' ? 'General' : category}\n`;
      
      for (const icon of icons) {
        const svgContent = await readSvgFile(icon.path);
        const aliases = generateAliases(icon.name);
        aliases.forEach(a => registeredNames.add(a));
        
        iconRegistrations += `registerIcon(['${aliases.join("', '")}'], \n  ${svgContent}\n);\n`;
      }
    }

    // Registra built-in icons que não foram registrados pelos arquivos
    iconRegistrations += `\n// Core Built-in Icons\n`;
    for (const [key, iconDef] of Object.entries(BUILTIN_ICONS)) {
      if (!registeredNames.has(key)) {
        iconRegistrations += `registerIcon(['${iconDef.aliases.join("', '")}'], \n  ${iconDef.svg}\n);\n`;
      }
    }
    
    // Escreve o arquivo final
    const finalContent = HEADER_TEMPLATE + iconRegistrations + FOOTER_TEMPLATE;
    await writeFile(ICON_COMPONENT_PATH, finalContent);
    
    console.log(t('icons.updated'));
  } catch (error) {
    console.error('Erro ao gerar código de ícones:', error);
  }
}

// Executa o script
generateIconsCode();

