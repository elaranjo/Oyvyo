#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const masterTasksPath = path.join(root, 'openspec/changes/validate-browser-production-release/tasks.md');
const isolationTasksPath = path.join(root, 'openspec/changes/enforce-browser-context-isolation/tasks.md');
const requestedGate = process.argv[2];
const gates = {
  lifecycle: ['2.2'],
  privileged: ['2.2'],
  vault: ['2.2'],
};

function taskDone(file, taskId) {
  const content = fs.readFileSync(file, 'utf8');
  const line = content.split(/\r?\n/).find((entry) => entry.includes(` ${taskId} `) && /^- \[[ x]\]/.test(entry));
  if (!line) throw new Error(`Required task ${taskId} was not found in ${path.relative(root, file)}.`);
  return /^- \[x\]/i.test(line);
}

if (!gates[requestedGate]) {
  console.error(`Usage: node ${path.relative(root, __filename)} <${Object.keys(gates).join('|')}>`);
  process.exit(2);
}

try {
  const missing = [];
  if (!taskDone(masterTasksPath, '2.1')) missing.push('master task 2.1 (native dependency gate)');
  if (!taskDone(masterTasksPath, '2.2')) missing.push('master task 2.2');
  const tasks = fs.readFileSync(isolationTasksPath, 'utf8');
  const pending = tasks.split(/\r?\n/).filter((line) => /^- \[ \] /.test(line));
  if (pending.length) missing.push(`enforce-browser-context-isolation (${pending.length} open tasks)`);
  if (missing.length) {
    console.error(`BLOCKED ${requestedGate}: prerequisite browser context isolation is incomplete: ${missing.join(', ')}.`);
    process.exit(1);
  }
  console.log(`READY ${requestedGate}: browser context isolation prerequisite is complete.`);
} catch (error) {
  console.error(`BLOCKED ${requestedGate}: ${error instanceof Error ? error.message : 'unable to evaluate prerequisite.'}`);
  process.exit(1);
}
