/* eslint-disable @typescript-eslint/no-var-requires */
const { spawn } = require("node:child_process");
const readline = require("node:readline");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const executableName = process.platform === "win32" ? "oyvyo-agent.exe" : "oyvyo-agent";
const requestedBinary = process.argv[2] || process.env.OYVYO_SIDECAR_PATH;
const binaryCandidates = requestedBinary
  ? [path.resolve(requestedBinary)]
  : [
      path.resolve(process.cwd(), "target/debug", executableName),
      path.resolve(process.cwd(), "target/release", executableName),
    ];
const binaryArg = binaryCandidates.find((candidate) => fs.existsSync(candidate));
if (!binaryArg) {
  console.error("No sidecar binary found. Build it or set OYVYO_SIDECAR_PATH.");
  process.exit(2);
}

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-sidecar-smoke-"));
const child = spawn(binaryArg, [], {
  stdio: ["pipe", "pipe", "inherit"],
  windowsHide: true,
  env: { ...process.env, OYVYO_USER_DATA_DIR: userDataDir }
});
const pending = new Map();
const lines = readline.createInterface({ input: child.stdout });
let sequence = 0;
let finished = false;

lines.on("line", (line) => {
  let envelope;
  try {
    envelope = JSON.parse(line);
  } catch {
    fail(new Error("Malformed JSON on sidecar stdout"));
    return;
  }
  const request = pending.get(envelope.request_id);
  if (!request) return;
  pending.delete(envelope.request_id);
  clearTimeout(request.timer);
  if (envelope.error)
    request.reject(new Error(`${envelope.error.code}: ${envelope.error.message}`));
  else request.resolve(envelope.response);
});
child.once("error", fail);
child.once("exit", () => fs.rmSync(userDataDir, { recursive: true, force: true }));
child.once("exit", (code) => {
  if (!finished && pending.size) fail(new Error(`Sidecar exited before replying (${code})`));
});

function request(type, payload, timeoutMs = 10_000) {
  const requestId = `native-smoke-${++sequence}`;
  const response = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`Timed out waiting for ${type}`));
    }, timeoutMs);
    pending.set(requestId, { resolve, reject, timer });
  });
  const frame = {
    protocol_version: 2,
    request_id: requestId,
    type,
    ...(payload === undefined ? {} : { payload })
  };
  child.stdin.write(`${JSON.stringify(frame)}\n`);
  return response;
}

function fail(error) {
  if (finished) return;
  finished = true;
  console.error(`Sidecar protocol smoke failed: ${error instanceof Error ? error.message : error}`);
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(error);
  }
  pending.clear();
  if (child.exitCode === null) child.kill();
  process.exitCode = 1;
}

async function main() {
  const hello = await request("hello", { supported_versions: [2] });
  if (hello?.type !== "hello" || hello.payload?.protocol_version !== 2) {
    throw new Error("Sidecar handshake returned an incompatible protocol version");
  }
  for (const capability of [
    "agent.effect-verification.v1",
    "agent.completion-assessment.v1",
    "agent.completion-assessment.v2",
    "agent.objective-revision.v1",
    "agent.task-suspension.v1",
    "providers.macro-planning",
    "providers.action-planning",
    "providers.vision-assessment",
    "providers.vision-assessment.v2",
    "profile.storage"
  ]) {
    if (!hello.payload.capabilities.includes(capability)) {
      throw new Error(`Sidecar handshake is missing required capability: ${capability}`);
    }
  }
  const pong = await request("ping");
  if (pong?.type !== "pong") throw new Error("Sidecar did not answer ping");
  const shutdown = await request("shutdown");
  if (shutdown?.type !== "shutdown_accepted")
    throw new Error("Sidecar did not acknowledge shutdown");
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Sidecar did not exit cleanly")), 3_000);
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Sidecar shutdown exited with code ${code}`));
    });
  });
  finished = true;
  console.log("Native sidecar handshake, ping, and graceful shutdown passed.");
}

main().catch(fail);
