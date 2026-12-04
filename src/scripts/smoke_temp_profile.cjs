const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TEMP_PROFILE_PREFIX = 'oyvyo-smoke-profile-';
const ownedProfiles = new Set();

function createSmokeProfile(argument, tempRoot = os.tmpdir()) {
  if (argument !== '--temp-profile') {
    if (typeof argument !== 'string' || !argument.trim()) throw new Error('isolated_user_data_dir_required');
    return { profile: path.resolve(argument), owned: false, tempRoot: path.resolve(tempRoot) };
  }
  const root = path.resolve(tempRoot);
  const profile = fs.mkdtempSync(path.join(root, TEMP_PROFILE_PREFIX));
  try {
    fs.chmodSync(profile, 0o700);
  } catch (error) {
    try { fs.rmSync(profile, { recursive: true, force: false }); } catch { /* Preserve the original permission error. */ }
    throw error;
  }
  ownedProfiles.add(profile);
  return { profile, owned: true, tempRoot: root };
}

function removeSmokeProfile(profile, { owned, tempRoot = os.tmpdir() } = {}) {
  if (owned !== true) return false;
  const root = path.resolve(tempRoot);
  const candidate = path.resolve(profile);
  if (path.dirname(candidate) !== root || !path.basename(candidate).startsWith(TEMP_PROFILE_PREFIX)) {
    throw new Error('temporary_smoke_profile_outside_owned_root');
  }
  if (!ownedProfiles.has(candidate)) throw new Error('temporary_smoke_profile_not_owned');
  const stat = fs.lstatSync(candidate);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('temporary_smoke_profile_not_directory');
  fs.rmSync(candidate, { recursive: true, force: false });
  ownedProfiles.delete(candidate);
  return true;
}

module.exports = { TEMP_PROFILE_PREFIX, createSmokeProfile, removeSmokeProfile };
