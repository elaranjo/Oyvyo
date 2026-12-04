import path from 'path';
import { describe, expect, it } from 'vitest';
import { agentRuntimePaths } from '../main/agent_runtime_paths';

describe('agent runtime resource selection', () => {
  const environment = { OYVYO_AGENT_BIN: '/external/agent', OYVYO_LLAMA_SERVER: '/external/llama', OYVYO_ONNXRUNTIME: '/external/onnx' };
  it.each(['darwin', 'win32', 'linux'] as const)('keeps packaged %s execution inside its resources despite environment overrides', platform => {
    const options = { packaged: true, platform, resourcesPath: path.resolve('/installed/resources'), cwd: '/checkout', environment };
    const bundled = agentRuntimePaths({ ...options, environment: {} });
    expect(agentRuntimePaths(options)).toEqual(bundled);
    for (const value of Object.values(bundled)) expect(path.relative(options.resourcesPath, value).startsWith(`bin${path.sep}`)).toBe(true);
    expect(bundled.sidecar.endsWith(platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent')).toBe(true);
    expect(Object.keys(bundled)).toEqual(['sidecar']);
  });
  it('preserves explicit development paths and resolves them before transport', () => {
    const paths = agentRuntimePaths({ packaged: false, platform: 'darwin', resourcesPath: '/unused', cwd: '/checkout', environment });
    expect(paths).toEqual({ sidecar: path.resolve(environment.OYVYO_AGENT_BIN) });
  });
  it('does not read local inference overrides while resolving the sidecar', () => {
    const environment = { OYVYO_AGENT_BIN: '/external/agent',
      get OYVYO_LLAMA_SERVER(): string { throw new Error('unused llama override was read'); },
      get OYVYO_ONNXRUNTIME(): string { throw new Error('unused ONNX override was read'); } };
    expect(agentRuntimePaths({ packaged: false, platform: 'darwin', resourcesPath: '/unused', cwd: '/checkout', environment }))
      .toEqual({ sidecar: path.resolve('/external/agent') });
  });
  it('does not read the sidecar override in a packaged build', () => {
    const environment = { get OYVYO_AGENT_BIN(): string { throw new Error('packaged override was read'); } };
    expect(agentRuntimePaths({ packaged: true, platform: 'darwin', resourcesPath: '/installed/resources', cwd: '/unused', environment }).sidecar)
      .toBe(path.resolve('/installed/resources/bin/oyvyo-agent'));
  });
});
