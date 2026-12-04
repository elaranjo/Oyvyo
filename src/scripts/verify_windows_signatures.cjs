/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const files = process.argv.slice(2).map((file) => path.resolve(file));
const SIDECAR_NAME = 'oyvyo-agent.exe';

function verifyFiles(inputFiles, { platform = process.platform, run = spawnSync, log = console.log } = {}) {
  if (platform !== 'win32') throw new Error('Windows signature verification must run on Windows.');
  const names = Array.isArray(inputFiles) ? inputFiles.map((file) => path.basename(file).toLowerCase()) : [];
  if (!Array.isArray(inputFiles) || inputFiles.length < 3 || inputFiles.some((file) => !fs.existsSync(file)) ||
      !names.includes('oyvyo.exe') || !names.includes(SIDECAR_NAME) ||
      !names.some((name) => name.startsWith('oyvyo setup ') && name.endsWith('.exe'))) {
    throw new Error('Pass existing signed executable, installer, and oyvyo-agent.exe sidecar paths.');
  }

  let commonThumbprint;
  for (const file of inputFiles) {
    const escapedPath = file.replaceAll("'", "''");
    const command = `$ErrorActionPreference = 'Stop'; $signature = Get-AuthenticodeSignature -LiteralPath '${escapedPath}'; if ($signature.Status -ne 'Valid') { Write-Error "Invalid Authenticode signature: $($signature.Status)"; exit 1 }; [pscustomobject]@{ status = $signature.Status; thumbprint = $signature.SignerCertificate.Thumbprint; subject = $signature.SignerCertificate.Subject } | ConvertTo-Json -Compress`;
    const result = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`PowerShell rejected ${path.basename(file)}: ${(result.stderr || result.stdout).trim()}`);
    let signature;
    try { signature = JSON.parse(result.stdout.trim()); }
    catch { throw new Error(`PowerShell returned invalid signature metadata for ${path.basename(file)}.`); }
    if (signature?.status !== 'Valid' || typeof signature.thumbprint !== 'string' || !/^[a-f0-9]{40,64}$/i.test(signature.thumbprint) ||
        typeof signature.subject !== 'string' || signature.subject.length === 0) {
      throw new Error(`PowerShell returned incomplete signature metadata for ${path.basename(file)}.`);
    }
    const thumbprint = signature.thumbprint.toUpperCase();
    if (commonThumbprint && thumbprint !== commonThumbprint) {
      throw new Error(`Authenticode signer mismatch for ${path.basename(file)}.`);
    }
    commonThumbprint = thumbprint;
    log(`Authenticode validation passed for ${path.basename(file)}: ${signature.subject}`);
  }
  return { files: inputFiles.length, signerThumbprint: commonThumbprint };
}

if (require.main === module) verifyFiles(files);

module.exports = { SIDECAR_NAME, verifyFiles };
