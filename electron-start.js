#!/usr/bin/env node

// Simple launcher script that starts Electron with the compiled main.js
const { spawn } = require('child_process');
const path = require('path');

const electronPath = require('electron');
const mainPath = path.join(__dirname, 'dist', 'main.js');

const child = spawn(electronPath, [mainPath], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '0' }
});

child.on('close', (code) => {
  process.exit(code);
});
