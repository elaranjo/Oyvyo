/* eslint-disable @typescript-eslint/no-var-requires */
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { readFile, writeFile } = require("node:fs/promises");
const { sampleProcessTree } = require("./process_memory_sampler.cjs");

const [binaryInput, modelDirInput, llamaInput, imageArg] = process.argv.slice(2);
const executableName = process.platform === "win32" ? "oyvyo-agent.exe" : "oyvyo-agent";
const binaryCandidates = binaryInput || process.env.OYVYO_SIDECAR_PATH
  ? [path.resolve(binaryInput || process.env.OYVYO_SIDECAR_PATH)]
  : ["target/debug", "target/release"].map((directory) =>
      path.resolve(process.cwd(), directory, executableName)
    );
const binaryArg = binaryCandidates.find((candidate) => fs.existsSync(candidate));
const modelDirCandidates = [
  modelDirInput,
  process.env.OYVYO_TEST_MODELS_DIR,
  process.env.OYVYO_MODELS_DIR,
  path.join(os.homedir(), "Library/Application Support/Oyvyo/models"),
  path.join(os.homedir(), "Library/Application Support/oyvyo/models"),
  path.join(os.homedir(), ".local/share/oyvyo/models"),
  path.join(os.homedir(), ".config/oyvyo/models"),
].filter(Boolean);
const modelDirArg = modelDirCandidates.find((candidate) => fs.existsSync(candidate));
const defaultLlama = path.resolve(
  process.cwd(),
  "build-resources/llama-runtime",
  process.platform === "win32" ? "llama-server.exe" : "llama-server",
);
const llamaArg = llamaInput || process.env.OYVYO_LLAMA_SERVER || defaultLlama;
if (!binaryArg || !modelDirArg || !fs.existsSync(llamaArg)) {
  console.error("Sidecar, installed model directory, and llama-server are required; set OYVYO_SIDECAR_PATH, OYVYO_TEST_MODELS_DIR, and OYVYO_LLAMA_SERVER or pass them as arguments.");
  process.exit(2);
}

const imagePath =
  imageArg ||
  path.resolve(
    __dirname,
    "../../crates/oyvyo-agent-sidecar/tests/fixtures/showui-red-action-button.png"
  );
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-showui-smoke-"));
const child = spawn(path.resolve(binaryArg), [], {
  stdio: ["pipe", "pipe", "inherit"],
  windowsHide: true,
  env: {
    ...process.env,
    OYVYO_USER_DATA_DIR: userDataDir,
    OYVYO_MODELS_DIR: path.resolve(modelDirArg),
    OYVYO_LLAMA_SERVER: path.resolve(llamaArg)
  }
});
const pending = new Map();
const lines = createInterface({ input: child.stdout });
let sequence = 0;
let settled = false;
let samplePhase = "startup";
let sampling = false;
const memoryReport = {
  schemaVersion: 1,
  platform: process.platform,
  arch: process.arch,
  metric: "sum of process-tree resident set size; shared pages may be counted more than once",
  samplingIntervalMs: 500,
  status: "running",
  qwen: { samples: 0, peakTreeRssKb: 0, peakCpuPercent: 0 },
  showui: { samples: 0, peakTreeRssKb: 0, peakCpuPercent: 0 }
};
const previousCpu = new Map();
const sampleTimer = setInterval(() => {
  if (sampling || !child.pid || child.exitCode !== null) return;
  sampling = true;
  try {
    const sample = sampleProcessTree(child.pid);
    const sampledAt = Date.now();
    let cpuPercent = 0;
    for (const item of sample.processes) {
      if (Number.isFinite(item.cpuPercent)) {
        cpuPercent += item.cpuPercent;
      } else if (Number.isFinite(item.cpuSeconds)) {
        const previous = previousCpu.get(item.pid);
        if (previous) {
          cpuPercent +=
            Math.max(0, item.cpuSeconds - previous.cpuSeconds) *
            (100000 / Math.max(1, sampledAt - previous.sampledAt));
        }
        previousCpu.set(item.pid, { cpuSeconds: item.cpuSeconds, sampledAt });
      }
    }
    const key = samplePhase.startsWith("qwen")
      ? "qwen"
      : samplePhase.startsWith("showui")
        ? "showui"
        : null;
    if (key) {
      const bucket = memoryReport[key];
      bucket.samples += 1;
      bucket.peakCpuPercent = Math.max(bucket.peakCpuPercent, cpuPercent);
      if (sample.rssKb > bucket.peakTreeRssKb) {
        bucket.peakTreeRssKb = sample.rssKb;
        bucket.peakProcessCount = sample.processCount;
        bucket.peakProcesses = sample.processes;
      }
    }
  } catch (error) {
    memoryReport.samplingError = error instanceof Error ? error.message : String(error);
  } finally {
    sampling = false;
  }
}, 500);
let phaseStartedAt = Date.now();

function advancePhase(phase) {
  const metric = {
    "qwen-load": ["qwen", "loadMs"],
    "qwen-inference": ["qwen", "inferenceMs"],
    "showui-load": ["showui", "loadMs"],
    "showui-inference": ["showui", "inferenceMs"]
  }[samplePhase];
  if (metric) memoryReport[metric[0]][metric[1]] = Date.now() - phaseStartedAt;
  samplePhase = phase;
  phaseStartedAt = Date.now();
}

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
child.once("exit", (code) => {
  if (pending.size) fail(new Error(`Sidecar exited before replying (${code})`));
});

function request(type, payload, timeoutMs = 10_000) {
  const requestId = `showui-smoke-${++sequence}`;
  const promise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`Timed out waiting for ${type}`));
    }, timeoutMs);
    pending.set(requestId, { resolve, reject, timer });
  });
  child.stdin.write(
    `${JSON.stringify({ protocol_version: 2, request_id: requestId, type, ...(payload === undefined ? {} : { payload }) })}\n`
  );
  return promise;
}

function fail(error) {
  if (settled) return;
  settled = true;
  memoryReport.status = "failed";
  memoryReport.error = error instanceof Error ? error.message : String(error);
  console.error(`ShowUI sidecar smoke failed: ${error instanceof Error ? error.message : error}`);
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(error);
  }
  pending.clear();
}

async function stop() {
  clearInterval(sampleTimer);
  if (child.exitCode !== null || child.signalCode !== null) {
    if (process.env.OYVYO_MEMORY_REPORT_PATH) {
      await writeFile(
        process.env.OYVYO_MEMORY_REPORT_PATH,
        `${JSON.stringify(memoryReport, null, 2)}\n`
      );
    }
    fs.rmSync(userDataDir, { recursive: true, force: true });
    return;
  }
  try {
    await request("shutdown", undefined, 2_000);
  } catch {
    child.kill();
  }
  await new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    const timer = setTimeout(() => {
      child.kill();
      resolve();
    }, 3_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  if (process.env.OYVYO_MEMORY_REPORT_PATH) {
    await writeFile(
      process.env.OYVYO_MEMORY_REPORT_PATH,
      `${JSON.stringify(memoryReport, null, 2)}\n`
    );
  }
  fs.rmSync(userDataDir, { recursive: true, force: true });
}

async function waitForVerifiedModel(modelId, label, timeoutMs = 30 * 60_000) {
  let status = (await request("model_get_download_status", { model_id: modelId })).payload.status;
  if (["missing", "partial"].includes(status.status)) {
    console.log(`${label} artifacts are ${status.status}; starting download and verification.`);
    const started = await request("model_download_start", { model_id: modelId });
    if (started?.type === "model_failed") {
      throw new Error(`${label} download could not start: ${started.payload.message}`);
    }
    status = started?.payload?.status || status;
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (status.status === "installed") return status;
    if (["error", "unavailable"].includes(status.status)) {
      throw new Error(`${label} model is ${status.status}: ${status.error || "unknown error"}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    status = (await request("model_get_download_status", { model_id: modelId })).payload.status;
  }
  throw new Error(
    `${label} model did not finish download and verification within ${timeoutMs / 60_000} minutes (last state: ${status.status})`
  );
}

async function main() {
  const hello = await request("hello", { supported_versions: [2] });
  if (
    hello?.type !== "hello" ||
    !hello.payload.capabilities.includes("models.showui-vision") ||
    !hello.payload.capabilities.includes("profile.storage")
  ) {
    throw new Error("Invalid sidecar handshake or missing ShowUI/SQLite capability");
  }
  console.log("Sidecar handshake and ShowUI capability passed.");
  advancePhase("qwen-load");

  await waitForVerifiedModel("qwen2.5-0.5b", "Qwen");
  const qwenLoaded = await request("model_load", { model_id: "qwen2.5-0.5b" }, 240_000);
  if (qwenLoaded?.type !== "model_loaded" || qwenLoaded.payload.model_id !== "qwen2.5-0.5b") {
    throw new Error(`Qwen reasoning worker did not load: ${JSON.stringify(qwenLoaded)}`);
  }
  advancePhase("qwen-inference");
  const qwenResult = await request(
    "model_chat",
    {
      messages: [
        {
          role: "user",
          content: "Return a JSON object with the boolean property ready set to true."
        }
      ],
      format: "json",
      schema: {
        type: "object",
        properties: { ready: { type: "boolean" } },
        required: ["ready"],
        additionalProperties: false
      },
      max_tokens: 32,
      temperature: 0
    },
    240_000
  );
  const qwenText = qwenResult?.payload?.text;
  let qwenJson;
  try {
    qwenJson = JSON.parse(qwenText);
  } catch {
    throw new Error(`Qwen returned invalid JSON: ${qwenText}`);
  }
  if (
    qwenResult?.type !== "model_output" ||
    qwenResult.payload.model_id !== "qwen2.5-0.5b" ||
    qwenJson.ready !== true
  ) {
    throw new Error(`Qwen structured reasoning smoke failed: ${JSON.stringify(qwenResult)}`);
  }
  console.log("Qwen2.5 reasoning and structured output passed.");
  advancePhase("idle-after-qwen");
  await request("model_unload", { model_id: "qwen2.5-0.5b" });
  advancePhase("showui-load");

  await waitForVerifiedModel("showui-2b", "ShowUI");

  const loaded = await request("model_load", { model_id: "showui-2b" }, 240_000);
  if (loaded?.type !== "model_loaded" || loaded.payload.model_id !== "showui-2b") {
    throw new Error(`ShowUI worker did not load: ${JSON.stringify(loaded)}`);
  }
  console.log("ShowUI GGUF + mmproj worker loaded.");
  advancePhase("showui-inference");

  const image = (await readFile(imagePath)).toString("base64");
  const output = await request(
    "vision_analyze",
    {
      image_base64: image,
      prompt:
        "Find the large red action button. Return only its center point as [x, y], normalized from 0 to 1. If absent, return null.",
      mode: "grounding"
    },
    240_000
  );
  const text = output?.payload?.text;
  if (
    output?.type !== "model_output" ||
    output.payload.model_id !== "showui-2b" ||
    typeof text !== "string"
  ) {
    throw new Error(`ShowUI inference failed: ${JSON.stringify(output)}`);
  }
  const point = text.match(/\[\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\s*\]/);
  if (!point) throw new Error(`ShowUI did not return normalized coordinates: ${text}`);
  const [x, y] = point.slice(1).map(Number);
  // The synthetic red button occupies x=0.66..0.95 and y=0.58..0.73.
  if (!(x >= 0.66 && x <= 0.95 && y >= 0.58 && y <= 0.73)) {
    throw new Error(`ShowUI point [${x}, ${y}] missed the red button in the reference image.`);
  }
  console.log(`ShowUI visual grounding passed at [${x.toFixed(3)}, ${y.toFixed(3)}].`);
  if (!memoryReport.showui.samples || !memoryReport.showui.peakTreeRssKb) {
    throw new Error("ShowUI memory sampling did not produce a usable process-tree RSS peak");
  }
  if (memoryReport.samplingError) {
    throw new Error(`Process-tree memory sampling failed: ${memoryReport.samplingError}`);
  }
  memoryReport.status = "passed";
  advancePhase("shutdown");
  await stop();
  console.log(`MODEL_MEMORY_METRICS ${JSON.stringify(memoryReport)}`);
  console.log("Sidecar shutdown passed.");
}

main().catch(async (error) => {
  fail(error);
  await stop();
  process.exitCode = 1;
});
