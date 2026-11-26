const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { assertRuntimeArchitecture } = require('./runtime_binary_preflight.cjs');

const TARGETS = {
  'darwin-arm64': {
    source: 'darwin/arm64/libonnxruntime.1.30.0.dylib',
    output: 'libonnxruntime.1.30.0.dylib',
    sha256: '685d2be5dba1309c89d3a5324b7fd06a5c42f1a61bfea32d14c4cc28d072121d',
  },
  'win32-x64': {
    source: 'win32/x64/onnxruntime.dll',
    output: 'onnxruntime.dll',
    sha256: '508c362f5673483dd3a086379c392795b2e42d10d5e6f3f90ebd7ac21c97af67',
  },
  'linux-x64': {
    source: 'linux/x64/libonnxruntime.so.1',
    output: 'libonnxruntime.so.1',
    sha256: 'ffb75a925ba05e47b235bb66e3e3911714a80b328a9c9425539feb204aa32a23',
  },
};
const LICENSES = {
  LICENSE: '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c',
  'ThirdPartyNotices.txt': '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3',
};

async function main() {
  const [platform, arch, resourcesParent] = process.argv.slice(2);
  const target = `${platform}-${arch}`;
  const artifact = TARGETS[target];
  if (!artifact) throw new Error(`Unsupported ONNX Runtime target: ${target}`);
  const root = path.resolve(__dirname, '../..');
  const packageDir = path.join(root, 'node_modules/onnxruntime-node');
  const declaredVersion = require(path.join(packageDir, 'package.json')).version;
  if (declaredVersion !== '1.30.0') throw new Error(`Unexpected ONNX Runtime package version: ${declaredVersion}`);
  const source = path.join(packageDir, 'bin/napi-v6', artifact.source);
  const bytes = fs.readFileSync(source);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  if (digest !== artifact.sha256) throw new Error(`ONNX Runtime binary SHA-256 mismatch for ${target}`);

  assertRuntimeArchitecture(source, platform, arch);
  const outputDir = path.join(resourcesParent === undefined ? path.join(root, 'build-resources') : path.resolve(resourcesParent), 'onnxruntime');
  const stageDir = `${outputDir}.stage-${process.pid}`;
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });
  fs.writeFileSync(path.join(stageDir, artifact.output), bytes, { mode: platform === 'win32' ? 0o644 : 0o755 });
  for (const [name, expected] of Object.entries(LICENSES)) {
    const response = await fetch(`https://raw.githubusercontent.com/microsoft/onnxruntime/v1.30.0/${name}`);
    if (!response.ok) throw new Error(`Could not retrieve ONNX Runtime ${name} (${response.status})`);
    const license = Buffer.from(await response.arrayBuffer());
    if (crypto.createHash('sha256').update(license).digest('hex') !== expected) throw new Error(`ONNX Runtime ${name} SHA-256 mismatch`);
    fs.writeFileSync(path.join(stageDir, name), license);
  }
  const files = {};
  for (const name of [artifact.output, ...Object.keys(LICENSES)]) {
    const filePath = path.join(stageDir, name);
    files[name] = {
      sizeBytes: fs.statSync(filePath).size,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex'),
    };
  }
  fs.writeFileSync(path.join(stageDir, 'oyvyo-runtime-manifest.json'), `${JSON.stringify({
    runtime: 'onnxruntime', version: declaredVersion, target,
    binary: artifact.output, binarySizeBytes: bytes.length, binarySha256: digest,
    sourcePackage: 'onnxruntime-node@1.30.0 (native runtime library only)',
    licenseSha256: LICENSES.LICENSE,
    thirdPartyNoticesSha256: LICENSES['ThirdPartyNotices.txt'],
    files,
  }, null, 2)}\n`);
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.renameSync(stageDir, outputDir);
  console.log(`Verified ONNX Runtime 1.30.0 staged for ${target}.`);
}

main().catch((error) => {
  console.error(`Unable to stage ONNX Runtime: ${error.message}`);
  process.exitCode = 1;
});
