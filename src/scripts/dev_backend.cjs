// Restart Electron only after a successful complete TypeScript compilation.
const { spawn } = require('node:child_process');
const electron = require('electron');
const path = require('node:path');
const compiler = spawn(process.execPath, [require.resolve('typescript/bin/tsc'), '--watch', '--preserveWatchOutput', '--pretty', 'false'], { stdio: ['inherit', 'pipe', 'inherit'] });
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
compiler.stdout.on('data', chunk => {
  process.stdout.write(chunk);
  output += chunk.toString();
  const lines = output.split('\n'); output = lines.pop();
  for (const line of lines) {
    if (line.includes('Found 0 errors. Watching for file changes.')) {
      restarting = restarting.then(async () => {
        await stopApp();
        if (!stopping) app = spawn(electron, ['.'], {
          stdio: 'inherit',
          env: {
            ...process.env,
            OYVYO_AGENT_BIN: process.env.OYVYO_AGENT_BIN || path.resolve(
              process.cwd(),
              'target/debug',
              process.platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent',
            ),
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
