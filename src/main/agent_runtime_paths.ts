import path from 'path';

export function agentRuntimePaths(options: {
  packaged: boolean; platform: NodeJS.Platform; resourcesPath: string; cwd: string;
  environment: Partial<Pick<NodeJS.ProcessEnv, 'OYVYO_AGENT_BIN'>>;
}): { sidecar: string } {
  const { packaged, platform, resourcesPath, cwd, environment } = options;
  const executable = platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent';
  // Installed builds use only their resource bundle. Overrides are a checkout
  // development facility and cannot redirect packaged execution to user tools.
  return {
    sidecar: path.resolve(packaged ? path.join(resourcesPath, 'bin', executable)
      : environment.OYVYO_AGENT_BIN || path.join(cwd, 'target', 'release', executable)),
  };
}
