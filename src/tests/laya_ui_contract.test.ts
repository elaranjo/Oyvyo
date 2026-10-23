import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Laya settings surface contract', () => {
  it('starts Laya with the browser without showing its loader in the agent panel', () => {
    const settingsSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/SettingsPanel.tsx'), 'utf8');
    const chatSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ChatPanel.tsx'), 'utf8');
    const mainSource = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
    expect(mainSource).toContain('void layaDecisionClient.prepare()');
    expect(chatSource).not.toContain('laya-loading-card');
    expect(chatSource).not.toContain('laya-spinner');
    expect(chatSource).not.toContain('getLayaStatus');
    expect(chatSource).not.toContain('onLayaProgress');
    expect(chatSource).not.toContain('prepareLaya');
    expect(chatSource).not.toContain('disabled={agentBusy}');
    expect(chatSource).toContain("t('chat.guide.placeholder')");
    expect(chatSource).toContain("t('chat.guide.send')");
    expect(chatSource).toContain('disabled={!message.trim()}');
    expect(settingsSource).not.toContain('handleLayaModeChange');
    expect(settingsSource).not.toContain('cancelLayaPreparation');
    expect(settingsSource).not.toContain('unloadLaya');
  });

  it('exposes complete download, resume, reinstall, verify and cancel controls for the fixed local models', () => {
    const settingsSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/SettingsPanel.tsx'), 'utf8');
    const catalogSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ai/embedded_models.ts'), 'utf8');
    for (const modelId of ['showui-2b', 'qwen2.5-0.5b']) {
      expect(settingsSource).toContain(`downloadEmbeddedModel('${modelId}')`);
      expect(settingsSource).toContain(`handleCancelModelDownload('${modelId}')`);
      expect(settingsSource).toContain(`getEmbeddedModelStatus('${modelId}')`);
      expect(settingsSource).toContain(`Reinstalar Modelo`);
      expect(settingsSource).toContain(`Completar Download`);
      expect(catalogSource).toContain(`'${modelId}'`);
    }
    expect(settingsSource).toContain('onEmbeddedModelProgress');
    expect(settingsSource).toContain('Validando integridade...');
    expect(settingsSource).toContain('Verificar arquivos no disco');
  });

  it('shows an unavailable sidecar in model status and disables downloads until recovery', () => {
    const settingsSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/SettingsPanel.tsx'), 'utf8');
    const statusSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/embedded_model_status.ts'), 'utf8');
    expect(settingsSource).toContain('getRustSidecarStatus');
    expect(settingsSource).toContain('onRustSidecarStatus');
    expect(settingsSource).toContain('loadEmbeddedModelStatus');
    expect(settingsSource).toContain("visualModelStatus === 'verifying'");
    expect(settingsSource).toContain("reasoningModelStatus === 'verifying'");
    expect(statusSource).toContain("sidecar.state === 'ready'");
    expect(settingsSource).toContain('Runtime indisponível');
    expect(settingsSource).toContain('disabled={isDownloadingVisual || sidecarUnavailable || visualModelStatus');
    expect(settingsSource).toContain('disabled={isDownloadingReasoning || sidecarUnavailable || reasoningModelStatus');
  });

  it('keeps the consent prompt an accessible, explicit user decision', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/App.tsx'), 'utf8');
    const chatPanelSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ChatPanel.tsx'), 'utf8');
    expect(appSource).toContain('permissionRequest={permissionPrompt}');
    expect(appSource).toContain('async (requestId: string, approved: boolean');
    expect(appSource).toContain('requestId,\n                approved,');
    expect(appSource).not.toContain('agent-permission-overlay');
    expect(chatPanelSource).toContain('role="alertdialog"');
    expect(chatPanelSource).toContain('onPermissionDecision?.(permissionRequest.id, true)');
    expect(chatPanelSource).toContain('onPermissionDecision?.(permissionRequest.id, false)');
    expect(chatPanelSource).toContain('permissionRequest.expiresAt');
  });
});
