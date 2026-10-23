import fs from 'fs';
import { t } from '../i18n/i18n';
import path from 'path';
import { spawn } from 'child_process';

const ICONS_DIR = path.resolve(process.cwd(), 'dist/ui/assets/icons/svg');
const GENERATE_SCRIPT = path.join(__dirname, 'generate_icons.ts');

// Função para executar o script de geração de ícones
function generateIcons() {
  console.log(t('icons.changed'));
  
  const child = spawn(process.execPath, [require.resolve('ts-node/dist/bin.js'), GENERATE_SCRIPT], {
    stdio: 'inherit',
  });
  
  child.on('close', (code) => {
    if (code === 0) {
      console.log(t('icons.updated'));
    } else {
      console.error(`❌ Erro ao atualizar componente de ícones (código ${code})`);
    }
  });
}

// Função para observar mudanças no diretório de ícones
function watchIconsDirectory() {
  if (!fs.existsSync(ICONS_DIR)) {
    console.error(`Diretório de ícones não encontrado: ${ICONS_DIR}`);
    console.log(t('assets.build_first'));
    return;
  }
  
  console.log(`👀 Observando alterações no diretório de ícones: ${ICONS_DIR}`);
  
  // Gera os ícones na inicialização
  generateIcons();
  
  // Observa mudanças no diretório
  fs.watch(ICONS_DIR, { recursive: true }, (eventType, filename) => {
    if (filename && filename.endsWith('.svg')) {
      generateIcons();
    }
  });
}

// Inicia o observador
watchIconsDirectory();
