import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Rust sidecar startup contract', () => {
  it('selects development or packaged binary, reports readiness, and never awaits it during browser startup', () => {
    const source = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
    expect(source).toContain('const storedApiKeysLoaded = loadApiKeys();');
    expect(source).not.toContain('await loadApiKeys()');
    expect(source).toContain('storedApiKeysLoaded.then(onProviderCredentialsChanged)');
    expect(source).toContain("app.isPackaged");
    expect(source).toContain("path.join(process.resourcesPath, 'bin'");
    expect(source).toContain("path.join(process.resourcesPath, 'bin', 'llama'");
    expect(source).toContain("path.join(process.resourcesPath, 'bin', 'onnxruntime'");
    expect(source).toContain("'libonnxruntime.1.30.0.dylib'");
    const onnxStaging = fs.readFileSync(path.resolve(process.cwd(), 'src/scripts/stage_onnx_runtime.cjs'), 'utf8');
    expect(onnxStaging).toContain("output: 'libonnxruntime.1.30.0.dylib'");
    expect(onnxStaging).toContain("output: 'libonnxruntime.so.1'");
    expect(source).toContain("path.resolve(process.cwd(), 'target/release'");
    const devBackend = fs.readFileSync(path.resolve(process.cwd(), 'src/scripts/dev_backend.cjs'), 'utf8');
    expect(devBackend).toContain("'target/debug'");
    expect(devBackend).toContain('OYVYO_AGENT_BIN: sidecarPath');
    expect(devBackend).toContain('OYVYO_AGENT_BIN overrides the freshly built sidecar');
    expect(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')).toContain('"predev": "npm run build:sidecar');
    const tabs = fs.readFileSync(path.resolve(process.cwd(), 'src/main/tabs.ts'), 'utf8');
    expect(tabs).toMatch(/import \{ [^}]*\bWebContentsView\b[^}]*\bsession\b[^}]*type Session \} from 'electron'/);
    expect(tabs).toContain('internalPageRegistry.initializeProtocolHandler(browserSession)');
    expect(tabs.indexOf('internalPageRegistry.initializeProtocolHandler(browserSession)')).toBeLessThan(tabs.indexOf('new WebContentsView('));
    expect(source).toContain('void rustSidecar.start()');
    expect(source).not.toContain('await rustSidecar.start()');
    const ipc = fs.readFileSync(path.resolve(process.cwd(), 'src/main/ipc.ts'), 'utf8');
    const sidecarStatusHandler = ipc.slice(ipc.indexOf("ipcMain.handle('rust-sidecar-status'"), ipc.indexOf("ipcMain.handle('tab-create'"));
    expect(sidecarStatusHandler).toContain('resolveTrustedBrowserCaller(event)');
    expect(sidecarStatusHandler).toContain("deps.getSidecar?.()?.status");
    expect(ipc).toContain("const caller = resolveTrustedBrowserCaller(_event);");
    expect(ipc).toContain("if (activeEmbeddedModelDownloadOwner) return { success: false, error: 'DOWNLOAD_IN_PROGRESS' }");
    expect(ipc).toContain("error: 'DOWNLOAD_OWNED_BY_ANOTHER_WINDOW'");
    expect(ipc).toContain('activeEmbeddedModelDownloadOwner = { modelId: config.id, window: caller.window }');
    expect(ipc).toContain("if (!resolveTrustedBrowserCaller(event)) return { success: false, error: 'UNAUTHORIZED_SENDER' };");
    const authorizedWindowResolver = ipc.slice(ipc.indexOf('const getAuthorizedTabContext'), ipc.indexOf('const getActiveTabForRequest'));
    expect(authorizedWindowResolver).toContain('senderWindowId !== `window-${ownerWindow.id}`');
    expect(authorizedWindowResolver).toContain('return senderWindowId ? { context, windowId: senderWindowId } : null');
    expect(authorizedWindowResolver).not.toContain('getTabDomainWindowId()');
    expect(source.indexOf('migrateLegacyUserData(app.getPath(\'userData\'))')).toBeLessThan(source.indexOf('loadMainSettings()'));
    expect(source.indexOf('migrateLegacyUserData(app.getPath(\'userData\'))')).toBeLessThan(source.indexOf('void rustSidecar.start()'));
  });

  it('keeps packaged model smoke clients on the same protocol version as Electron', () => {
    const client = fs.readFileSync(path.resolve(process.cwd(), 'src/core/rust_sidecar_client.ts'), 'utf8');
    const match = client.match(/AGENT_PROTOCOL_VERSION\s*=\s*(\d+)/);
    expect(match).not.toBeNull();
    const version = Number(match?.[1]);
    for (const script of ['smoke_laya_sidecar.cjs', 'smoke_showui_sidecar.cjs']) {
      const source = fs.readFileSync(path.resolve(process.cwd(), 'src/scripts', script), 'utf8');
      expect(source).toContain(`protocol_version: ${version}`);
      expect(source).toContain(`supported_versions: [${version}]`);
    }
  });
});
