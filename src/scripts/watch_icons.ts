import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

const ICONS_DIR = path.join(__dirname, '../../dist/ui/assets/icons/svg');
const GENERATE_SCRIPT = path.join(__dirname, 'generate_icons.ts');

// Função para executar o script de geração de ícones
function generateIcons() {
  console.log('🔄 Detectada alteração nos ícones. Atualizando componente...');
  
  const process = spawn('ts-node', [GENERATE_SCRIPT], {
    stdio: 'inherit',
    shell: true
  });
  
  process.on('close', (code) => {
    if (code === 0) {
      console.log('✅ Componente de ícones atualizado com sucesso!');
    } else {
      console.error(`❌ Erro ao atualizar componente de ícones (código ${code})`);
    }
  });
}

// Função para observar mudanças no diretório de ícones
function watchIconsDirectory() {
  if (!fs.existsSync(ICONS_DIR)) {
    console.error(`Diretório de ícones não encontrado: ${ICONS_DIR}`);
    console.log('Certifique-se de executar o build primeiro para copiar os assets.');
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
