import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SettingsPanel, type SettingsState } from '../ui/SettingsPanel';

describe('Laya settings surface contract', () => {
  it('does not start Laya with the browser or show a loader in the agent panel', () => {
    const settingsSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/SettingsPanel.tsx'), 'utf8');
    const chatSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ChatPanel.tsx'), 'utf8');
    const mainSource = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
    expect(mainSource).not.toContain('void layaDecisionClient.prepare()');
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

  it('does not offer downloads or selection for disabled embedded models', () => {
    const settingsSource = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/SettingsPanel.tsx'), 'utf8');
    const ipcSource = fs.readFileSync(path.resolve(process.cwd(), 'src/main/ipc.ts'), 'utf8');
    expect(settingsSource).not.toContain("handleProviderChange('embedded')");
    expect(settingsSource).not.toContain('downloadEmbeddedModel(');
    expect(settingsSource).toContain('Os modelos embarcados estão desativados');
    expect(ipcSource).toContain("error: 'EMBEDDED_MODELS_DISABLED'");
    expect(ipcSource).toContain("error: 'Laya is disabled'");
  });

  it.each(['ollama', 'embedded'] as const)('renders provider choices with legacy %s settings without offering embedded controls', provider => {
    const settings: SettingsState = { provider, ollamaUrl: 'http://127.0.0.1:11434',
      models: { controller: 'fixture', action: 'fixture' },
      simulateHuman: false, aiControlEnabled: false, language: 'pt-BR', useEmbeddedModels: provider === 'embedded' };
    const html = renderToStaticMarkup(React.createElement(SettingsPanel, { settings, settingsReady: true, onSettingsChange: () => {},
      onToggleAiControl: () => {}, onToggleSimulateHuman: () => {} }));
    expect(html.match(/id="agent-model-[^"]+"/g)).toEqual(['id="agent-model-controller"', 'id="agent-model-action"']);
    expect(html).toContain('Ollama'); expect(html).toContain('Anthropic'); expect(html).toContain('Gemini');
    expect(html).not.toContain('Baixar Modelo Visual'); expect(html).not.toContain('Baixar Modelo de Raciocínio');
    expect(html).not.toContain('Embarcado (ONNX)');
    if (provider === 'embedded') expect(html).toContain('modelos embarcados estão desativados');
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
