/* eslint-disable @typescript-eslint/no-var-requires */
// Trust or remove the repository's test-only localhost CA in the current
// account's trust store. CI runners are disposable; this CA is never packaged.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const operation = process.argv[2];
const label = "Oyvyo Packaged HTTPS Smoke CA";
const certificate = path.resolve(__dirname, "../../.github/fixtures/https/test-ca.crt");

if (!["trust", "remove"].includes(operation)) {
  console.error("Usage: node manage_https_smoke_ca.cjs <trust|remove>");
  process.exit(2);
}
if (!fs.existsSync(certificate)) throw new Error(`HTTPS smoke CA not found: ${certificate}`);

function run(command, args, { allowFailure = false } = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", stdio: "inherit" });
  if (result.error) throw result.error;
  if (!allowFailure && result.status !== 0)
    throw new Error(`${command} exited with status ${result.status}`);
}

if (process.platform === "darwin") {
  const keychain = path.join(os.homedir(), "Library/Keychains/login.keychain-db");
  if (operation === "trust")
    run("security", ["add-trusted-cert", "-r", "trustRoot", "-k", keychain, certificate]);
  else run("security", ["remove-trusted-cert", certificate], { allowFailure: true });
} else if (process.platform === "win32") {
  if (operation === "trust") run("certutil", ["-user", "-f", "-addstore", "Root", certificate]);
  else run("certutil", ["-user", "-delstore", "Root", label], { allowFailure: true });
} else {
  const database = path.join(os.homedir(), ".pki/nssdb");
  fs.mkdirSync(database, { recursive: true });
  const dbPrefix = `sql:${database}`;
  if (operation === "trust") {
    if (!fs.existsSync(path.join(database, "cert9.db")))
      run("certutil", ["-N", "-d", dbPrefix, "--empty-password"]);
    run("certutil", ["-A", "-d", dbPrefix, "-t", "C,,", "-n", label, "-i", certificate]);
  } else {
    run("certutil", ["-D", "-d", dbPrefix, "-n", label], { allowFailure: true });
  }
}

console.log(`HTTPS smoke CA ${operation} completed for ${process.platform}.`);
