const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const EVIDENCE_ROOT = 'docs/evidence';
const CACHE_DIRECTORY_NAMES = new Set([
  'cache',
  'cachedata',
  'code cache',
  'dawncache',
  'dawngraphitecache',
  'dawnwebgpucache',
  'gpucache',
  'gpupersistentcache',
  'shadercache',
]);
const BINARY_SIGNATURES = [
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  Buffer.from([0xcf, 0xfa, 0xed, 0xfe]),
  Buffer.from([0xfe, 0xed, 0xfa, 0xcf]),
  Buffer.from([0xce, 0xfa, 0xed, 0xfe]),
  Buffer.from([0xfe, 0xed, 0xfa, 0xce]),
  Buffer.from([0xca, 0xfe, 0xba, 0xbe]),
  Buffer.from('MZ'),
];
const SQLITE_SIGNATURE = Buffer.from('SQLite format 3\0');

function evidencePathViolation(relativePath) {
  const segments = relativePath.split(/[\\/]+/).filter(Boolean);
  const directories = segments.slice(0, -1).map(segment => segment.toLowerCase());
  if (directories.some(segment => /^profile(?:[-_]|$)/.test(segment))) {
    return 'browser profile directory';
  }
  if (directories.some(segment => segment === 'target')) {
    return 'build target directory';
  }
  if (directories.some(segment => CACHE_DIRECTORY_NAMES.has(segment))) {
    return 'runtime cache directory';
  }

  const filename = (segments.at(-1) || '').toLowerCase();
  if (/\.(?:sqlite|sqlite3|db)$/.test(filename) || ['cookies', 'history', 'local state'].includes(filename)) {
    return 'persisted browser state';
  }
  return null;
}

function evidenceContentViolation(bytes) {
  if (bytes.subarray(0, SQLITE_SIGNATURE.length).equals(SQLITE_SIGNATURE)) {
    return 'SQLite database';
  }
  if (BINARY_SIGNATURES.some(signature => bytes.subarray(0, signature.length).equals(signature))) {
    return 'native executable';
  }
  return null;
}

function inspectTrackedPaths(paths, readFile) {
  const violations = [];
  for (const relativePath of paths) {
    const pathViolation = evidencePathViolation(relativePath);
    if (pathViolation) {
      violations.push({ path: relativePath, reason: pathViolation });
      continue;
    }
    const contentViolation = evidenceContentViolation(readFile(relativePath));
    if (contentViolation) violations.push({ path: relativePath, reason: contentViolation });
  }
  return violations;
}

function verifyRepository(root = process.cwd()) {
  const tracked = execFileSync('git', ['ls-files', '-z', '--', EVIDENCE_ROOT], {
    cwd: root,
    maxBuffer: 64 * 1024 * 1024,
  });
  const paths = tracked.toString('utf8').split('\0').filter(Boolean).filter(relativePath =>
    fs.existsSync(path.join(root, relativePath)),
  );
  return inspectTrackedPaths(paths, relativePath => {
    const descriptor = fs.openSync(path.join(root, relativePath), 'r');
    try {
      const prefix = Buffer.alloc(16);
      const bytesRead = fs.readSync(descriptor, prefix, 0, prefix.length, 0);
      return prefix.subarray(0, bytesRead);
    } finally {
      fs.closeSync(descriptor);
    }
  });
}

if (require.main === module) {
  const violations = verifyRepository(process.argv[2] || process.cwd());
  if (violations.length) {
    process.stderr.write(violations.map(item => item.path + ': ' + item.reason).join('\n') + '\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('Evidence tree policy passed.\n');
  }
}

module.exports = { evidencePathViolation, evidenceContentViolation, inspectTrackedPaths, verifyRepository };
