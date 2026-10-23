/* eslint-disable @typescript-eslint/no-var-requires */
const assert = require('node:assert/strict');
const { app } = require('electron');

async function main() {
  await app.whenReady();
  const Database = require('better-sqlite3');
  const robot = require('robotjs');
  const database = new Database(':memory:');
  try {
    database.exec('CREATE TABLE smoke_check (value INTEGER NOT NULL)');
    database.prepare('INSERT INTO smoke_check (value) VALUES (?)').run(42);
    assert.equal(database.prepare('SELECT value FROM smoke_check').get().value, 42);
  } finally {
    database.close();
  }

  assert.equal(typeof robot.getScreenSize, 'function');
  assert.equal(typeof robot.getMousePos, 'function');
  const screen = robot.getScreenSize();
  const pointer = robot.getMousePos();
  assert(Number.isInteger(screen.width) && screen.width > 0, 'RobotJS returned an invalid screen width.');
  assert(Number.isInteger(screen.height) && screen.height > 0, 'RobotJS returned an invalid screen height.');
  assert(Number.isInteger(pointer.x) && Number.isInteger(pointer.y), 'RobotJS returned invalid pointer coordinates.');

  console.log(JSON.stringify({
    status: 'passed',
    electron: process.versions.electron,
    node: process.versions.node,
    modules: { betterSqlite3: require('better-sqlite3/package.json').version },
    screen,
    pointer,
  }, null, 2));
  app.quit();
}

main().catch((error) => {
  console.error('Native module smoke failed: ' + (error.stack ?? error));
  app.exit(1);
});
