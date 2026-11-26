const fs = require('node:fs');
const path = require('node:path');
const { assertRuntimeArchitecture, assertMicrosoftRuntimeClosure } = require('./runtime_binary_preflight.cjs');

const [platform, arch, outputDirectory] = process.argv.slice(2);
if (!['darwin', 'win32', 'linux'].includes(platform) || !['arm64', 'x64'].includes(arch) ||
    (platform === 'darwin' ? arch !== 'arm64' : arch !== 'x64')) {
  throw new Error('Usage: node verify_packaged_resources.cjs <darwin arm64|win32 x64|linux x64> [release-directory]');
}
const root = path.resolve(__dirname, '../..');
const outputDir = outputDirectory === undefined ? path.join(root, 'release') : path.resolve(outputDirectory);
const resourcesDir = platform === 'darwin'
  ? path.join(outputDir, `mac-${arch}`, 'Oyvyo.app', 'Contents', 'Resources')
  : path.join(outputDir, platform === 'win32' ? 'win-unpacked' : 'linux-unpacked', 'resources');
const binDir = path.join(resourcesDir, 'bin');
const sidecar = path.join(binDir, platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent');
if (!fs.existsSync(sidecar) || !fs.statSync(sidecar).isFile()) throw new Error('Packaged agent sidecar is missing.');
if (platform !== 'win32' && (fs.statSync(sidecar).mode & 0o111) === 0) throw new Error('Packaged sidecar is not executable.');
assertRuntimeArchitecture(sidecar, platform, arch);
if (platform === 'win32') assertMicrosoftRuntimeClosure(sidecar, [binDir]);
for (const disabledRuntime of ['llama', 'onnxruntime']) {
  if (fs.existsSync(path.join(binDir, disabledRuntime))) throw new Error(`Disabled runtime directory is packaged: ${disabledRuntime}`);
}
const packagedFiles = [];
function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Packaged bin contains a symbolic link.');
    if (entry.isDirectory()) visit(absolute);
    else if (entry.isFile()) packagedFiles.push(path.relative(binDir, absolute).split(path.sep).join('/'));
  }
}
visit(binDir);
const forbidden = packagedFiles.filter(file => /(?:^|\/)(?:llama(?:-server|-cli|-bench|-quantize|-gguf-split)?(?:\.exe)?|onnxruntime(?:\.dll)?|libonnxruntime[^/]*|oyvyo-core\.node)$/i.test(file));
if (forbidden.length) throw new Error(`Disabled model runtimes or retired addons are packaged: ${forbidden.join(', ')}`);
console.log(`Packaged sidecar verified for ${platform}-${arch} (${packagedFiles.length} files; embedded model runtimes absent).`);
