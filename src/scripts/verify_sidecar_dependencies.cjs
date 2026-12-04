const { spawnSync } = require('node:child_process');
const path = require('node:path');

const forbidden = new Set(['ort', 'ort-sys', 'ndarray', 'tokenizers']);

function inspectTree(tree) {
  const lines = tree.trim().split(/\r?\n/);
  if (!/^oyvyo-agent-sidecar v\S+/.test(lines[0] || '')) {
    throw new Error('Cargo did not return the expected sidecar dependency tree.');
  }
  const found = new Set();
  for (const line of lines) {
    const match = /^([^\s]+) v\S+/.exec(line);
    if (!match) throw new Error('Cargo returned an unrecognized dependency tree line.');
    if (forbidden.has(match[1])) found.add(match[1]);
  }
  if (found.size) throw new Error(`Disabled inference dependencies in sidecar production graph: ${[...found].sort().join(', ')}`);
}

function verify(options = {}) {
  const args = ['tree', '--locked', '-p', 'oyvyo-agent-sidecar', '--edges', 'normal', '--prefix', 'none', '--format', '{p}'];
  if (options.target) args.push('--target', options.target);
  if (options.offline) args.push('--offline');
  const result = spawnSync('cargo', args, { cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`Cargo dependency inspection failed: ${result.error?.message || result.stderr.trim() || `exit ${result.status}`}`);
  inspectTree(result.stdout);
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const offline = args.includes('--offline');
    const positional = args.filter(arg => arg !== '--offline');
    if (positional.length > 1 || (positional[0] && !/^[\w.-]+$/.test(positional[0]))) throw new Error('Usage: node verify_sidecar_dependencies.cjs [target-triple] [--offline]');
    verify({ target: positional[0], offline });
    console.log('Sidecar production dependency graph excludes disabled inference packages.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { inspectTree, verify };
