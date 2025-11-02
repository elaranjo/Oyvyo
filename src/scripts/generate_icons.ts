import fs from 'fs';
import path from 'path';
import { promisify } from 'util';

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
      {React.cloneElement(icon as React.ReactElement, {
        width: size,
        height: size,
      })}
    </div>
  );
};

export default Icon;
`;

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
    return `<svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="6" width="12" height="12" rx="2" />
      <rect x="9" y="4" width="12" height="12" rx="2" />
      <path d="M16.5 6l2.5 2.5M19 6l-2.5 2.5" />
    </svg>`;
  } else {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="#00BCD4" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="6" width="12" height="12" rx="2" />
      <rect x="9" y="4" width="12" height="12" rx="2" />
      <path d="M15 10h6M18 7v6" />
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
    // Verifica se o diretório de ícones existe
    if (!fs.existsSync(ICONS_DIR)) {
      console.error(`Diretório de ícones não encontrado: ${ICONS_DIR}`);
      console.log('Certifique-se de executar o build primeiro para copiar os assets.');
      return;
    }

    // Encontra todos os arquivos SVG
    const svgFiles = await walkDirectory(ICONS_DIR);
    
    // Agrupa ícones por categoria
    const iconsByCategory: Record<string, { path: string; name: string }[]> = {};
    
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
    }
    
    // Gera o código para cada categoria
    let iconRegistrations = '';
    
    for (const [category, icons] of Object.entries(iconsByCategory)) {
      iconRegistrations += `\n// ${category === '.' ? 'General' : category}\n`;
      
      for (const icon of icons) {
        const svgContent = await readSvgFile(icon.path);
        const aliases = generateAliases(icon.name);
        
        iconRegistrations += `registerIcon(['${aliases.join("', '")}'], \n  ${svgContent}\n);\n`;
      }
    }
    
    // Escreve o arquivo final
    const finalContent = HEADER_TEMPLATE + iconRegistrations + FOOTER_TEMPLATE;
    await writeFile(ICON_COMPONENT_PATH, finalContent);
    
    console.log(`✅ Componente de ícones atualizado com ${svgFiles.length} ícones.`);
  } catch (error) {
    console.error('Erro ao gerar código de ícones:', error);
  }
}

// Executa o script
generateIconsCode();
