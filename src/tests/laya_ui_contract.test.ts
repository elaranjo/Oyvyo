import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Laya settings surface contract', () => {
  it('keeps Laya preparation in the agent panel and exposes no user unload/cancel controls', () => {
    const settingsSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/SettingsPanel.tsx'), 'utf8');
    const chatSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ChatPanel.tsx'), 'utf8');
    expect(chatSource).toContain('getLayaStatus');
    expect(chatSource).toContain('onLayaProgress');
    expect(chatSource).toContain('onRustSidecarStatus');
    expect(chatSource).toContain("status?.state === 'error'");
    expect(chatSource).toContain('unsubscribeSidecar?.()');
    expect(chatSource).toContain('prepareLaya');
    expect(chatSource).toContain('isLayaReady');
    expect(chatSource).toContain("layaState === 'ready'");
    expect(chatSource).toContain("useState<string>('unavailable')");
    expect(chatSource).toContain("setLayaState('error')");
    expect(chatSource).toContain("layaState === 'warming'");
    expect(chatSource).toContain('O navegador continua disponível enquanto o serviço Rust inicia.');
    expect(chatSource).toContain("layaState === 'unavailable'");
    expect(chatSource).toContain("layaState === 'error' || layaState === 'unavailable'");
    expect(chatSource).not.toContain("if (active) setLayaState('ready')");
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
    expect(settingsSource).toContain('getRustSidecarStatus');
    expect(settingsSource).toContain('onRustSidecarStatus');
    expect(settingsSource).toContain('Runtime indisponível');
    expect(settingsSource).toContain('disabled={isDownloadingVisual || sidecarUnavailable}');
    expect(settingsSource).toContain('disabled={isDownloadingReasoning || sidecarUnavailable}');
  });

  it('keeps the consent prompt an accessible, explicit user decision', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/App.tsx'), 'utf8');
    expect(appSource).toContain('role="alertdialog"');
    expect(appSource).toContain('resolveAgentPermission(true)');
    expect(appSource).toContain('resolveAgentPermission(false');
    expect(appSource).toContain('permissionPrompt.expiresAt');
  });
});
