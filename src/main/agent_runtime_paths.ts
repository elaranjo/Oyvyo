import path from 'path';

export function agentRuntimePaths(options: {
  packaged: boolean; platform: NodeJS.Platform; resourcesPath: string; cwd: string;
  environment: Partial<Pick<NodeJS.ProcessEnv, 'OYVYO_AGENT_BIN' | 'OYVYO_LLAMA_SERVER' | 'OYVYO_ONNXRUNTIME'>>;
}): { sidecar: string; llama: string; onnx: string } {
  const { packaged, platform, resourcesPath, cwd, environment } = options;
  const executable = platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent';
  const llama = platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  const onnx = platform === 'win32' ? 'onnxruntime.dll' : platform === 'darwin' ? 'libonnxruntime.1.30.0.dylib' : 'libonnxruntime.so.1';
  // Installed builds use only their resource bundle. Overrides are a checkout
  // development facility and cannot redirect packaged execution to user tools.
  const select = (override: string | undefined, bundled: string): string => path.resolve(!packaged && override ? override : bundled);
  return {
    sidecar: select(environment.OYVYO_AGENT_BIN, packaged ? path.join(resourcesPath, 'bin', executable) : path.join(cwd, 'target', 'release', executable)),
    llama: select(environment.OYVYO_LLAMA_SERVER, packaged ? path.join(resourcesPath, 'bin', 'llama', llama) : path.join(cwd, 'build-resources', 'llama-runtime', llama)),
    onnx: select(environment.OYVYO_ONNXRUNTIME, packaged ? path.join(resourcesPath, 'bin', 'onnxruntime', onnx) : path.join(cwd, 'build-resources', 'onnxruntime', onnx)),
  };
}
