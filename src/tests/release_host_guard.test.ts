import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const guardPath = path.resolve(process.cwd(), 'src/scripts/assert_release_host.cjs');
const currentArch = process.arch === 'arm64' ? 'arm64' : 'x64';

describe('release host guard', () => {
  it('accepts the current host target', () => {
    const result = spawnSync(process.execPath, [guardPath, process.platform, currentArch], { encoding: 'utf8' });
    expect(result.status).toBe(0);
  });

  it('rejects a foreign target before native artifacts can be packaged', () => {
    const foreignPlatform = process.platform === 'win32' ? 'darwin' : 'win32';
    const result = spawnSync(process.execPath, [guardPath, foreignPlatform, 'x64'], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('exige host nativo compatível');
  });
});
