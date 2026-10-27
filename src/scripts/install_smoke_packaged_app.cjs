/* eslint-disable @typescript-eslint/no-var-requires */
// Install/extract the native test artifact, then run the packaged app smoke.
const { spawnSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const [platform, releaseDirArg, userDataDirArg] = process.argv.slice(2);
if (!platform || !releaseDirArg || !userDataDirArg) {
  console.error(
    "Usage: node install_smoke_packaged_app.cjs <darwin|win32|linux> <release-dir> <isolated-user-data-dir>"
  );
  process.exit(2);
}

const releaseDir = path.resolve(releaseDirArg);
const userDataDir = path.resolve(userDataDirArg);
const installDir = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-installed-smoke-"));
const smokeScript = path.resolve(__dirname, "smoke_packaged_app.cjs");
const reportPath = process.env.OYVYO_SMOKE_REPORT_PATH;
const report = {
  schemaVersion: 1,
  platform,
  arch: process.arch,
  status: "running",
  installationMethod: "unsigned native test installer",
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

function installedMacApp() {
  const image = findSingle(
    fs
      .readdirSync(releaseDir)
      .filter((name) => name.toLowerCase().endsWith(".dmg"))
      .map((name) => path.join(releaseDir, name)),
    "DMG installer"
  );
  const mountPoint = path.join(installDir, "mounted-dmg");
  fs.mkdirSync(mountPoint);
  run("hdiutil", ["attach", image, "-nobrowse", "-quiet", "-mountpoint", mountPoint]);
  try {
    const appName = findSingle(
      fs.readdirSync(mountPoint).filter((name) => name.endsWith(".app")),
      "application in mounted DMG"
    );
    const installedApp = path.join(installDir, appName);
    run("ditto", [path.join(mountPoint, appName), installedApp]);
    return path.join(installedApp, "Contents", "MacOS", "Oyvyo");
  } finally {
    run("hdiutil", ["detach", mountPoint, "-quiet"]);
  }
}

function installedWindowsApp() {
  const installer = findSingle(
    fs
      .readdirSync(releaseDir)
      .filter((name) => /setup.*\.exe$/i.test(name))
      .map((name) => path.join(releaseDir, name)),
    "NSIS installer"
  );
  run(installer, ["/S", `/D=${installDir}`]);
  const executable = path.join(installDir, "Oyvyo.exe");
  if (!fs.existsSync(executable))
    throw new Error(`Installed browser executable not found: ${executable}`);
  return executable;
}

function installedLinuxApp() {
  const packageFile = findSingle(
    fs
      .readdirSync(releaseDir)
      .filter((name) => name.toLowerCase().endsWith(".deb"))
      .map((name) => path.join(releaseDir, name)),
    "Debian installer"
  );
  const packageName = spawnSync("dpkg-deb", ["-f", packageFile, "Package"], { encoding: "utf8" });
  if (packageName.status !== 0)
    throw new Error(packageName.stderr || "Could not inspect Debian package metadata");
  const name = packageName.stdout.trim();
  if (!name) throw new Error("Debian package does not declare its package name");
  run("sudo", ["env", "DEBIAN_FRONTEND=noninteractive", "apt-get", "install", "-y", packageFile]);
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
    env: process.env,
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
  report.status = "passed";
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
  const combinedReport = {
    ...report,
    ...smokeReport,
    installationMethod: report.installationMethod
  };
  if (report.error) combinedReport.installError = report.error;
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
  await runAppSmoke(executable);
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
      await writeReport();
    } finally {
      fs.rmSync(installDir, { recursive: true, force: true });
    }
  });
