const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const esbuild = require('esbuild');

const mode = process.argv[2] || 'release';
if (!['dev', 'release'].includes(mode)) throw new Error(`Unsupported UI build mode: ${mode}`);

execFileSync('npm', ['run', 'copy:ui'], { stdio: 'inherit' });

const output = path.resolve('dist/ui/bundle.js');
if (mode === 'release') {
  for (const file of [output, `${output}.map`, output.replace(/\.js$/, '.css'), output.replace(/\.js$/, '.css.map')]) {
    try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

esbuild.build({
  entryPoints: ['src/ui/index.tsx'],
  bundle: true,
  outfile: output,
  format: 'esm',
  loader: { '.ts': 'ts', '.tsx': 'tsx', '.css': 'css' },
  sourcemap: mode === 'dev' ? true : false,
  minify: mode === 'release',
  treeShaking: true,
  define: mode === 'release' ? { 'process.env.NODE_ENV': JSON.stringify('production') } : {},
  logLevel: 'info',
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

const pdfAssets = path.resolve('dist/pdf_reader');
fs.cpSync(path.resolve('src/pdf_reader'), pdfAssets, { recursive: true });
const pdfPackage = path.dirname(require.resolve('pdfjs-dist/package.json'));
for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  fs.copyFileSync(path.join(pdfPackage, 'build', name), path.join(pdfAssets, name));
}
for (const name of ['cmaps', 'standard_fonts', 'LICENSE']) {
  fs.cpSync(path.join(pdfPackage, name), path.join(pdfAssets, name), { recursive: true });
}
