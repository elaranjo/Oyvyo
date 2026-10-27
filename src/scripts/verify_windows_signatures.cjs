/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const files = process.argv.slice(2).map((file) => path.resolve(file));
if (process.platform !== 'win32') throw new Error('Windows signature verification must run on Windows.');
if (files.length === 0 || files.some((file) => !fs.existsSync(file))) {
  throw new Error('Pass existing signed executable and installer paths.');
}

for (const file of files) {
  const escapedPath = file.replaceAll("'", "''");
  const command = `$signature = Get-AuthenticodeSignature -LiteralPath '${escapedPath}'; if ($signature.Status -ne 'Valid') { Write-Error \"Invalid Authenticode signature: $($signature.Status)\"; exit 1 }; Write-Output $signature.SignerCertificate.Subject`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`PowerShell rejected ${path.basename(file)}: ${(result.stderr || result.stdout).trim()}`);
  console.log(`Authenticode validation passed for ${path.basename(file)}: ${result.stdout.trim()}`);
}
