// Restart Electron only after a successful complete TypeScript compilation.
const { spawn, spawnSync } = require('node:child_process');
const electron = require('electron');
const esbuild = require('esbuild');
const path = require('node:path');
const projectRoot = process.cwd();

// Do not let Electron boot against an older debug sidecar: the TypeScript
// watcher cannot detect Rust capability or protocol changes on its own.
const sidecarBuild = spawnSync('cargo', [
  'build',
  '--manifest-path',
  path.join(projectRoot, 'crates/oyvyo-agent-sidecar/Cargo.toml'),
], { cwd: projectRoot, stdio: 'inherit' });
if (sidecarBuild.error) {
  console.error(`[dev:backend] Could not build the Rust sidecar: ${sidecarBuild.error.message}`);
  process.exit(1);
}
if (sidecarBuild.status !== 0) {
  process.exit(sidecarBuild.status || 1);
}

const builtSidecarPath = path.resolve(
  projectRoot,
  'target/debug',
  process.platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent',
);
const sidecarPath = process.env.OYVYO_AGENT_BIN
  ? path.resolve(process.env.OYVYO_AGENT_BIN)
  : builtSidecarPath;
if (sidecarPath !== builtSidecarPath) {
  console.warn(`[dev:backend] OYVYO_AGENT_BIN overrides the freshly built sidecar: ${sidecarPath}`);
} else {
  console.info(`[dev:backend] Using freshly built Rust sidecar: ${sidecarPath}`);
}

const compiler = spawn(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.build.json', '--watch', '--preserveWatchOutput', '--pretty', 'false'], { stdio: ['inherit', 'pipe', 'inherit'] });
let app;
let restarting = Promise.resolve();
let stopping = false;
let output = '';
async function stopApp() {
  const child = app; app = undefined;
  if (!child || child.exitCode !== null) return;
  await new Promise(resolve => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 4000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    child.kill('SIGTERM');
  });
}
function buildPreload() {
  try {
    esbuild.buildSync({
      entryPoints: [path.join(projectRoot, 'src/preload.ts')],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['electron'],
      outfile: path.join(projectRoot, 'dist/preload.js'),
    });
    console.info('[dev:backend] Built bundled Electron preload.');
    return true;
  } catch (error) {
    console.error('[dev:backend] Could not build the Electron preload:', error);
    return false;
  }
}
compiler.stdout.on('data', chunk => {
  process.stdout.write(chunk);
  output += chunk.toString();
  const lines = output.split('\n'); output = lines.pop();
  for (const line of lines) {
    if (line.includes('Found 0 errors. Watching for file changes.')) {
      restarting = restarting.then(async () => {
        if (stopping || !buildPreload()) return;
        await stopApp();
        if (!stopping) app = spawn(electron, ['.'], {
          stdio: 'inherit',
            env: {
              ...process.env,
              OYVYO_AGENT_BIN: sidecarPath,
            },
        });
      });
    }
  }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
  if (stopping) return;
  stopping = true; compiler.kill(signal); await stopApp(); process.exit(0);
});
compiler.on('exit', async code => { if (!stopping) { stopping = true; await stopApp(); process.exit(code ?? 1); } });
