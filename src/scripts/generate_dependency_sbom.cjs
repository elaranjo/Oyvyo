/* eslint-disable @typescript-eslint/no-var-requires */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const components = [];
const dependencies = new Map();

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function purlName(name) {
  return name.split('/').map((part) => encodeURIComponent(part)).join('/');
}

function npmRef(name, version, packagePath) {
  return 'pkg:npm/' + purlName(name) + '@' + encodeURIComponent(version) +
    '#path-' + sha256(Buffer.from(packagePath)).slice(0, 12);
}

function cargoRef(name, version) {
  return 'pkg:cargo/' + encodeURIComponent(name) + '@' + encodeURIComponent(version);
}

function npmPackageName(packagePath) {
  const marker = packagePath.lastIndexOf('node_modules/');
  if (marker < 0) return null;
  const parts = packagePath.slice(marker + 'node_modules/'.length).split('/');
  return parts[0]?.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function addDependency(ref, targets) {
  const current = dependencies.get(ref) ?? new Set();
  for (const target of targets) current.add(target);
  dependencies.set(ref, current);
}

function component(ref, name, version, type, properties = [], hashes = []) {
  components.push({
    type: type ?? 'library',
    'bom-ref': ref,
    name,
    version,
    purl: ref.split('#')[0],
    hashes,
    properties: properties.map(([nameValue, value]) => ({ name: nameValue, value: String(value) })),
  });
}

function resolveNpmPath(parentPath, dependencyName, packageMap) {
  let segments = parentPath ? parentPath.split('/') : [];
  while (true) {
    const candidate = [...segments, 'node_modules', dependencyName].filter(Boolean).join('/');
    if (packageMap[candidate]) return candidate;
    if (segments.length === 0) return null;
    segments = segments.slice(0, -1);
  }
}

function npmIntegrityHash(integrity) {
  if (!integrity) return [];
  const match = /^(sha512|sha256)-(.+)$/.exec(integrity);
  if (!match) return [];
  return [{
    alg: match[1].toUpperCase().replace('SHA', 'SHA-'),
    content: Buffer.from(match[2], 'base64').toString('hex'),
  }];
}

function collectNpm(lock, rootPackage) {
  if (lock.lockfileVersion < 3 || !lock.packages || !lock.packages['']) {
    throw new Error('package-lock.json must be a complete npm lockfile v3.');
  }
  const packageMap = lock.packages;
  const rootRef = 'pkg:npm/' + purlName(rootPackage.name) + '@' + rootPackage.version;
  const refs = new Map();
  for (const [packagePath, entry] of Object.entries(packageMap)) {
    const name = entry.name ?? npmPackageName(packagePath);
    if (!packagePath || entry.link || !name || !entry.version) continue;
    const ref = npmRef(name, entry.version, packagePath);
    refs.set(packagePath, ref);
    const scope = entry.optional ? 'optional' : entry.dev ? 'excluded' : 'required';
    component(ref, name, entry.version, 'library', [
      ['ecosystem', 'npm'],
      ['lockfilePath', packagePath],
      ['dependencyScope', scope],
      ['integrity', entry.integrity ?? 'not recorded'],
    ], npmIntegrityHash(entry.integrity));
  }

  const rootEntry = packageMap[''];
  const rootDependencyNames = new Set([
    ...Object.keys(rootEntry.dependencies ?? {}),
    ...Object.keys(rootEntry.devDependencies ?? {}),
    ...Object.keys(rootEntry.optionalDependencies ?? {}),
  ]);
  for (const name of Object.keys(rootPackage.dependencies ?? {})) {
    if (!rootDependencyNames.has(name)) throw new Error('Runtime dependency is missing from the npm lockfile: ' + name);
  }
  for (const [packagePath, entry] of Object.entries(packageMap)) {
    if (packagePath === '' || entry.link || !refs.has(packagePath)) continue;
    const childRefs = [];
    for (const dependencyGroup of ['dependencies', 'optionalDependencies', 'devDependencies']) {
      for (const dependencyName of Object.keys(entry[dependencyGroup] ?? {})) {
        const resolvedPath = resolveNpmPath(packagePath, dependencyName, packageMap);
        if (resolvedPath && refs.has(resolvedPath)) childRefs.push(refs.get(resolvedPath));
      }
    }
    addDependency(refs.get(packagePath), childRefs);
  }

  const usages = new Map();
  const queue = [];
  const testTools = new Set(['vitest']);
  const enqueueRootDependencies = (group, usage) => {
    for (const dependencyName of Object.keys(rootEntry[group] ?? {})) {
      const resolvedPath = resolveNpmPath('', dependencyName, packageMap);
      if (resolvedPath) queue.push({ packagePath: resolvedPath, usage });
    }
  };
  enqueueRootDependencies('dependencies', 'runtime');
  enqueueRootDependencies('optionalDependencies', 'runtime');
  for (const dependencyName of Object.keys(rootEntry.devDependencies ?? {})) {
    const resolvedPath = resolveNpmPath('', dependencyName, packageMap);
    if (!resolvedPath) continue;
    if (dependencyName.startsWith('@types/')) {
      queue.push({ packagePath: resolvedPath, usage: 'build' });
      queue.push({ packagePath: resolvedPath, usage: 'test' });
    } else {
      queue.push({
        packagePath: resolvedPath,
        usage: testTools.has(dependencyName) ? 'test' : 'build',
      });
    }
  }
  const visited = new Set();
  while (queue.length) {
    const current = queue.shift();
    const visitKey = current.packagePath + '|' + current.usage;
    if (visited.has(visitKey)) continue;
    visited.add(visitKey);
    const packageUsages = usages.get(current.packagePath) ?? new Set();
    packageUsages.add(current.usage);
    usages.set(current.packagePath, packageUsages);
    const entry = packageMap[current.packagePath];
    if (!entry) continue;
    for (const group of ['dependencies', 'optionalDependencies']) {
      for (const dependencyName of Object.keys(entry[group] ?? {})) {
        const resolvedPath = resolveNpmPath(current.packagePath, dependencyName, packageMap);
        if (resolvedPath) queue.push({ packagePath: resolvedPath, usage: current.usage });
      }
    }
  }
  for (const [packagePath, ref] of refs) {
    const entry = components.find((candidate) => candidate['bom-ref'] === ref);
    if (entry) {
      entry.properties.push({
        name: 'classification',
        value: [...(usages.get(packagePath) ?? new Set(['unreachable optional or peer package']))].sort().join(', '),
      });
    }
  }

  const rootChildren = [];
  for (const dependencyGroup of ['dependencies', 'optionalDependencies', 'devDependencies']) {
    for (const dependencyName of Object.keys(rootEntry[dependencyGroup] ?? {})) {
      const resolvedPath = resolveNpmPath('', dependencyName, packageMap);
      if (!resolvedPath || !refs.has(resolvedPath)) {
        throw new Error('Could not resolve locked npm dependency ' + dependencyName + ' from the root package.');
      }
      rootChildren.push(refs.get(resolvedPath));
    }
  }
  addDependency(rootRef, rootChildren);
  return { rootRef, refs, rootEntry };
}

function runCargoMetadata() {
  const result = spawnSync('cargo', ['metadata', '--format-version=1', '--locked'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw new Error('cargo metadata --locked failed: ' + (result.stderr || result.error?.message || result.status));
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error('cargo metadata returned invalid JSON.');
  }
}

function cargoEdgeScopes(edge) {
  const scopes = new Set();
  for (const dependencyKind of edge.dep_kinds ?? []) {
    if (dependencyKind.kind === null) scopes.add('runtime');
    else if (dependencyKind.kind === 'build') scopes.add('build');
    else if (dependencyKind.kind === 'dev') scopes.add('test');
  }
  return scopes.size ? scopes : new Set(['runtime']);
}

function collectCargo(metadata) {
  if (!metadata.resolve || !Array.isArray(metadata.resolve.nodes) || !Array.isArray(metadata.workspace_members)) {
    throw new Error('cargo metadata did not provide a resolved workspace dependency graph.');
  }
  const nodesById = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const refs = new Map();
  for (const pkg of metadata.packages) {
    const ref = cargoRef(pkg.name, pkg.version);
    refs.set(pkg.id, ref);
    const isWorkspace = metadata.workspace_members.includes(pkg.id);
    const hashes = pkg.checksum ? [{ alg: 'SHA-256', content: pkg.checksum }] : [];
    component(ref, pkg.name, pkg.version, 'library', [
      ['ecosystem', 'cargo'],
      ['source', pkg.source ?? 'workspace'],
      ['packageRole', isWorkspace ? 'workspace sidecar or core' : 'resolved dependency'],
      ['features', (nodesById.get(pkg.id)?.features ?? []).join(', ')],
    ], hashes);
  }

  const reachable = new Map();
  const queue = [];
  for (const member of metadata.workspace_members) {
    queue.push({ id: member, usage: 'runtime' });
  }
  const visitKey = (id, usage) => id + '|' + usage;
  const visited = new Set();
  while (queue.length) {
    const current = queue.shift();
    const key = visitKey(current.id, current.usage);
    if (visited.has(key)) continue;
    visited.add(key);
    const scopes = reachable.get(current.id) ?? new Set();
    scopes.add(current.usage);
    reachable.set(current.id, scopes);
    const node = nodesById.get(current.id);
    if (!node) continue;
    for (const edge of node.deps) {
      for (const edgeScope of cargoEdgeScopes(edge)) {
        const usage = edgeScope === 'runtime' ? current.usage : edgeScope;
        queue.push({ id: edge.pkg, usage });
      }
    }
  }

  for (const [id, usage] of reachable) {
    const ref = refs.get(id);
    const entry = components.find((candidate) => candidate['bom-ref'] === ref);
    if (entry) {
      entry.properties.push({
        name: 'classification',
        value: [...usage].sort().join(', '),
      });
    }
  }

  for (const node of metadata.resolve.nodes) {
    const sourceRef = refs.get(node.id);
    if (!sourceRef) continue;
    const childRefs = [];
    for (const edge of node.deps) {
      const targetRef = refs.get(edge.pkg);
      if (targetRef) childRefs.push(targetRef);
    }
    addDependency(sourceRef, childRefs);
  }
  const workspaceRefs = metadata.workspace_members.map((id) => refs.get(id)).filter(Boolean);
  return { refs, workspaceRefs };
}

function findFiles(directory, rootDirectory = directory) {
  const result = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...findFiles(absolutePath, rootDirectory));
    else if (entry.isFile()) result.push({
      absolutePath,
      relativePath: path.relative(rootDirectory, absolutePath).split(path.sep).join('/'),
    });
    else if (entry.isSymbolicLink()) throw new Error('Packaged dependency resource contains a symbolic link: ' + absolutePath);
  }
  return result;
}

function platformTarget() {
  if (process.platform === 'darwin' && process.arch === 'arm64') return { platform: 'darwin', arch: 'arm64' };
  if (process.platform === 'win32' && process.arch === 'x64') return { platform: 'win32', arch: 'x64' };
  if (process.platform === 'linux' && process.arch === 'x64') return { platform: 'linux', arch: 'x64' };
  throw new Error('SBOM packaging is only configured for darwin-arm64, win32-x64, and linux-x64.');
}

function resourceDirectory(target) {
  const release = path.join(root, 'release');
  if (target.platform === 'darwin') return path.join(release, 'mac-arm64', 'Oyvyo.app', 'Contents', 'Resources');
  return path.join(release, target.platform === 'win32' ? 'win-unpacked' : 'linux-unpacked', 'resources');
}

function asarModule() {
  try {
    return require('@electron/asar');
  } catch (error) {
    throw new Error('The packaged dependency SBOM requires @electron/asar: ' + error.message);
  }
}

function addPackagedApplicationEvidence(target, npmData) {
  const resources = resourceDirectory(target);
  const archivePath = path.join(resources, 'app.asar');
  if (!fs.existsSync(archivePath)) throw new Error('Packaged app.asar was not found at ' + archivePath);
  const asar = asarModule();
  const archiveEntries = new Set(asar.listPackage(archivePath).map((entry) => entry.replace(/^\//, '')));
  const packagedJson = JSON.parse(asar.extractFile(archivePath, 'package.json').toString('utf8'));
  const directRuntime = Object.keys(packagedJson.dependencies ?? {}).sort();
  const lockedRuntime = Object.keys(npmData.rootEntry.dependencies ?? {}).sort();
  if (JSON.stringify(directRuntime) !== JSON.stringify(lockedRuntime)) {
    throw new Error('Packaged runtime dependencies differ from the dependency lockfile.');
  }
  const missing = [];
  for (const name of directRuntime) {
    const packagePath = 'node_modules/' + name + '/package.json';
    if (!archiveEntries.has(packagePath)) missing.push(packagePath);
  }
  if (missing.length) throw new Error('Runtime dependencies are missing from app.asar: ' + missing.join(', '));
  for (const name of directRuntime) {
    if (!npmData.refs.has('node_modules/' + name)) {
      throw new Error('Packaged runtime dependency is absent from package-lock.json: ' + name);
    }
  }

  const unpackedRoot = path.join(resources, 'app.asar.unpacked');
  const nativeRuntimePackages = ['better-sqlite3', 'robotjs'].filter((name) => directRuntime.includes(name));
  for (const nativePackage of nativeRuntimePackages) {
    const nativeRoot = path.join(unpackedRoot, 'node_modules', nativePackage);
    const nativeFiles = fs.existsSync(nativeRoot) ? findFiles(nativeRoot) : [];
    if (!nativeFiles.some((file) => file.relativePath.endsWith('.node'))) {
      throw new Error('Electron native addon is missing from app.asar.unpacked: ' + nativePackage);
    }
  }

  const asarBytes = fs.readFileSync(archivePath);
  const appRef = 'pkg:generic/oyvyo@' + encodeURIComponent(packagedJson.version) +
    '?platform=' + target.platform + '&arch=' + target.arch;
  component(appRef, 'Oyvyo desktop application', packagedJson.version, 'application', [
    ['platform', target.platform],
    ['architecture', target.arch],
    ['asarPath', path.relative(root, archivePath)],
    ['asarSha256', sha256(asarBytes)],
    ['runtimeDependenciesInAsar', directRuntime.join(', ')],
    ['nativeAddonsUnpacked', nativeRuntimePackages.join(', ')],
  ], [{ alg: 'SHA-256', content: sha256(asarBytes) }]);
  const rootRuntimeRefs = directRuntime.map((name) => npmData.refs.get('node_modules/' + name)).filter(Boolean);
  addDependency(appRef, rootRuntimeRefs);

  const binRoot = path.join(resources, 'bin');
  const sidecarPath = path.join(binRoot, target.platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent');
  if (!fs.existsSync(sidecarPath)) throw new Error('Packaged Rust sidecar is missing: ' + sidecarPath);
  const sidecarBytes = fs.readFileSync(sidecarPath);
  const sidecarRef = 'pkg:generic/oyvyo-agent@' + encodeURIComponent(packagedJson.version) +
    '?platform=' + target.platform + '&arch=' + target.arch;
  component(sidecarRef, 'oyvyo-agent', packagedJson.version, 'application', [
    ['platform', target.platform],
    ['architecture', target.arch],
    ['path', path.relative(root, sidecarPath)],
  ], [{ alg: 'SHA-256', content: sha256(sidecarBytes) }]);
  addDependency(appRef, [sidecarRef]);

  for (const runtimeName of ['llama', 'onnxruntime']) {
    const runtimeRoot = path.join(binRoot, runtimeName);
    const manifestPath = path.join(runtimeRoot, 'oyvyo-runtime-manifest.json');
    if (!fs.existsSync(manifestPath)) throw new Error('Packaged runtime manifest is missing: ' + manifestPath);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const targetMatches = manifest.platform === target.platform && manifest.arch === target.arch ||
      manifest.target === target.platform + '-' + target.arch;
    if (!targetMatches) {
      throw new Error(runtimeName + ' manifest does not match the package target.');
    }
    const expectedFiles = Object.keys(manifest.files ?? {}).sort();
    if (!expectedFiles.length) throw new Error(runtimeName + ' manifest contains no file inventory.');
    const actualFiles = findFiles(runtimeRoot)
      .map((file) => file.relativePath)
      .filter((relative) => relative !== 'oyvyo-runtime-manifest.json')
      .sort();
    if (JSON.stringify(expectedFiles) !== JSON.stringify(actualFiles)) {
      throw new Error(runtimeName + ' extraResources do not match the runtime manifest inventory.');
    }
    for (const relative of expectedFiles) {
      const filePath = path.join(runtimeRoot, ...relative.split('/'));
      const bytes = fs.readFileSync(filePath);
      const expected = manifest.files[relative];
      const digest = sha256(bytes);
      if (bytes.length !== expected.sizeBytes || digest !== expected.sha256) {
        throw new Error(runtimeName + ' packaged extraResource failed integrity verification: ' + relative);
      }
      const ref = 'pkg:generic/' + runtimeName + '/' + purlName(relative) + '@' +
        encodeURIComponent(manifest.version ?? manifest.release) +
        '?platform=' + target.platform + '&arch=' + target.arch;
      component(ref, runtimeName + ': ' + relative, manifest.version ?? manifest.release, 'file', [
        ['platform', target.platform],
        ['architecture', target.arch],
        ['extraResourcePath', path.relative(root, filePath)],
      ], [{ alg: 'SHA-256', content: digest }]);
      addDependency(appRef, [ref]);
    }
    const manifestBytes = fs.readFileSync(manifestPath);
    const manifestRef = 'pkg:generic/' + runtimeName + '-runtime-manifest@1?platform=' +
      target.platform + '&arch=' + target.arch;
    component(manifestRef, runtimeName + ' runtime manifest', '1', 'data', [
      ['path', path.relative(root, manifestPath)],
    ], [{ alg: 'SHA-256', content: sha256(manifestBytes) }]);
    addDependency(appRef, [manifestRef]);
  }

  return { appRef, resources, archivePath, directRuntime };
}

function buildBom(outputPath) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const npmData = collectNpm(lock, packageJson);
  const cargo = collectCargo(runCargoMetadata());
  const target = platformTarget();
  const application = addPackagedApplicationEvidence(target, npmData);
  const rootRef = application.appRef;
  addDependency(rootRef, cargo.workspaceRefs);

  const allDependencyEntries = [...dependencies.entries()]
    .map(([ref, targets]) => ({
      ref,
      dependsOn: [...targets].filter((targetRef) => targetRef !== ref).sort(),
    }))
    .sort((left, right) => left.ref.localeCompare(right.ref));
  const bom = {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    serialNumber: 'urn:uuid:' + crypto.randomUUID(),
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      tools: { components: [
        { type: 'application', name: 'npm', version: process.env.npm_config_user_agent?.match(/npm\/(\S+)/)?.[1] ?? 'unknown' },
        { type: 'application', name: 'cargo', version: 'metadata --format-version=1' },
      ] },
      component: {
        type: 'application',
        'bom-ref': rootRef,
        name: packageJson.name,
        version: packageJson.version,
        purl: rootRef.split('?')[0],
        properties: [
          { name: 'platform', value: target.platform },
          { name: 'architecture', value: target.arch },
          { name: 'evidence.appAsar', value: path.relative(root, application.archivePath) },
          { name: 'evidence.extraResources', value: path.relative(root, path.join(application.resources, 'bin')) },
        ],
      },
    },
    components: components.sort((left, right) => left['bom-ref'].localeCompare(right['bom-ref'])),
    dependencies: allDependencyEntries,
  };
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(bom, null, 2) + '\n');
  console.log('CycloneDX SBOM written to ' + outputPath + ' with ' + bom.components.length + ' components.');
  console.log('Verified ' + application.directRuntime.length + ' runtime dependencies in app.asar and native addons in app.asar.unpacked.');
  console.log('Verified llama.cpp, ONNX Runtime, and Rust sidecar extraResources for ' + target.platform + '-' + target.arch + '.');
}

function outputPathFromArgs(args) {
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--output' && args[index + 1]) return args[index + 1];
    if (args[index].startsWith('--output=')) return args[index].slice('--output='.length);
  }
  return 'release/dependency-sbom.cdx.json';
}

try {
  buildBom(path.resolve(root, outputPathFromArgs(process.argv.slice(2))));
} catch (error) {
  console.error('Could not generate the verified dependency SBOM: ' + (error.stack ?? error));
  process.exitCode = 1;
}
