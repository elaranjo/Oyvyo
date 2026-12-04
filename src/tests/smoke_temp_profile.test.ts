import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const requireLocal = createRequire(path.join(process.cwd(), 'package.json'));
const { TEMP_PROFILE_PREFIX, createSmokeProfile, removeSmokeProfile } = requireLocal('./src/scripts/smoke_temp_profile.cjs');
const roots: string[] = [];
const tempRoot = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-smoke-profile-test-'));
  roots.push(root);
  return root;
};
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

describe('packaged smoke temporary profile lifecycle', () => {
  it('creates a private owned profile and removes only that profile', () => {
    const root = tempRoot();
    const created = createSmokeProfile('--temp-profile', root);
    expect(created).toMatchObject({ owned: true, tempRoot: root });
    expect(path.basename(created.profile).startsWith(TEMP_PROFILE_PREFIX)).toBe(true);
    expect(fs.statSync(created.profile).mode & 0o777).toBe(0o700);
    expect(removeSmokeProfile(created.profile, created)).toBe(true);
    expect(fs.existsSync(created.profile)).toBe(false);
  });

  it('never removes a caller-owned profile', () => {
    const root = tempRoot();
    const profile = path.join(root, 'caller-profile');
    fs.mkdirSync(profile);
    const created = createSmokeProfile(profile, root);
    expect(created.owned).toBe(false);
    expect(removeSmokeProfile(created.profile, created)).toBe(false);
    expect(fs.existsSync(profile)).toBe(true);
  });

  it('refuses owned cleanup outside the temporary root', () => {
    const root = tempRoot();
    const created = createSmokeProfile('--temp-profile', root);
    expect(() => removeSmokeProfile(path.join(root, 'other'), created)).toThrow('temporary_smoke_profile_outside_owned_root');
    expect(fs.existsSync(created.profile)).toBe(true);
  });

  it('does not delete an unregistered directory even when its name matches the reserved prefix', () => {
    const root = tempRoot();
    const impostor = path.join(root, `${TEMP_PROFILE_PREFIX}impostor`);
    fs.mkdirSync(impostor);
    expect(() => removeSmokeProfile(impostor, { owned: true, tempRoot: root })).toThrow('temporary_smoke_profile_not_owned');
    expect(fs.existsSync(impostor)).toBe(true);
  });
});
