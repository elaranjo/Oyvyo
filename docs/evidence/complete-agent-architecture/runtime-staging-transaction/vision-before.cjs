const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const { assertRuntimeArchitecture } = require("./runtime_binary_preflight.cjs");

const RUNTIME_RELEASE = "b11800";
const RUNTIME_LICENSE_SHA256 = "94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d";
const RUNTIMES = {
  "darwin:arm64": {
    asset: "llama-b11800-bin-macos-arm64.tar.gz",
    size: 16_137_768,
    sha256: "6dd79d687754c2e6dd93fe3b921d26b05cff23e23283b7bcd6cbb79ba52e0d79"
  },
  "win32:x64": {
    asset: "llama-b11800-bin-win-cpu-x64.zip",
    size: 24_062_663,
    sha256: "99154bbdcec5a62b8d45884b016830699e29cf1464536edcc542a69b42349e7d"
  },
  "linux:x64": {
    asset: "llama-b11800-bin-ubuntu-x64.tar.gz",
    size: 22_322_141,
    sha256: "81b133a0cd266851ebbe3eea21edf87e045d381699026a620cf1387f0cf55fe3"
  }
};

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function moveDirectory(source, destination) {
  try {
    fs.renameSync(source, destination);
    return;
  } catch (error) {
    if (error.code !== "EXDEV") throw error;
  }

  try {
    fs.cpSync(source, destination, { recursive: true, errorOnExist: true, dereference: true });
  } catch (error) {
    fs.rmSync(destination, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(source, { recursive: true, force: true });
}

function inventoryRuntimeFiles(directory) {
  const files = {};
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const filePath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        visit(filePath);
      } else if (entry.isFile()) {
        const relativePath = path.relative(directory, filePath).split(path.sep).join("/");
        files[relativePath] = {
          sizeBytes: fs.statSync(filePath).size,
          sha256: sha256File(filePath)
        };
      }
    }
  };
  visit(directory);
  return Object.fromEntries(
    Object.entries(files).sort(([left], [right]) => left.localeCompare(right))
  );
}

function materializeRuntimeSymlinks(runtimeRoot, stagedRuntime) {
  const realRuntimeRoot = fs.realpathSync(runtimeRoot);
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(filePath);
        continue;
      }
      if (!entry.isSymbolicLink()) continue;

      const resolvedTarget = fs.realpathSync(filePath);
      const relativeTarget = path.relative(realRuntimeRoot, resolvedTarget);
      if (relativeTarget.startsWith("..") || path.isAbsolute(relativeTarget)) {
        throw new Error(`Symlink llama.cpp aponta para fora do pacote: ${entry.name}`);
      }
      const stagedTarget = path.join(stagedRuntime, relativeTarget);
      const replacement = `${filePath}.resolved`;
      fs.copyFileSync(stagedTarget, replacement);
      fs.unlinkSync(filePath);
      fs.renameSync(replacement, filePath);
    }
  };
  visit(stagedRuntime);
}

function pruneRuntimeBundle(stagedRuntime, platform, executable) {
  const isRuntimeLibrary = (name) => {
    if (platform === "win32") return /\.dll$/i.test(name);
    if (platform === "linux") return /\.so(?:\.\d+)*$/i.test(name);
    // The official server and its implementation load the ABI-major sonames
    // shown by otool. Keep those plus the server implementation dylib; the
    // release archive also contains every CLI utility and several duplicate
    // dylib aliases which are not loaded by llama-server.
    return name === "libllama-server-impl.dylib" || /\.0\.dylib$/i.test(name);
  };
  const prune = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const filePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        prune(filePath);
        if (fs.readdirSync(filePath).length === 0) fs.rmdirSync(filePath);
        continue;
      }
      const keep =
        entry.name === executable || entry.name === "LICENSE" || isRuntimeLibrary(entry.name);
      if (!keep) fs.rmSync(filePath, { force: true });
    }
  };
  prune(stagedRuntime);
}

const [platform, arch, resourcesParent] = process.argv.slice(2);
const target = `${platform}:${arch}`;
const runtime = RUNTIMES[target];
if (!runtime) {
  console.error("Uso: node stage_vision_runtime.cjs <darwin|win32|linux> <arm64|x64> [resources-parent]");
  process.exit(2);
}

async function main() {
  const root = path.resolve(__dirname, "../..");
  const destinationParent = resourcesParent === undefined ? path.join(root, "build-resources") : path.resolve(resourcesParent);
  const destination = path.join(destinationParent, "llama-runtime");
  const executable = platform === "win32" ? "llama-server.exe" : "llama-server";
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-llama-runtime-"));
  const archivePath = path.join(tempRoot, runtime.asset);
  const extractRoot = path.join(tempRoot, "extracted");
  const stagedRuntime = path.join(destinationParent, `.llama-runtime-stage-${process.pid}`);
  const backupRuntime = path.join(destinationParent, `.llama-runtime-backup-${process.pid}`);

  try {
    const url = `https://github.com/ggml-org/llama.cpp/releases/download/${RUNTIME_RELEASE}/${runtime.asset}`;
    console.log(`Baixando runtime llama.cpp oficial (${RUNTIME_RELEASE}) para ${target}...`);
    const response = await fetch(url, { redirect: "follow" });
    if (!response.ok) throw new Error(`Download do runtime falhou (HTTP ${response.status})`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length !== runtime.size) {
      throw new Error(`Tamanho inesperado do runtime: ${bytes.length}/${runtime.size} bytes`);
    }
    const digest = crypto.createHash("sha256").update(bytes).digest("hex");
    if (digest !== runtime.sha256)
      throw new Error(`SHA-256 inesperado para ${runtime.asset}: ${digest}`);
    fs.writeFileSync(archivePath, bytes, { flag: "wx" });

    fs.mkdirSync(extractRoot, { recursive: true });
    if (platform === "win32") {
      if (process.platform === "win32") {
        // Use the native ZIP extractor on Windows. Windows tar treats drive-letter
        // paths as remote archive hosts and does not handle this release asset.
        execFileSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "Expand-Archive -LiteralPath $env:OYVYO_LLAMA_ARCHIVE -DestinationPath $env:OYVYO_LLAMA_EXTRACT -Force"
          ],
          {
            env: {
              ...process.env,
              OYVYO_LLAMA_ARCHIVE: archivePath,
              OYVYO_LLAMA_EXTRACT: extractRoot
            },
            stdio: "inherit"
          }
        );
      } else {
        // Cross-target staging on macOS/Linux uses their standard ZIP extractor.
        execFileSync("unzip", ["-q", archivePath, "-d", extractRoot], { stdio: "inherit" });
      }
    } else {
      const tarArgs = ["-xzf", archivePath, "-C", extractRoot];
      execFileSync("tar", tarArgs, { stdio: "inherit" });
    }

    const entries = fs.readdirSync(extractRoot);
    // Release archives have not used a consistent top-level layout: the
    // Windows ZIP is flat while the Unix archives wrap files in one directory.
    const wrappedRoot = entries.length === 1 ? path.join(extractRoot, entries[0]) : null;
    const runtimeRoot =
      wrappedRoot && fs.existsSync(path.join(wrappedRoot, executable)) ? wrappedRoot : extractRoot;
    const runtimeExecutable = path.join(runtimeRoot, executable);
    if (!fs.existsSync(runtimeExecutable)) {
      throw new Error(`O pacote verificado não contém ${executable}`);
    }
    const licensePath = path.join(runtimeRoot, "LICENSE");
    if (!fs.existsSync(licensePath)) {
      const licenseResponse = await fetch(
        `https://raw.githubusercontent.com/ggml-org/llama.cpp/${RUNTIME_RELEASE}/LICENSE`,
        { redirect: "follow" }
      );
      if (!licenseResponse.ok)
        throw new Error(`Download da licença falhou (HTTP ${licenseResponse.status})`);
      const license = Buffer.from(await licenseResponse.arrayBuffer());
      const licenseDigest = crypto.createHash("sha256").update(license).digest("hex");
      if (licenseDigest !== RUNTIME_LICENSE_SHA256)
        throw new Error("SHA-256 inesperado para a licença llama.cpp");
      fs.writeFileSync(licensePath, license, { flag: "wx" });
    }
    if (sha256File(licensePath) !== RUNTIME_LICENSE_SHA256) {
      throw new Error("SHA-256 inesperado para a licença llama.cpp no pacote de origem");
    }

    fs.mkdirSync(destinationParent, { recursive: true });
    fs.rmSync(stagedRuntime, { recursive: true, force: true });
    // The upstream macOS archive uses symlinks that point into its extraction
    // directory. Dereference them while staging so packaged libraries remain
    // beside llama-server after the temporary extraction directory is removed.
    fs.cpSync(runtimeRoot, stagedRuntime, {
      recursive: true,
      errorOnExist: true,
      dereference: true
    });
    materializeRuntimeSymlinks(runtimeRoot, stagedRuntime);
    pruneRuntimeBundle(stagedRuntime, platform, executable);
    if (platform !== "win32") fs.chmodSync(path.join(stagedRuntime, executable), 0o755);
    const files = inventoryRuntimeFiles(stagedRuntime);
    for (const relative of Object.keys(files)) {
      if (relative === executable || /\.(?:dll|dylib)$|\.so(?:\.\d+)*$/i.test(relative)) assertRuntimeArchitecture(path.join(stagedRuntime, relative), platform, arch);
    }
    fs.writeFileSync(
      path.join(stagedRuntime, "oyvyo-runtime-manifest.json"),
      JSON.stringify(
        {
          runtime: "llama.cpp",
          release: RUNTIME_RELEASE,
          platform,
          arch,
          archive: runtime.asset,
          archiveUrl: `https://github.com/ggml-org/llama.cpp/releases/download/${RUNTIME_RELEASE}/${runtime.asset}`,
          archiveSizeBytes: runtime.size,
          archiveSha256: runtime.sha256,
          licenseSha256: RUNTIME_LICENSE_SHA256,
          executable,
          files
        },
        null,
        2
      ) + "\n"
    );

    fs.rmSync(backupRuntime, { recursive: true, force: true });
    if (fs.existsSync(destination)) moveDirectory(destination, backupRuntime);
    try {
      moveDirectory(stagedRuntime, destination);
    } catch (error) {
      if (fs.existsSync(backupRuntime) && !fs.existsSync(destination))
        moveDirectory(backupRuntime, destination);
      throw error;
    }
    fs.rmSync(backupRuntime, { recursive: true, force: true });
    console.log(
      `Runtime visual ${target} (${runtime.asset}) verificado e preparado para o instalador.`
    );
  } finally {
    fs.rmSync(stagedRuntime, { recursive: true, force: true });
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`Não foi possível preparar o runtime visual: ${error.message}`);
  process.exitCode = 1;
});
