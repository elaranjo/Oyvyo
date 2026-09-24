import fs from 'fs';
import path from 'path';

const crateDir = path.resolve(__dirname, '../../crates/oyvyo-core');
const targetDir = path.join(crateDir, 'target/release');
const destFile = path.join(crateDir, 'oyvyo-core.node');

// Possíveis extensões dependendo do SO (macOS: .dylib, Linux: .so, Windows: .dll)
const candidates = [
  path.join(targetDir, 'liboyvyo_core.dylib'),
  path.join(targetDir, 'liboyvyo_core.so'),
  path.join(targetDir, 'oyvyo_core.dll'),
];

let found = false;
for (const cand of candidates) {
  if (fs.existsSync(cand)) {
    fs.copyFileSync(cand, destFile);
    console.log(`✅ [build:native] Binário nativo copiado com sucesso para: ${destFile}`);
    found = true;
    break;
  }
}

if (!found) {
  console.warn('⚠️ [build:native] Nenhum binário compilado foi encontrado em target/release. Verifique o build do cargo.');
}
