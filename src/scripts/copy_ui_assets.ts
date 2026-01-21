import fs from 'fs';
import path from 'path';
import { t } from '../i18n/i18n';

const sourceHtml = path.resolve(__dirname, '../ui/index.html');
const sourceAssets = path.resolve(__dirname, '../ui/assets');
const targetDir = path.resolve(process.cwd(), 'dist/ui');
const targetAssets = path.join(targetDir, 'assets');

if (!fs.existsSync(sourceHtml)) {
  throw new Error(t('error.ui_entry_point_missing'));
}

// Copy HTML
fs.mkdirSync(targetDir, { recursive: true });
fs.copyFileSync(sourceHtml, path.join(targetDir, 'index.html'));

// Copy assets (icons, etc.) if they exist
if (fs.existsSync(sourceAssets)) {
  const copyRecursive = (src: string, dest: string) => {
    if (!fs.existsSync(src)) return;
    
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
      fs.mkdirSync(dest, { recursive: true });
      const entries = fs.readdirSync(src);
      for (const entry of entries) {
        copyRecursive(path.join(src, entry), path.join(dest, entry));
      }
    } else {
      fs.copyFileSync(src, dest);
    }
  };
  
  copyRecursive(sourceAssets, targetAssets);
}
