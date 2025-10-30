import fs from 'fs';
import path from 'path';

const sourceHtml = path.resolve(__dirname, '../ui/index.html');
const targetDir = path.resolve(process.cwd(), 'dist/ui');

if (!fs.existsSync(sourceHtml)) {
  throw new Error('UI entry point not found. Expected src/ui/index.html');
}

fs.mkdirSync(targetDir, { recursive: true });
fs.copyFileSync(sourceHtml, path.join(targetDir, 'index.html'));
