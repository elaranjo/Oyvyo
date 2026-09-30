const [targetPlatform, targetArch] = process.argv.slice(2);
const currentArch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x64' : process.arch;

if (!targetPlatform || !targetArch) {
  console.error('Uso: node assert_release_host.cjs <darwin|win32|linux> <arm64|x64>');
  process.exit(2);
}

if (process.platform !== targetPlatform || currentArch !== targetArch) {
  console.error(
    `Build ${targetPlatform}-${targetArch} exige host nativo compatível; ` +
    `host atual: ${process.platform}-${currentArch}. ` +
    'Isso evita empacotar o sidecar Rust ou addons nativos da arquitetura errada.',
  );
  process.exit(1);
}
