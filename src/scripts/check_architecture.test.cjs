'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const checker = path.join(__dirname, 'check_architecture.cjs');

function fixture(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-architecture-'));
  const write = (relative, contents) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
  };
  write('tsconfig.json', JSON.stringify({ compilerOptions: {
    target: 'ES2022', module: 'Node16', moduleResolution: 'Node16', baseUrl: '.',
    paths: { '@core/*': ['src/core/*'] },
  } }));
  write('src/core/protected.ts', 'export const safe = true;\n');
  write('src/main/tabs.ts', 'export const tabs = true;\n');
  write('src/tools/page_tools_dispatcher.ts', 'export const dispatcher = true;\n');
  write('src/main.ts', 'export {};\n');
  write('openspec/changes/consolidate-browser-architecture-boundaries/architecture-boundaries.json', JSON.stringify({
    schemaVersion: 1,
    typescript: {
      protectedModules: [{ path: 'src/core/protected.ts', role: 'fixture', runtimeImports: 'deny',
        allowedTypeImports: ['src/core/sidecar.ts'], forbiddenTargets: ['electron', 'src/renderer/**'] }],
      tabDispatcherBoundary: { dispatcher: 'src/tools/page_tools_dispatcher.ts',
        prohibitedRuntimeEdge: 'src/main/tabs.ts -> src/tools/page_tools_dispatcher.ts' },
    },
  }));
  try { return run({ root, write }); }
  finally { fs.rmSync(root, { recursive: true, force: true }); }
}

function runChecker(root) {
  return spawnSync(process.execPath, [checker, '--root', root], { encoding: 'utf8' });
}

test('rejects a direct Electron import with its source path', () => fixture(({ root, write }) => {
  write('src/core/protected.ts', "import { app } from 'electron';\nvoid app;\n");
  const result = runChecker(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /runtime dependency is forbidden/);
  assert.match(result.stderr, /src\/core\/protected\.ts -> electron/);
}));

test('follows a re-export to a forbidden runtime dependency', () => fixture(({ root, write }) => {
  write('src/core/protected.ts', "import { app } from './adapter';\nvoid app;\n");
  write('src/core/adapter.ts', "export { app } from 'electron';\n");
  const result = runChecker(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /src\/core\/protected\.ts -> src\/core\/adapter\.ts -> electron/);
}));

test('rejects the tabs and dispatcher value cycle with the full runtime path', () => fixture(({ root, write }) => {
  write('src/main/tabs.ts', "import { dispatcher } from '../tools/page_tools_dispatcher';\nvoid dispatcher;\n");
  write('src/tools/page_tools_dispatcher.ts', "import { tabs } from '../main/tabs';\nvoid tabs;\n");
  const result = runChecker(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /runtime cycle path src\/main\/tabs\.ts -> src\/tools\/page_tools_dispatcher\.ts/);
}));

test('allows only an explicitly listed type-only contract import', () => fixture(({ root, write }) => {
  write('src/core/protected.ts', "import type { SidecarContract } from './sidecar';\nexport type Contract = SidecarContract;\n");
  write('src/core/sidecar.ts', 'export interface SidecarContract { readonly state: string }\n');
  const result = runChecker(root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /no prohibited runtime path/);
}));

test('allows the dispatcher adapter to be mounted through composition without a value cycle', () => fixture(({ root, write }) => {
  write('src/main/tabs.ts', "import type { PageToolsDispatcher } from '../tools/page_tools_dispatcher';\nexport function registerTabsRuntime(_runtime: { dispatcher: PageToolsDispatcher }) {}\n");
  write('src/tools/page_tools_dispatcher.ts', "import { tabs } from '../main/tabs';\nexport interface PageToolsDispatcher { attach(): void }\nvoid tabs;\n");
  write('src/main.ts', "import { registerTabsRuntime } from './main/tabs';\nimport { dispatcher } from './tools/page_tools_dispatcher';\nregisterTabsRuntime({ dispatcher });\n");
  const result = runChecker(root);
  assert.equal(result.status, 0, result.stderr);
}));

test('does not let a narrow type-only exception authorize another edge', () => fixture(({ root, write }) => {
  write('src/core/protected.ts', "import type { SidecarContract } from './sidecar';\nimport type { OtherContract } from './other';\nexport type Contract = SidecarContract | OtherContract;\n");
  write('src/core/sidecar.ts', 'export interface SidecarContract { readonly state: string }\n');
  write('src/core/other.ts', 'export interface OtherContract { readonly value: string }\n');
  const result = runChecker(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /type-only import is not listed as allowed/);
  assert.match(result.stderr, /src\/core\/protected\.ts:2 -> src\/core\/other\.ts/);
}));
