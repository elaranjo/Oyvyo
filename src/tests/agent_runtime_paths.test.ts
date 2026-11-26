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
    expect(bundled.llama.endsWith(platform === 'win32' ? 'llama-server.exe' : 'llama-server')).toBe(true);
    expect(bundled.onnx.endsWith(platform === 'win32' ? 'onnxruntime.dll' : platform === 'darwin' ? 'libonnxruntime.1.30.0.dylib' : 'libonnxruntime.so.1')).toBe(true);
  });
  it('preserves explicit development paths and resolves them before transport', () => {
    const paths = agentRuntimePaths({ packaged: false, platform: 'darwin', resourcesPath: '/unused', cwd: '/checkout', environment });
    expect(paths).toEqual({ sidecar: path.resolve(environment.OYVYO_AGENT_BIN), llama: path.resolve(environment.OYVYO_LLAMA_SERVER), onnx: path.resolve(environment.OYVYO_ONNXRUNTIME) });
  });
});
