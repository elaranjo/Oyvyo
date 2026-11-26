const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const [platform, arch, outputDirectory] = process.argv.slice(2);
if (!["darwin", "win32", "linux"].includes(platform) || !["arm64", "x64"].includes(arch)) {
  console.error("Usage: node smoke_packaged_llama.cjs <darwin|win32|linux> <arm64|x64> [release-directory]");
  process.exit(2);
}
if (platform !== process.platform || arch !== process.arch) {
  throw new Error(
    `Packaged runtime smoke must execute natively: host=${process.platform}-${process.arch}, target=${platform}-${arch}`
  );
}

const root = path.resolve(__dirname, "../..");
const releaseDir = outputDirectory === undefined ? path.join(root, "release") : path.resolve(outputDirectory);
const resourceDir =
  platform === "darwin"
    ? path.join(releaseDir, `mac-${arch}`, "Oyvyo.app", "Contents", "Resources")
    : path.join(
        releaseDir,
        platform === "win32" ? "win-unpacked" : "linux-unpacked",
        "resources"
      );
const executable = path.join(
  resourceDir,
  "bin",
  "llama",
  platform === "win32" ? "llama-server.exe" : "llama-server"
);
if (!fs.existsSync(executable)) throw new Error(`Packaged llama-server missing: ${executable}`);

const result = spawnSync(executable, ["--version"], {
  cwd: path.dirname(executable),
  encoding: "utf8",
  // Shared macOS CI runners can take over a minute to initialize llama.cpp,
  // even for --version. Real model inference is measured by the model smoke.
  timeout: 180_000,
  maxBuffer: 4 * 1024 * 1024,
  windowsHide: true
});
if (result.error) throw result.error;
if (result.status !== 0 || !`${result.stdout}\n${result.stderr}`.includes("version:")) {
  throw new Error(
    `Packaged llama-server failed to load (exit=${result.status}): ${String(result.stderr).slice(0, 2000)}`
  );
}
console.log(`Packaged llama.cpp worker loaded successfully for ${platform}-${arch}.`);
