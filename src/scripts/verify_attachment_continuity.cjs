// Run independent Electron processes against a disposable profile and a loopback fixture.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-continuity-'));
const run = (phase) => {
  const result = spawnSync(
    require('electron'),
    [path.join(__dirname, 'verify_attachment_chat.cjs'), '--continuity=' + phase],
    {
      env: { ...process.env, OYVYO_ACCEPTANCE_ROOT: root },
      encoding: 'utf8',
      timeout: 95000,
      maxBuffer: 12 * 1024 * 1024
    }
  );
  if (result.status !== 0) {
    const log = (result.stdout + '\n' + result.stderr)
      .split('\n')
      .filter((s) => !s.includes('No handler registered'))
      .slice(-80)
      .map((s) => s.slice(0, 1600))
      .join('\n');
    throw new Error(phase + ' failed: ' + (result.error?.message ?? result.status) + '\n' + log);
  }
  const line = result.stdout.split('\n').find((s) => s.startsWith('{"phase":'));
  assert.ok(line);
  console.log(line);
  return JSON.parse(line);
};
try {
  fs.writeFileSync(path.join(root, 'acceptance-fixture'), 'loopback only');
  const first = run('first');
  for (const name of ['dados.txt', 'ficha-final.pdf', 'retificacao.txt'])
    fs.renameSync(path.join(root, name), path.join(root, 'moved-' + name));
  assert.notEqual(run('second').pid, first.pid);
  const routing = run('routing-first');
  fs.renameSync(path.join(root,'relatorio.pdf'),path.join(root,'moved-relatorio.pdf'));
  assert.notEqual(run('routing-second').pid,routing.pid);
  run('private-first');
  run('private-second');
  const marker = fs.readFileSync(path.join(root, 'private-check'));
  function inspect(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) inspect(file);
      else if (entry.isFile())
        assert.ok(
          !fs.readFileSync(file).includes(marker),
          'private source marker persisted in ' + entry.name
        );
    }
  }
  inspect(path.join(root, 'app'));
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
