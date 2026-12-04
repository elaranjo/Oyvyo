const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const asar = require('@electron/asar');
const { assertRuntimeArchitecture, assertMicrosoftRuntimeClosure } = require('./runtime_binary_preflight.cjs');

const [platform, arch, outputDirectory] = process.argv.slice(2);
if (!['darwin', 'win32', 'linux'].includes(platform) || !['arm64', 'x64'].includes(arch) ||
    (platform === 'darwin' ? arch !== 'arm64' : arch !== 'x64')) {
  throw new Error('Usage: node verify_packaged_resources.cjs <darwin arm64|win32 x64|linux x64> [release-directory]');
}
const root = path.resolve(__dirname, '../..');
const outputDir = outputDirectory === undefined ? path.join(root, 'release') : path.resolve(outputDirectory);
const resourcesDir = platform === 'darwin'
  ? path.join(outputDir, `mac-${arch}`, 'Oyvyo.app', 'Contents', 'Resources')
  : path.join(outputDir, platform === 'win32' ? 'win-unpacked' : 'linux-unpacked', 'resources');
let component = outputDir;
for (const segment of path.relative(outputDir, resourcesDir).split(path.sep)) {
  component = path.join(component, segment);
  const stat = fs.lstatSync(component);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Packaged resource directory must be a real directory.');
}
const binDir = path.join(resourcesDir, 'bin');
const binStat = fs.lstatSync(binDir);
if (binStat.isSymbolicLink() || !binStat.isDirectory()) throw new Error('Packaged bin directory must be a real directory.');
const sidecar = path.join(binDir, platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent');
if (!fs.existsSync(sidecar) || !fs.statSync(sidecar).isFile()) throw new Error('Packaged agent sidecar is missing.');
if (platform !== 'win32' && (fs.statSync(sidecar).mode & 0o111) === 0) throw new Error('Packaged sidecar is not executable.');
assertRuntimeArchitecture(sidecar, platform, arch);
if (platform === 'win32') assertMicrosoftRuntimeClosure(sidecar, [binDir]);
for (const disabledRuntime of ['llama', 'onnxruntime']) {
  if (fs.existsSync(path.join(binDir, disabledRuntime))) throw new Error(`Disabled runtime directory is packaged: ${disabledRuntime}`);
}
const packagedFiles = [];
function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Packaged bin contains a symbolic link.');
    if (entry.isDirectory()) visit(absolute);
    else if (entry.isFile()) packagedFiles.push(path.relative(binDir, absolute).split(path.sep).join('/'));
  }
}
visit(binDir);
const forbidden = packagedFiles.filter(file => /(?:^|\/)(?:llama(?:-server|-cli|-bench|-quantize|-gguf-split)?(?:\.exe)?|onnxruntime(?:\.dll)?|libonnxruntime[^/]*|oyvyo-core\.node)$/i.test(file));
if (forbidden.length) throw new Error(`Disabled model runtimes or retired addons are packaged: ${forbidden.join(', ')}`);
// The app archive and unpacked resources can also carry weights or runtimes.
// Check paths without extracting or executing package content.
const archive = path.join(resourcesDir, 'app.asar');
if (!fs.existsSync(archive)) throw new Error('Packaged application archive is missing.');
const archiveStat = fs.lstatSync(archive);
if (archiveStat.isSymbolicLink() || !archiveStat.isFile()) throw new Error('Packaged application archive must be a regular file.');
const prohibitedPath = name => /(?:^|\/)(?:onnxruntime(?:[-_.][^/]*)?|llama(?:[-_.][^/]*)?|libonnxruntime[^/]*|libllama[^/]*|oyvyo-core\.node)(?:\/|$)|\.(?:onnx|gguf)(?:[.-][^/]*)?$/i.test(name);
const forbiddenBinArtifacts = packagedFiles.filter(prohibitedPath);
if (forbiddenBinArtifacts.length) throw new Error(`Disabled inference artifacts are packaged in bin: ${forbiddenBinArtifacts.join(', ')}`);
const archiveEntries = asar.listPackage(archive).map(entry => entry.replace(/\\/g, '/').replace(/^\/+/, ''));
function assertNoArchiveLinks(node) {
  for (const value of Object.values(node.files ?? {})) {
    if (value.link !== undefined) throw new Error('Packaged application archive contains an uninspected symbolic link.');
    if (value.files) assertNoArchiveLinks(value);
  }
}
assertNoArchiveLinks(asar.getRawHeader(archive).header);
const sourcePackage = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const packagedPackage = JSON.parse(asar.extractFile(archive, 'package.json').toString('utf8'));
if (!sourcePackage.license) throw new Error('Repository package.json must declare a license.');
if (packagedPackage.license !== sourcePackage.license) {
  throw new Error('Packaged application license declaration does not match package.json.');
}
const sourceLicensePath = path.join(root, 'LICENSE');
if (!fs.existsSync(sourceLicensePath) || !fs.statSync(sourceLicensePath).isFile()) {
  throw new Error('Repository LICENSE text is missing.');
}
if (!archiveEntries.includes('LICENSE')) throw new Error('Packaged LICENSE text is missing.');
const packagedLicense = asar.extractFile(archive, 'LICENSE');
if (!packagedLicense.equals(fs.readFileSync(sourceLicensePath))) {
  throw new Error('Packaged LICENSE text does not match the repository LICENSE.');
}
const forbiddenArchive = archiveEntries.filter(prohibitedPath);
if (forbiddenArchive.length) throw new Error(`Disabled inference artifacts are packaged in app.asar: ${forbiddenArchive.join(', ')}`);
const outside = [];
function visitResources(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (absolute === archive || absolute === binDir) continue;
    if (entry.isSymbolicLink()) throw new Error('Packaged resources contain a symbolic link that cannot be inspected.');
    const relative = path.relative(resourcesDir, absolute).split(path.sep).join('/');
    if (entry.isDirectory()) { outside.push(relative); visitResources(absolute); }
    else if (entry.isFile()) outside.push(relative);
  }
}
visitResources(resourcesDir);
const forbiddenOutside = outside.filter(prohibitedPath);
if (forbiddenOutside.length) throw new Error(`Disabled inference artifacts are packaged in resources: ${forbiddenOutside.join(', ')}`);

const reportPath = process.env.OYVYO_PACKAGED_RESOURCE_REPORT;
if (reportPath) {
  const appExecutable = platform === 'darwin'
    ? path.join(outputDir, `mac-${arch}`, 'Oyvyo.app', 'Contents', 'MacOS', 'Oyvyo')
    : path.join(outputDir, platform === 'win32' ? 'win-unpacked' : 'linux-unpacked', platform === 'win32' ? 'Oyvyo.exe' : 'oyvyo');
  const appRoot = platform === 'darwin'
    ? path.join(outputDir, `mac-${arch}`, 'Oyvyo.app')
    : path.join(outputDir, platform === 'win32' ? 'win-unpacked' : 'linux-unpacked');
  const reportFiles = new Set([appExecutable, archive, sidecar]);
  for (const file of packagedFiles) reportFiles.add(path.join(binDir, ...file.split('/')));
  for (const file of outside.filter(item => !fs.statSync(path.join(resourcesDir, ...item.split('/'))).isDirectory())) {
    reportFiles.add(path.join(resourcesDir, ...file.split('/')));
  }
  const hashFile = file => {
    const metadata = fs.lstatSync(file);
    if (metadata.isSymbolicLink() || !metadata.isFile()) throw new Error('Packaged resource manifest accepts regular files only.');
    const digest = crypto.createHash('sha256');
    const fd = fs.openSync(file, 'r');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    try {
      let bytesRead;
      while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) digest.update(buffer.subarray(0, bytesRead));
    } finally { fs.closeSync(fd); }
    return { path: path.relative(appRoot, file).split(path.sep).join('/'), bytes: metadata.size, sha256: digest.digest('hex') };
  };
  const report = {
    schemaVersion: 1,
    status: 'verified',
    platform,
    arch,
    packageKind: 'unpacked-native-package',
    resources: [...reportFiles].sort().map(hashFile),
  };
  fs.mkdirSync(path.dirname(path.resolve(reportPath)), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
}
console.log(`Packaged sidecar verified for ${platform}-${arch} (${packagedFiles.length} bin files; checked app.asar and external resources for disabled inference artifacts).`);
