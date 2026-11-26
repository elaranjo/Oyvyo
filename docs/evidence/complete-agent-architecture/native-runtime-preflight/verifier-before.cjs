const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const LLAMA_ARCHIVE_HASHES = {
  'darwin-arm64': '6dd79d687754c2e6dd93fe3b921d26b05cff23e23283b7bcd6cbb79ba52e0d79',
  'win32-x64': '99154bbdcec5a62b8d45884b016830699e29cf1464536edcc542a69b42349e7d',
  'linux-x64': '81b133a0cd266851ebbe3eea21edf87e045d381699026a620cf1387f0cf55fe3',
};
const ONNX_BINARY_HASHES = {
  'darwin-arm64': '685d2be5dba1309c89d3a5324b7fd06a5c42f1a61bfea32d14c4cc28d072121d',
  'win32-x64': '508c362f5673483dd3a086379c392795b2e42d10d5e6f3f90ebd7ac21c97af67',
  'linux-x64': 'ffb75a925ba05e47b235bb66e3e3911714a80b328a9c9425539feb204aa32a23',
};

function verifyManifestFiles(directory, manifest, label) {
  if (!manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) {
    throw new Error(`${label} runtime manifest has no file inventory.`);
  }

  const expectedPaths = Object.keys(manifest.files).sort();
  const actualPaths = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const filePath = path.join(current, entry.name);
      if (entry.isDirectory()) visit(filePath);
      else if (entry.isSymbolicLink()) {
        throw new Error(label + ' runtime contains a symbolic link: ' + path.relative(directory, filePath));
      } else if (entry.isFile() && entry.name !== 'oyvyo-runtime-manifest.json') {
        actualPaths.push(path.relative(directory, filePath).split(path.sep).join('/'));
      }
    }
  };
  visit(directory);
  actualPaths.sort();
  if (JSON.stringify(actualPaths) !== JSON.stringify(expectedPaths)) {
    throw new Error(`${label} runtime file inventory does not match the staged package.`);
  }

  for (const relative of expectedPaths) {
    if (relative.startsWith('/') || relative.split('/').includes('..')) {
      throw new Error(`${label} runtime manifest contains an unsafe path.`);
    }
    const filePath = path.join(directory, ...relative.split('/'));
    const bytes = fs.readFileSync(filePath);
    const entry = manifest.files[relative];
    const digest = crypto.createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== entry.sizeBytes || digest !== entry.sha256) {
      throw new Error(`${label} runtime file failed its size or SHA-256 check: ${relative}`);
    }
  }
}

const [platform, arch, outputDirectory] = process.argv.slice(2);
if (!['darwin', 'win32', 'linux'].includes(platform) || !['arm64', 'x64'].includes(arch)) {
  console.error('Usage: node verify_packaged_resources.cjs <darwin|win32|linux> <arm64|x64> [release-directory]');
  process.exit(2);
}
if ((platform === 'darwin' && arch !== 'arm64') || (platform !== 'darwin' && arch !== 'x64')) {
  throw new Error(`Unsupported release target: ${platform}-${arch}`);
}

const root = path.resolve(__dirname, '../..');
const outputDir = outputDirectory === undefined ? path.join(root, 'release') : path.resolve(outputDirectory);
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
if (llamaManifest.runtime !== 'llama.cpp' || llamaManifest.release !== 'b11800' ||
    llamaManifest.platform !== platform || llamaManifest.arch !== arch || llamaManifest.executable !== path.basename(llamaServer)) {
  throw new Error('Packaged llama.cpp manifest does not match the requested target.');
}
if (llamaManifest.archiveSha256 !== LLAMA_ARCHIVE_HASHES[`${platform}-${arch}`]) {
  throw new Error('Packaged llama.cpp archive hash is not on the approved target list.');
}
if (onnxManifest.runtime !== 'onnxruntime' || onnxManifest.version !== '1.30.0' ||
    onnxManifest.target !== `${platform}-${arch}` ||
    onnxManifest.binary !== path.basename(onnxLibrary)) {
  throw new Error('Packaged ONNX Runtime manifest does not match the requested target.');
}
if (onnxManifest.binarySha256 !== ONNX_BINARY_HASHES[`${platform}-${arch}`]) {
  throw new Error('Packaged ONNX Runtime binary hash is not on the approved target list.');
}
verifyManifestFiles(llamaDir, llamaManifest, 'llama.cpp');
verifyManifestFiles(onnxDir, onnxManifest, 'ONNX Runtime');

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
