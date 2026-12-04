/* eslint-disable @typescript-eslint/no-var-requires */
// Install/extract the native test artifact, then run the packaged app smoke.
const { spawnSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { packagedIdentity } = require('./browser_benchmark_process.cjs');
const { installationArtifactIdentity } = require('./installation_artifact_identity.cjs');
const { mergeInstallSmokeReport } = require('./merge_install_smoke_report.cjs');

const [platform, releaseDirArg, userDataDirArg] = process.argv.slice(2);
if (!platform || !releaseDirArg || !userDataDirArg) {
  console.error(
    "Usage: node install_smoke_packaged_app.cjs <darwin|win32|linux> <release-dir> <isolated-user-data-dir>"
  );
  process.exit(2);
}

const releaseDir = path.resolve(releaseDirArg);
const userDataDir = path.resolve(userDataDirArg);
const baselineReleaseDir = process.env.OYVYO_BASELINE_RELEASE_DIR
  ? path.resolve(process.env.OYVYO_BASELINE_RELEASE_DIR)
  : null;
const installDir = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-installed-smoke-"));
function contains(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}
if (contains(installDir, userDataDir) || contains(userDataDir, installDir)) {
  fs.rmSync(installDir, { recursive: true, force: true });
  throw new Error('Installation target and user data profile must be separate directories.');
}
if (!baselineReleaseDir) {
  fs.rmSync(installDir, { recursive: true, force: true });
  throw new Error('A signed baseline package is required to verify upgrade and rollback.');
}
let baselineStat;
try { baselineStat = fs.lstatSync(baselineReleaseDir); } catch {}
if (!baselineStat?.isDirectory() || baselineStat.isSymbolicLink() ||
    contains(releaseDir, baselineReleaseDir) || contains(baselineReleaseDir, releaseDir) ||
    contains(installDir, baselineReleaseDir) || contains(baselineReleaseDir, installDir) ||
    contains(userDataDir, baselineReleaseDir) || contains(baselineReleaseDir, userDataDir)) {
  fs.rmSync(installDir, { recursive: true, force: true });
  throw new Error('Baseline package directory must be a separate regular directory.');
}
const smokeScript = path.resolve(__dirname, "smoke_packaged_app.cjs");
const sessionSmokeScript = path.resolve(__dirname, "smoke_packaged_session_shutdown.cjs");
const privateProfileSmokeScript = path.resolve(__dirname, "smoke_packaged_profile_isolation.cjs");
const reportPath = process.env.OYVYO_SMOKE_REPORT_PATH;
const reinstallCandidate = process.env.OYVYO_INSTALL_REINSTALL === '1';
let sourceArtifactPath;
let installedAppPath;
let windowsUninstallerPath;
let linuxPackageName;
let linuxPackageInstalled = false;
const report = {
  schemaVersion: 1,
  platform,
  arch: process.arch,
  status: "running",
  installationMethod: "native package installer in an isolated test environment",
  startedAt: new Date().toISOString()
};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    timeout: 10 * 60 * 1000,
    ...options
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with status ${result.status}`);
}

function findSingle(files, description) {
  if (files.length !== 1) {
    throw new Error(`Expected one ${description}, found ${files.length}: ${files.join(", ")}`);
  }
  return files[0];
}

function copyMacAppFromImage(image) {
  const mountPoint = path.join(installDir, "mounted-dmg");
  if (fs.existsSync(mountPoint)) fs.rmSync(mountPoint, { recursive: true, force: true });
  fs.mkdirSync(mountPoint);
  run("hdiutil", ["attach", image, "-nobrowse", "-quiet", "-mountpoint", mountPoint]);
  try {
    const appName = findSingle(
      fs.readdirSync(mountPoint).filter((name) => name.endsWith(".app")),
      "application in mounted DMG"
    );
    const installedApp = path.join(installDir, appName);
    if (fs.existsSync(installedApp)) fs.rmSync(installedApp, { recursive: true, force: false });
    run("ditto", [path.join(mountPoint, appName), installedApp]);
    installedAppPath = installedApp;
    return path.join(installedApp, "Contents", "MacOS", "Oyvyo");
  } finally {
    run("hdiutil", ["detach", mountPoint, "-quiet"]);
    fs.rmSync(mountPoint, { recursive: true, force: true });
  }
}

function installedMacApp() {
  return installMacAppFrom(releaseDir);
}

function installMacAppFrom(directory) {
  const image = findSingle(
    fs
      .readdirSync(directory)
      .filter((name) => name.toLowerCase().endsWith(".dmg"))
      .map((name) => path.join(directory, name)),
    "DMG installer"
  );
  sourceArtifactPath = image;
  return copyMacAppFromImage(image);
}

function installedWindowsApp() {
  return installWindowsAppFrom(releaseDir);
}

function installWindowsAppFrom(directory) {
  const installer = findSingle(
    fs
      .readdirSync(directory)
      .filter((name) => /setup.*\.exe$/i.test(name))
      .map((name) => path.join(directory, name)),
    "NSIS installer"
  );
  sourceArtifactPath = installer;
  run(installer, ["/S", `/D=${installDir}`]);
  const executable = path.join(installDir, "Oyvyo.exe");
  if (!fs.existsSync(executable))
    throw new Error(`Installed browser executable not found: ${executable}`);
  windowsUninstallerPath = fs.readdirSync(installDir)
    .filter((name) => /^uninstall.*\.exe$/i.test(name))
    .map((name) => path.join(installDir, name))[0];
  if (!windowsUninstallerPath) throw new Error('Installed NSIS uninstaller not found.');
  return executable;
}

function installedLinuxApp() {
  return installLinuxAppFrom(releaseDir, false);
}

function installLinuxAppFrom(directory, allowDowngrade, allowExisting = false) {
  const packageFile = findSingle(
    fs
      .readdirSync(directory)
      .filter((name) => name.toLowerCase().endsWith(".deb"))
      .map((name) => path.join(directory, name)),
    "Debian installer"
  );
  sourceArtifactPath = packageFile;
  const packageMetadata = spawnSync("dpkg-deb", ["-f", packageFile, "Package"], { encoding: "utf8" });
  if (packageMetadata.status !== 0)
    throw new Error(packageMetadata.stderr || "Could not inspect Debian package metadata");
  const name = packageMetadata.stdout.trim();
  if (!name) throw new Error("Debian package does not declare its package name");
  const preinstalled = spawnSync("dpkg-query", ["-W", "-f=${Status}", name], { encoding: "utf8" });
  if (preinstalled.status === 0 && !allowExisting) throw new Error(`Refusing to replace preinstalled Debian package ${name}.`);
  linuxPackageName = name;
  linuxPackageInstalled = true;
  run("sudo", ["env", "DEBIAN_FRONTEND=noninteractive", "apt-get", "install", "-y",
    ...(allowDowngrade ? ["--allow-downgrades"] : []), packageFile]);
  const listing = spawnSync("dpkg-query", ["-L", name], { encoding: "utf8" });
  if (listing.status !== 0)
    throw new Error(listing.stderr || `Could not list installed package ${name}`);
  const candidates = listing.stdout
    .split(/\r?\n/)
    .filter((candidate) => path.basename(candidate) === "oyvyo" && fs.existsSync(candidate))
    .filter(
      (candidate) => fs.statSync(candidate).isFile() && (fs.statSync(candidate).mode & 0o111) !== 0
    )
    .sort(
      (left, right) =>
        Number(fs.lstatSync(left).isSymbolicLink()) - Number(fs.lstatSync(right).isSymbolicLink())
    );
  return findSingle(candidates.slice(0, 1), "installed Oyvyo executable");
}

async function runAppSmoke(executable) {
  report.installedExecutable = path.basename(executable);
  const child = spawn(process.execPath, [smokeScript, executable, userDataDir], {
    cwd: os.tmpdir(),
    env: {
      ...process.env,
      OYVYO_SMOKE_REAL_OPENAI: '0',
      OYVYO_SMOKE_CHAT_METRICS: '1',
      OYVYO_SMOKE_RESOURCE_METRICS: '1',
      OYVYO_SMOKE_REQUIRE_SIDECAR: '1',
      OYVYO_SMOKE_CHAT_SCENARIO: 'conversation'
    },
    stdio: "inherit"
  });
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (exitCode, signal) => {
      if (signal) reject(new Error(`Packaged app smoke exited on ${signal}`));
      else resolve(exitCode);
    });
  });
  if (code !== 0) throw new Error(`Packaged app smoke failed with status ${code}`);
  if (reportPath) {
    const smokeReport = JSON.parse(fs.readFileSync(path.resolve(reportPath), 'utf8'));
    if (smokeReport.status !== 'passed' || smokeReport.externalRuntimeLookupDisabled !== true ||
        smokeReport.packagedSidecarProcessObserved !== true || smokeReport.externalProviderTested !== false ||
        !Number.isSafeInteger(smokeReport.syntheticProviderObservation?.responsesSent) ||
        smokeReport.syntheticProviderObservation.responsesSent < 1 ||
        JSON.stringify(smokeReport.candidate) !== JSON.stringify(packagedIdentity(executable, platform))) {
      throw new Error('Packaged app smoke did not verify sidecar and runtime isolation for the installed candidate.');
    }
    report.externalRuntimeLookupDisabled = true;
    report.packagedSidecarProcessObserved = true;
    report.syntheticProviderResponseCount = smokeReport.syntheticProviderObservation.responsesSent;
    report.externalProviderTested = false;
  }
  report.status = "passed";
}

function runPrivateProfileSmoke(executable) {
  run(process.execPath, [privateProfileSmokeScript, executable], { cwd: os.tmpdir(), env: process.env });
  report.privateProfileIsolationVerified = true;
}

function runSessionRestoreSmoke(executable) {
  const result = spawnSync(process.execPath, [sessionSmokeScript, executable], {
    cwd: os.tmpdir(),
    env: { ...process.env, OYVYO_SESSION_SMOKE_USER_DATA_DIR: userDataDir, OYVYO_SESSION_SMOKE_FIXTURE_PORT: '19414' },
    encoding: 'utf8',
    timeout: 10 * 60 * 1000,
    maxBuffer: 2 * 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (result.stdout) process.stdout.write(result.stdout);
    throw new Error(`Packaged session restore smoke failed with status ${result.status}`);
  }
  const smoke = JSON.parse(result.stdout);
  if (smoke.status !== 'passed' || smoke.restoredPinnedTab !== true || smoke.restoredBookmark !== true ||
      !Number.isSafeInteger(smoke.sessionEndEvents) || typeof smoke.seededFromEarlierPackage !== 'boolean') {
    throw new Error('Packaged session restore smoke returned incomplete evidence.');
  }
  const record = {
    status: 'passed',
    restoredPinnedTab: true,
    restoredBookmark: true,
    cleanExit: smoke.cleanExit === true,
    sessionEndFinalizedOnce: true,
    seededFromEarlierPackage: smoke.seededFromEarlierPackage
  };
  (report.sessionRestoreRuns ||= []).push(record);
  if (record.cleanExit !== true) throw new Error('Packaged session restore did not confirm a clean exit.');
}

async function runReinstall(executable) {
  const settingsPath = path.join(userDataDir, 'settings.json');
  const settingsBefore = await installationArtifactIdentity(settingsPath);
  if (platform === 'darwin') copyMacAppFromImage(sourceArtifactPath);
  else if (platform === 'win32') run(sourceArtifactPath, ['/S', `/D=${installDir}`]);
  else if (platform === 'linux') run('sudo', ['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '--reinstall', '-y', sourceArtifactPath]);
  else throw new Error(`Unsupported reinstall platform: ${platform}`);

  const installedAfterReinstall = packagedIdentity(executable, platform);
  if (JSON.stringify(installedAfterReinstall) !== JSON.stringify(report.installedCandidate)) {
    throw new Error('Installed app identity changed during same-candidate reinstall.');
  }
  const settingsAfterInstaller = await installationArtifactIdentity(settingsPath);
  report.profilePreservedDuringReinstall = settingsAfterInstaller.sha256 === settingsBefore.sha256;
  if (!report.profilePreservedDuringReinstall) throw new Error('Reinstall changed existing profile settings.');
  report.reinstallation = { sourceArtifactSha256: report.sourceArtifact.sha256, installedCandidate: installedAfterReinstall };
  await runAppSmoke(executable);
  report.profileSettingsBeforeRemoval = await installationArtifactIdentity(settingsPath);
  report.reinstallationVerified = true;
}

async function runBaselineUpgradeRollback(candidateExecutable) {
  const candidateArtifact = sourceArtifactPath;
  const candidateIdentity = report.installedCandidate;
  const baselineArtifacts = fs.readdirSync(baselineReleaseDir)
    .filter(name => platform === 'darwin' ? name.toLowerCase().endsWith('.dmg')
      : platform === 'win32' ? /setup.*\.exe$/i.test(name) : name.toLowerCase().endsWith('.deb'))
    .map(name => path.join(baselineReleaseDir, name));
  const baselineArtifactPath = findSingle(baselineArtifacts, 'earlier signed baseline installer');
  const candidateArtifactIdentity = await installationArtifactIdentity(candidateArtifact);
  const baselineArtifactIdentity = await installationArtifactIdentity(baselineArtifactPath);
  if (candidateArtifactIdentity.sha256 === baselineArtifactIdentity.sha256) {
    throw new Error('Baseline installer must differ from the candidate installer.');
  }
  const settingsPath = path.join(userDataDir, 'settings.json');
  const profileBeforeUpgrade = await installationArtifactIdentity(settingsPath);
  let baselineExecutable;

  // Install the older baseline from a clean application state. The profile is
  // isolated in userDataDir, so removing the candidate cannot remove user data.
  if (platform === 'darwin') {
    fs.rmSync(installedAppPath, { recursive: true, force: false });
    installedAppPath = undefined;
  } else if (platform === 'win32') {
    if (!windowsUninstallerPath) throw new Error('Candidate uninstaller unavailable before baseline install.');
    run(windowsUninstallerPath, ['/S']);
    windowsUninstallerPath = undefined;
  } else if (platform === 'linux') {
    if (!linuxPackageName) throw new Error('Linux package identity unavailable before baseline install.');
    run('sudo', ['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'purge', '-y', linuxPackageName]);
    linuxPackageInstalled = false;
  }

  if (platform === 'darwin') baselineExecutable = installMacAppFrom(baselineReleaseDir);
  else if (platform === 'win32') baselineExecutable = installWindowsAppFrom(baselineReleaseDir);
  else if (platform === 'linux') baselineExecutable = installLinuxAppFrom(baselineReleaseDir, false);
  else throw new Error(`Unsupported baseline platform: ${platform}`);
  const baselineArtifact = sourceArtifactPath;
  const baselineIdentity = packagedIdentity(baselineExecutable, platform);
  if (JSON.stringify(baselineIdentity) === JSON.stringify(candidateIdentity)) {
    throw new Error('Baseline package must contain a different installed app identity.');
  }
  await runAppSmoke(baselineExecutable);
  runSessionRestoreSmoke(baselineExecutable);
  const profileAfterBaseline = await installationArtifactIdentity(settingsPath);
  if (profileAfterBaseline.sha256 !== profileBeforeUpgrade.sha256) {
    throw new Error('Baseline installation changed the existing profile.');
  }
  report.baseline = {
    sourceArtifact: await installationArtifactIdentity(baselineArtifact),
    installed: baselineIdentity
  };

  // Reinstall the candidate over the baseline to exercise the actual upgrade path.
  if (platform === 'darwin') installMacAppFrom(releaseDir);
  else if (platform === 'win32') installWindowsAppFrom(releaseDir);
  else installLinuxAppFrom(releaseDir, false, true);
  const upgradedIdentity = packagedIdentity(candidateExecutable, platform);
  if (JSON.stringify(upgradedIdentity) !== JSON.stringify(candidateIdentity)) {
    throw new Error('Candidate identity changed during baseline-to-candidate upgrade.');
  }
  const profileAfterUpgrade = await installationArtifactIdentity(settingsPath);
  if (profileAfterUpgrade.sha256 !== profileBeforeUpgrade.sha256) {
    throw new Error('Upgrade changed the existing profile settings.');
  }
  await runAppSmoke(candidateExecutable);
  runSessionRestoreSmoke(candidateExecutable);
  report.upgrade = { sourceArtifactSha256: report.sourceArtifact.sha256, installed: upgradedIdentity };
  report.upgradeVerified = true;

  // Roll back by removing only the isolated app/package, then installing the
  // baseline again. The user-data directory is external to every install path.
  if (platform === 'darwin') {
    fs.rmSync(installedAppPath, { recursive: true, force: false });
    installedAppPath = undefined;
    baselineExecutable = installMacAppFrom(baselineReleaseDir);
  } else if (platform === 'win32') {
    if (!windowsUninstallerPath) throw new Error('Candidate uninstaller unavailable for rollback.');
    run(windowsUninstallerPath, ['/S']);
    windowsUninstallerPath = undefined;
    baselineExecutable = installWindowsAppFrom(baselineReleaseDir);
  } else {
    if (!linuxPackageName) throw new Error('Linux package identity unavailable for rollback.');
    run('sudo', ['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'purge', '-y', linuxPackageName]);
    linuxPackageInstalled = false;
    baselineExecutable = installLinuxAppFrom(baselineReleaseDir, true);
  }
  const rolledBackIdentity = packagedIdentity(baselineExecutable, platform);
  if (JSON.stringify(rolledBackIdentity) !== JSON.stringify(baselineIdentity)) {
    throw new Error('Rollback did not restore the baseline app identity.');
  }
  const profileAfterRollback = await installationArtifactIdentity(settingsPath);
  if (profileAfterRollback.sha256 !== profileBeforeUpgrade.sha256) {
    throw new Error('Rollback changed the existing profile settings.');
  }
  await runAppSmoke(baselineExecutable);
  runSessionRestoreSmoke(baselineExecutable);
  report.rollback = { installed: rolledBackIdentity, profileSettingsSha256: profileAfterRollback.sha256 };
  report.rollbackVerified = true;

  // Continue the existing candidate-removal check from the candidate state.
  if (platform === 'darwin') {
    fs.rmSync(installedAppPath, { recursive: true, force: false });
    installedAppPath = undefined;
    installMacAppFrom(releaseDir);
  } else if (platform === 'win32') {
    if (!windowsUninstallerPath) throw new Error('Baseline uninstaller unavailable after rollback.');
    run(windowsUninstallerPath, ['/S']);
    windowsUninstallerPath = undefined;
    installWindowsAppFrom(releaseDir);
  } else {
    run('sudo', ['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'purge', '-y', linuxPackageName]);
    linuxPackageInstalled = false;
    installLinuxAppFrom(releaseDir, false);
  }
  sourceArtifactPath = candidateArtifact;
  report.installedCandidate = candidateIdentity;
  await runAppSmoke(candidateExecutable);
  runSessionRestoreSmoke(candidateExecutable);
  report.profileSettingsBeforeRemoval = await installationArtifactIdentity(settingsPath);
  return candidateExecutable;
}

async function writeReport() {
  if (!reportPath) return;
  const absolute = path.resolve(reportPath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  let smokeReport = {};
  if (fs.existsSync(absolute)) {
    try {
      smokeReport = JSON.parse(fs.readFileSync(absolute, "utf8"));
    } catch {
      smokeReport = {};
    }
  }
  const combinedReport = mergeInstallSmokeReport(smokeReport, report);
  fs.writeFileSync(absolute, `${JSON.stringify(combinedReport, null, 2)}\n`, "utf8");
}

async function main() {
  const executable =
    platform === "darwin"
      ? installedMacApp()
      : platform === "win32"
        ? installedWindowsApp()
        : platform === "linux"
          ? installedLinuxApp()
          : null;
  if (!executable) throw new Error(`Unsupported installer platform: ${platform}`);
  report.sourceArtifact = await installationArtifactIdentity(sourceArtifactPath);
  report.installedCandidate = packagedIdentity(executable, platform);
  await runAppSmoke(executable);
  runPrivateProfileSmoke(executable);
  runSessionRestoreSmoke(executable);
  report.profileSettingsBeforeRemoval = await installationArtifactIdentity(path.join(userDataDir, 'settings.json'));
  if (reinstallCandidate) {
    await runReinstall(executable);
    runSessionRestoreSmoke(executable);
  }
  await runBaselineUpgradeRollback(executable);
}

async function removeInstalledApp() {
  if (platform === 'darwin' && installedAppPath) {
    fs.rmSync(installedAppPath, { recursive: true, force: false });
    if (fs.existsSync(installedAppPath)) throw new Error('macOS app bundle remained after removal.');
    report.removalVerified = true;
  } else if (platform === 'win32' && windowsUninstallerPath) {
    run(windowsUninstallerPath, ['/S']);
    if (fs.existsSync(path.join(installDir, 'Oyvyo.exe'))) throw new Error('Windows app remained after NSIS uninstall.');
    report.removalVerified = true;
  } else if (platform === 'linux' && linuxPackageInstalled && linuxPackageName) {
    run('sudo', ['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'purge', '-y', linuxPackageName]);
    const query = spawnSync('dpkg-query', ['-W', '-f=${Status}', linuxPackageName], { encoding: 'utf8' });
    if (query.status === 0) throw new Error(`Debian package ${linuxPackageName} remained after purge.`);
    report.removalVerified = true;
    linuxPackageInstalled = false;
  }
  if (report.status !== 'passed') return;
  if (!report.removalVerified) throw new Error('Native application removal could not be verified.');
  const settingsAfterRemoval = await installationArtifactIdentity(path.join(userDataDir, 'settings.json'));
  report.profileSettingsAfterRemoval = settingsAfterRemoval;
  report.profilePreservedAfterRemoval = settingsAfterRemoval.sha256 === report.profileSettingsBeforeRemoval?.sha256;
  if (!report.profilePreservedAfterRemoval) throw new Error('Profile settings changed or disappeared during application removal.');
}

main()
  .catch((error) => {
    report.status = "failed";
    report.error = error instanceof Error ? error.message : String(error);
    console.error(error.stack || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      if (report.status === 'passed' || linuxPackageInstalled) await removeInstalledApp();
    } catch (error) {
      report.status = 'failed';
      report.cleanupError = error instanceof Error ? error.message : 'application_cleanup_failed';
      process.exitCode = 1;
    } finally {
      try {
        await writeReport();
      } finally {
        fs.rmSync(installDir, { recursive: true, force: true });
      }
    }
  });
