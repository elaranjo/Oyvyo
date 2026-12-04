import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const asar = createRequire(path.resolve('package.json'))('@electron/asar');
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function syntheticHeader(platform: string): Buffer {
  const bytes = Buffer.alloc(platform === 'win32' ? 4096 : 64);
  if (platform === 'darwin') { bytes.writeUInt32LE(0xfeedfacf, 0); bytes.writeUInt32LE(0x0100000c, 4); }
  else if (platform === 'linux') { bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]); bytes.writeUInt16LE(62, 18); }
  else {
    bytes.write('MZ'); bytes.writeUInt32LE(128, 60); bytes.write('PE\0\0', 128, 'ascii');
    bytes.writeUInt16LE(0x8664, 132); bytes.writeUInt16LE(1, 134); bytes.writeUInt16LE(240, 148);
    bytes.writeUInt16LE(0x20b, 152); bytes.writeUInt32LE(512, 212); bytes.writeUInt32LE(16, 260);
    bytes.writeUInt32LE(0x1000, 404); bytes.writeUInt32LE(3584, 408); bytes.writeUInt32LE(512, 412);
  }
  return bytes;
}

describe('packaged inference artifact gate across target layouts', () => {
  it.each(['darwin', 'linux', 'win32'])('verifies staged sidecar, license and disabled runtimes in the %s layout without executing the synthetic binary', async platform => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-package-layout-')); roots.push(root);
    const resources = platform === 'darwin' ? path.join(root, 'mac-arm64/Oyvyo.app/Contents/Resources')
      : path.join(root, platform === 'win32' ? 'win-unpacked/resources' : 'linux-unpacked/resources');
    const bin = path.join(resources, 'bin'), source = path.join(root, 'archive-source');
    fs.mkdirSync(bin, { recursive: true }); fs.mkdirSync(source);
    const appRoot = platform === 'darwin' ? path.join(root, 'mac-arm64/Oyvyo.app')
      : path.join(root, platform === 'win32' ? 'win-unpacked' : 'linux-unpacked');
    const appExecutable = platform === 'darwin' ? path.join(appRoot, 'Contents/MacOS/Oyvyo')
      : path.join(appRoot, platform === 'win32' ? 'Oyvyo.exe' : 'oyvyo');
    fs.mkdirSync(path.dirname(appExecutable), { recursive: true });
    fs.writeFileSync(appExecutable, syntheticHeader(platform), { mode: 0o755 });
    fs.writeFileSync(path.join(bin, platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent'), syntheticHeader(platform), { mode: 0o755 });
    fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ license: 'MIT' }));
    const license = fs.readFileSync('LICENSE');
    fs.writeFileSync(path.join(source, 'LICENSE'), license);
    const archive = path.join(resources, 'app.asar');
    await asar.createPackage(source, archive);
    const manifestPath = path.join(root, 'resource-manifest.json');
    const verify = (withReport = false) => spawnSync(process.execPath, ['src/scripts/verify_packaged_resources.cjs', platform, platform === 'darwin' ? 'arm64' : 'x64', root], {
      encoding: 'utf8', env: { ...process.env, ...(withReport ? { OYVYO_PACKAGED_RESOURCE_REPORT: manifestPath } : {}) },
    });
    const initial = verify(); expect(initial.status, initial.stderr).toBe(0);
    const withManifest = verify(true); expect(withManifest.status, withManifest.stderr).toBe(0);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { schemaVersion: number; status: string; platform: string; arch: string; resources: Array<{ path: string; bytes: number; sha256: string }> };
    expect(manifest).toMatchObject({ schemaVersion: 1, status: 'verified', platform, arch: platform === 'darwin' ? 'arm64' : 'x64' });
    for (const artifact of [appExecutable, archive, path.join(bin, platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent')]) {
      const relativePath = path.relative(appRoot, artifact).split(path.sep).join('/');
      const entry = manifest.resources.find(resource => resource.path === relativePath);
      const bytes = fs.readFileSync(artifact);
      expect(entry).toMatchObject({ bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
    }

    fs.unlinkSync(path.join(source, 'LICENSE'));
    await asar.createPackage(source, archive);
    const missingLicense = verify(); expect(missingLicense.status).not.toBe(0); expect(missingLicense.stderr).toContain('Packaged LICENSE text is missing');
    fs.writeFileSync(path.join(source, 'LICENSE'), Buffer.concat([license, Buffer.from('\n')]));
    await asar.createPackage(source, archive);
    const changedLicense = verify(); expect(changedLicense.status).not.toBe(0); expect(changedLicense.stderr).toContain('LICENSE text does not match');
    fs.writeFileSync(path.join(source, 'LICENSE'), license);
    fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ license: 'Apache-2.0' }));
    await asar.createPackage(source, archive);
    const mismatchedDeclaration = verify(); expect(mismatchedDeclaration.status).not.toBe(0); expect(mismatchedDeclaration.stderr).toContain('license declaration does not match');
    fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ license: 'MIT' }));

    fs.writeFileSync(path.join(source, 'weights.gguf'), 'synthetic');
    await asar.createPackage(source, archive);
    const invalid = verify(); expect(invalid.status).not.toBe(0); expect(invalid.stderr).toContain('in app.asar');
  });
});
