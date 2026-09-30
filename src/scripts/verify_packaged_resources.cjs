/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('node:fs');
const path = require('node:path');

const [platform, arch] = process.argv.slice(2);
if (!['darwin', 'win32', 'linux'].includes(platform) || !['arm64', 'x64'].includes(arch)) {
  console.error('Usage: node verify_packaged_resources.cjs <darwin|win32|linux> <arm64|x64>');
  process.exit(2);
}
if ((platform === 'darwin' && arch !== 'arm64') || (platform !== 'darwin' && arch !== 'x64')) {
  throw new Error(`Unsupported release target: ${platform}-${arch}`);
}

const root = path.resolve(__dirname, '../..');
const outputDir = path.join(root, 'release');
const appCandidates = platform === 'darwin'
  ? [path.join(outputDir, `mac-${arch}`, 'Oyvyo.app', 'Contents', 'Resources')]
  : [path.join(outputDir, platform === 'win32' ? 'win-unpacked' : 'linux-unpacked', 'resources')];
const resourcesDir = appCandidates.find((candidate) => fs.existsSync(candidate));
if (!resourcesDir) throw new Error(`Packaged application not found: ${appCandidates.join(', ')}`);

const binDir = path.join(resourcesDir, 'bin');
const llamaDir = path.join(binDir, 'llama');
const onnxDir = path.join(binDir, 'onnxruntime');
const sidecar = path.join(binDir, platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent');
const llamaServer = path.join(llamaDir, platform === 'win32' ? 'llama-server.exe' : 'llama-server');
const onnxLibrary = path.join(onnxDir, platform === 'darwin'
  ? 'libonnxruntime.1.30.0.dylib'
  : platform === 'win32' ? 'onnxruntime.dll' : 'libonnxruntime.so.1');
for (const required of [sidecar, llamaServer, onnxLibrary, path.join(llamaDir, 'LICENSE'), path.join(onnxDir, 'LICENSE'), path.join(onnxDir, 'ThirdPartyNotices.txt')]) {
  if (!fs.existsSync(required) || !fs.statSync(required).isFile()) {
    throw new Error(`Required packaged runtime resource is missing: ${path.relative(resourcesDir, required)}`);
  }
}

if (platform !== 'win32') {
  for (const executable of [sidecar, llamaServer]) {
    if ((fs.statSync(executable).mode & 0o111) === 0) {
      throw new Error(`Packaged runtime is not executable: ${path.relative(resourcesDir, executable)}`);
    }
  }
}

const llamaManifest = JSON.parse(fs.readFileSync(path.join(llamaDir, 'oyvyo-runtime-manifest.json'), 'utf8'));
const onnxManifest = JSON.parse(fs.readFileSync(path.join(onnxDir, 'oyvyo-runtime-manifest.json'), 'utf8'));
if (llamaManifest.runtime !== 'llama.cpp' || llamaManifest.release !== 'b10964' ||
    llamaManifest.platform !== platform || llamaManifest.arch !== arch || llamaManifest.executable !== path.basename(llamaServer)) {
  throw new Error('Packaged llama.cpp manifest does not match the requested target.');
}
if (onnxManifest.runtime !== 'onnxruntime' || onnxManifest.target !== `${platform}-${arch}` ||
    onnxManifest.binary !== path.basename(onnxLibrary)) {
  throw new Error('Packaged ONNX Runtime manifest does not match the requested target.');
}

const packagedFiles = [];
const visit = (directory) => {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) visit(filePath);
    else packagedFiles.push(path.relative(resourcesDir, filePath));
  }
};
visit(binDir);
const forbiddenLlamaTools = packagedFiles.filter((relative) => /(?:^|\/)(?:llama-cli|llama-bench|llama-quantize|llama-gguf-split)(?:\.exe)?$/.test(relative));
if (forbiddenLlamaTools.length) throw new Error(`Unused llama.cpp CLI tools were packaged: ${forbiddenLlamaTools.join(', ')}`);
if (packagedFiles.some((relative) => /(?:^|\/)oyvyo-core\.node$/.test(relative))) {
  throw new Error('The retired N-API addon is still present in the packaged application.');
}

console.log(`Packaged resources verified for ${platform}-${arch} (${packagedFiles.length} files).`);
