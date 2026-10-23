/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
async function fetchText(url, accept = 'text/plain') {
  let response;
  try {
    response = await fetch(url, {
      headers: { accept, 'user-agent': 'oyvyo-dependency-support-check' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new Error('Could not check ' + url + ': ' + (error instanceof Error ? error.message : String(error)));
  }
  if (!response.ok) throw new Error(url + ' returned HTTP ' + response.status);
  return response.text();
}

function normalizeVersion(value) {
  return value.trim().replace(/^v/, '').split(' ')[0];
}

function prereleaseVersion(value) {
  return /-(?:alpha|beta|rc|dev|preview)(?:[.-]|\d|$)/i.test(value.split('+')[0]);
}

function validReviewRecord(entry, now) {
  const date = new Date(entry.reviewBy);
  return Boolean(entry.owner && entry.condition && entry.rationale &&
    /^\d{4}-\d{2}-\d{2}$/.test(entry.reviewBy ?? '') &&
    !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === entry.reviewBy &&
    entry.reviewBy >= now.toISOString().slice(0, 10));
}

function checkPrereleasePolicy() {
  const policy = JSON.parse(fs.readFileSync(path.join(root, 'dependency-support-policy.json'), 'utf8'));
  if (policy.schemaVersion !== 1 || !Array.isArray(policy.prereleaseExceptions)) {
    throw new Error('dependency-support-policy.json has an unsupported schema.');
  }
  const now = new Date();
  const expected = new Map();
  for (const exception of policy.prereleaseExceptions) {
    const key = [exception.ecosystem, exception.package, exception.version, exception.path].join('|');
    if (expected.has(key)) throw new Error('Duplicate prerelease exception: ' + key);
    if (!validReviewRecord(exception, now)) {
      throw new Error('Prerelease exception is expired or missing ownership and review details: ' + key);
    }
    expected.set(key, exception);
  }

  const packageLock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const npmPrereleases = Object.entries(packageLock.packages ?? {})
    .filter(([packagePath, entry]) => packagePath && entry.version && prereleaseVersion(entry.version))
    .map(([packagePath, entry]) => ({
      ecosystem: 'npm', package: entry.name ?? packagePath.slice(packagePath.lastIndexOf('node_modules/') + 13),
      version: entry.version, path: packagePath, developmentOnly: entry.dev === true,
    }));
  const cargoLock = fs.readFileSync(path.join(root, 'Cargo.lock'), 'utf8');
  const cargoPrereleases = cargoLock.split('[[package]]').slice(1).flatMap((block) => {
    const packageName = block.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
    const version = block.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
    return packageName && version && prereleaseVersion(version)
      ? [{ ecosystem: 'cargo', package: packageName, version, path: 'Cargo.lock' }]
      : [];
  });
  const observed = [...npmPrereleases, ...cargoPrereleases];
  const observedKeys = new Set();
  for (const item of observed) {
    const key = [item.ecosystem, item.package, item.version, item.path].join('|');
    const exception = expected.get(key);
    if (!exception) throw new Error('Unreviewed prerelease dependency in lockfile: ' + key);
    if (item.developmentOnly === false && exception.scope !== 'runtime') {
      throw new Error('Prerelease dependency is not confined to its documented development scope: ' + key);
    }
    observedKeys.add(key);
  }
  for (const key of expected.keys()) {
    if (!observedKeys.has(key)) throw new Error('Stale prerelease exception no longer matches a lockfile package: ' + key);
  }
  return [...expected.values()];
}

async function checkNode() {
  const pinned = fs.readFileSync(path.join(root, '.nvmrc'), 'utf8').trim().replace(/^v/, '');
  const releases = JSON.parse(await fetchText('https://nodejs.org/dist/index.json', 'application/json'));
  const latestLts = releases.find((release) => release.lts);
  if (!latestLts) throw new Error('Node.js release index did not identify an active LTS release.');
  const latest = normalizeVersion(latestLts.version);
  if (pinned !== latest) throw new Error('Node.js pin ' + pinned + ' is not the latest LTS release ' + latest + '.');
  return { name: 'Node.js', pinned, channel: 'LTS ' + latestLts.lts };
}

async function checkRust() {
  const toolchain = fs.readFileSync(path.join(root, 'rust-toolchain.toml'), 'utf8');
  const pinnedMatch = toolchain.match(/^\s*channel\s*=\s*"([^"]+)"/m);
  if (!pinnedMatch) throw new Error('rust-toolchain.toml has no pinned channel.');
  const pinned = normalizeVersion(pinnedMatch[1]);
  const stable = await fetchText('https://static.rust-lang.org/dist/channel-rust-stable.toml');
  const stableVersion = stable.match(/^\[pkg\.rustc\][\s\S]*?^\s*version\s*=\s*"([^"]+)"/m)?.[1];
  if (!stableVersion) throw new Error('Rust stable channel metadata did not include a rustc version.');
  const latest = normalizeVersion(stableVersion);
  if (pinned !== latest) throw new Error('Rust pin ' + pinned + ' is not the latest stable release ' + latest + '.');
  return { name: 'Rust', pinned, channel: 'stable' };
}

async function checkElectron() {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const pinned = packageJson.devDependencies?.electron;
  if (!pinned || pinned.startsWith('^') || pinned.startsWith('~')) {
    throw new Error('Electron must be pinned to an exact version.');
  }
  const releases = JSON.parse(await fetchText(
    'https://api.github.com/repos/electron/electron/releases?per_page=100',
    'application/vnd.github+json',
  ));
  const stable = releases
    .filter((release) => release.prerelease !== true && /^v\d+\.\d+\.\d+$/.test(release.tag_name ?? ''))
    .map((release) => normalizeVersion(release.tag_name));
  const latestByMajor = new Map();
  for (const version of stable) {
    const major = Number(version.split('.')[0]);
    if (!latestByMajor.has(major)) latestByMajor.set(major, version);
  }
  const supportedMajors = [...latestByMajor.keys()].sort((a, b) => b - a).slice(0, 3);
  const installedMajor = Number(pinned.split('.')[0]);
  if (!supportedMajors.includes(installedMajor)) {
    throw new Error('Electron ' + pinned + ' is outside the latest three stable major releases (' + supportedMajors.join(', ') + ').');
  }
  const latestPatch = latestByMajor.get(installedMajor);
  if (pinned !== latestPatch) throw new Error('Electron pin ' + pinned + ' is not the latest patch ' + latestPatch + ' in its stable series.');
  return { name: 'Electron', pinned, supportedMajors };
}

async function main() {
  const results = [];
  for (const check of [checkNode, checkRust, checkElectron]) results.push(await check());
  for (const result of results) {
    console.log(result.name + ': ' + result.pinned + ' (' +
      (result.channel ?? ('supported majors ' + result.supportedMajors.join(', '))) + ')');
  }
  for (const exception of checkPrereleasePolicy()) {
    console.log('Prerelease exception: ' + exception.ecosystem + ' ' + exception.package + '@' +
      exception.version + ' (' + exception.scope + ', review by ' + exception.reviewBy + ').');
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Supported-version check failed: ' + error.message);
    process.exitCode = 1;
  });
}

module.exports = { checkPrereleasePolicy, prereleaseVersion };
