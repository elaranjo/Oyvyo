const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('This fixture requires a native macOS arm64 sidecar.');
const source = path.resolve(process.argv[2] || 'target/debug/oyvyo-agent');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-package-resource-test-'));
try {
  const bin = path.join(root, 'mac-arm64', 'Oyvyo.app', 'Contents', 'Resources', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.copyFileSync(source, path.join(bin, 'oyvyo-agent')); fs.chmodSync(path.join(bin, 'oyvyo-agent'), 0o755);
  const verify = () => spawnSync(process.execPath, ['src/scripts/verify_packaged_resources.cjs', 'darwin', 'arm64', root], { encoding: 'utf8' });
  const good = verify(); assert.equal(good.status, 0, good.stderr);
  for (const runtime of ['llama', 'onnxruntime']) {
    const directory = path.join(bin, runtime); fs.mkdirSync(directory);
    const invalid = verify(); assert.notEqual(invalid.status, 0); assert.match(invalid.stderr, /Disabled runtime directory/);
    fs.rmSync(directory, { recursive: true });
  }
  fs.rmSync(path.join(bin, 'oyvyo-agent'));
  const missing = verify(); assert.notEqual(missing.status, 0); assert.match(missing.stderr, /sidecar is missing/);
  console.log(JSON.stringify({ passed: true, nativeSidecar: true, disabledRuntimeDirectoriesRejected: 2, missingSidecarRejected: true, packagedApp: false }));
} finally { fs.rmSync(root, { recursive: true, force: true }); }
