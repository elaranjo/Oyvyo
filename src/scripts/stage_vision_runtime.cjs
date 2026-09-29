const fs = require('node:fs');
const path = require('node:path');

const [platform, arch] = process.argv.slice(2);
const supported = new Set(['darwin:arm64', 'win32:x64', 'linux:x64']);
if (!platform || !arch || !supported.has(`${platform}:${arch}`)) {
  console.error('Uso: node stage_vision_runtime.cjs <darwin|win32|linux> <arm64|x64>');
  process.exit(2);
}

const executable = platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const source = path.resolve(__dirname, '../../vendor/llama-runtime', `${platform}-${arch}`);
const destination = path.resolve(__dirname, '../../build-resources/llama-runtime');
if (!fs.existsSync(path.join(source, executable))) {
  console.error(`Runtime visual para ${platform}-${arch} ausente: ${path.join(source, executable)}`);
  console.error('Inclua o pacote oficial do llama.cpp nesta pasta antes de gerar o instalador.');
  process.exit(1);
}

fs.rmSync(destination, { recursive: true, force: true });
fs.mkdirSync(destination, { recursive: true });
fs.cpSync(source, destination, { recursive: true });
if (platform !== 'win32') fs.chmodSync(path.join(destination, executable), 0o755);
console.log(`Runtime visual ${platform}-${arch} preparado para inclusão no instalador.`);
