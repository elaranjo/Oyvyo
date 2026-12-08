import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (...args: any[]) => any>();
  const sender = { id: 7 };
  const frame = { id: 8 };
  const window = { id: 1, webContents: sender };
  const context = { id: 'profile-test', partition: 'persist:profile-test' };
  const tab = { messages: [], id: 'tab-test', windowId: 'window-1', view: { webContents: { isDestroyed: () => false } } };
  const showOpenDialog = vi.fn();
  const showMessageBox = vi.fn();
  const taskCurrent = vi.fn(() => true);
  const handleChatInput = vi.fn();
  const navigateTab = vi.fn();
  const getSidecar = vi.fn();
  const detectBrowsers = vi.fn();
  const importAndPersistBrowserData = vi.fn();
  return { taskCurrent, showMessageBox, showOpenDialog, handlers, sender, frame, window, context, tab, handleChatInput, navigateTab, getSidecar, detectBrowsers, importAndPersistBrowserData };
});

vi.mock('electron', () => ({ dialog: { showOpenDialog: mocks.showOpenDialog, showMessageBox: mocks.showMessageBox }, ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => mocks.handlers.set(channel, handler) } }));
vi.mock('../security/trusted_browser_caller', () => ({
  resolveTrustedBrowserCaller: () => ({ sender: mocks.sender, frame: mocks.frame, window: mocks.window, context: mocks.context }),
  isTrustedBrowserCallerCurrent: () => true,
}));
vi.mock('../profiles/window_context_registry', () => ({
  windowContextRegistry: { getContextForSender: () => mocks.context },
}));
vi.mock('../main/chat', () => ({
  suspendedSourceIds: () => [],
  captureAttachmentTask: () => ({ current: mocks.taskCurrent }),
  handleChatInput: mocks.handleChatInput,
  abortCurrentChat: () => false,
  getChatStatusProgress: () => undefined,
}));
vi.mock('../browserImporter', () => ({ detectBrowsers: mocks.detectBrowsers, importAndPersistBrowserData: mocks.importAndPersistBrowserData }));
vi.mock('../main/tabs', () => ({
  getActiveTabIdForWindow: () => 'tab-test',
  getTabWindowIdForWebContents: () => 'window-1',
  getBrowserTab: (id: string) => id === 'tab-test' ? mocks.tab : undefined,
  getBrowserTabs: () => new Map([['tab-test', mocks.tab]]),
  navigateTab: mocks.navigateTab,
  getWindowRefForTab: () => null,
}));
vi.mock('./window_ipc', () => ({ registerWindowIpcHandlers: vi.fn() }));

import { registerIpcHandlers } from '../main/ipc';

describe('chat IPC failure boundary', () => {
  beforeEach(() => {
    mocks.taskCurrent.mockReturnValue(true);
    mocks.handlers.clear();
    mocks.handleChatInput.mockReset();
    mocks.navigateTab.mockReset();
    mocks.getSidecar.mockReset();
    mocks.detectBrowsers.mockReset();
    mocks.importAndPersistBrowserData.mockReset();
    registerIpcHandlers({ getMainWindow: () => null, getExtensions: () => null, getSidecar: mocks.getSidecar as any });
  });

  it('opens a multi-file picker on the trusted owner and discards canceled selections', async () => {
    mocks.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: ['/ignored/path'] });
    const result = await mocks.handlers.get('agent-select-attachments')!({ sender: mocks.sender, senderFrame: mocks.frame });
    expect(result).toEqual({ success: true, files: [], errors: [] });
    expect(mocks.showOpenDialog).toHaveBeenCalledWith(mocks.window, expect.objectContaining({
      properties: ['openFile', 'multiSelections'],
    }));
  });

  it('forwards plain chat and validated attachment references through the registered handler', async () => {
    const handler = mocks.handlers.get('agent-send-chat')!;
    const event = { sender: mocks.sender, senderFrame: mocks.frame };
    const root = await mkdtemp(join(tmpdir(), 'oyvyo-chat-ipc-'));
    try {
      const path = join(root, 'ficha.txt');
      await writeFile(path, 'inscrição A19');
      mocks.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] });
      const { files } = await mocks.handlers.get('agent-select-attachments')!(event);
      const input = { text: 'Leia a ficha', attachmentIds: [files[0].id] };
      mocks.handleChatInput.mockResolvedValue({ success: true });
      await expect(handler(event, 'Olá')).resolves.toMatchObject({ success: true });
      mocks.showMessageBox.mockResolvedValueOnce({ response: 1 });
      await expect(handler(event, input)).resolves.toMatchObject({ success: false, error: 'ATTACHMENT_ACCESS_DECLINED' });
      expect(mocks.handleChatInput).toHaveBeenCalledTimes(1);
      mocks.showMessageBox.mockResolvedValueOnce({ response: 0 });
      await expect(handler(event, input)).resolves.toMatchObject({ success: true });
      expect(mocks.handleChatInput.mock.calls[0]).toEqual(['Olá', mocks.tab.id]);
      expect(mocks.handleChatInput.mock.calls[1]).toMatchObject([input, mocks.tab.id, undefined, undefined, {question: input.text}]);
      await expect(handler(event, { ...input, attachmentIds: ['/tmp/ficha.pdf'] })).resolves.toMatchObject({
        success: false, error: 'INVALID_ATTACHMENT_REFERENCES',
      });
      expect(mocks.handleChatInput).toHaveBeenCalledTimes(2);
    } finally { await rm(root, {recursive: true, force: true}); }
  });

  it.each([true, false])('deduplicates a delivery and checks the original task after consent (%s)', async survives => {
    const event = { sender: mocks.sender, senderFrame: mocks.frame };
    const root = await mkdtemp(join(tmpdir(), 'oyvyo-update-ipc-'));
    try {
      const path = join(root, 'update.txt');
      await writeFile(path, 'fixture');
      mocks.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] });
      const { files } = await mocks.handlers.get('agent-select-attachments')!(event);
      const input = { text: 'Use o anexo nesta tarefa', attachmentIds: [files[0].id], requestId: 'update-' + survives };
      mocks.showMessageBox.mockClear().mockImplementationOnce(async () => {
        mocks.taskCurrent.mockReturnValue(survives);
        return { response: 0 };
      });
      mocks.handleChatInput.mockResolvedValue({ success: true });
      const send = mocks.handlers.get('agent-send-chat')!;
      const [first, retry] = await Promise.all([send(event, input), send(event, input)]);
      expect(first).toEqual(retry);
      expect(first.success).toBe(survives);
      if (!survives) expect(first.error).toContain('terminou ou foi cancelada');
      expect(mocks.showMessageBox).toHaveBeenCalledTimes(1);
      expect(mocks.handleChatInput).toHaveBeenCalledTimes(survives ? 1 : 0);
      expect((await send(event, { ...input, text: 'different' })).success).toBe(false);
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it('reports failed capability verification per file without sending attachment bytes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oyvyo-chat-review-'));
    const event = { sender: mocks.sender, senderFrame: mocks.frame };
    try {
      const filename = join(root, 'test.txt');
      await writeFile(filename, 'FIXTURE_PRIVATE_VALUE');
      mocks.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [filename] });
      const { files } = await mocks.handlers.get('agent-select-attachments')!(event);
      const probe = vi.fn(async () => { throw new Error('provider returned HTTP 401'); });
      mocks.getSidecar.mockReturnValue({getAttachmentCapability: () => undefined, probeAttachmentCapability: probe});
      const result = await mocks.handlers.get('agent-review-attachments')!(event, true);
      expect(result.files).toContainEqual(expect.objectContaining({ id: files[0].id, state: 'unknown', reason: 'PROVIDER_AUTHENTICATION' }));
      expect(JSON.stringify(probe.mock.calls)).not.toContain('FIXTURE_PRIVATE_VALUE');
      expect(mocks.handleChatInput).not.toHaveBeenCalled();
    } finally { await rm(root, {recursive: true, force: true}); }
  });

  it('does not return an unexpected private exception to the renderer', async () => {
    const secret = 'PRIVATE_PROVIDER_BODY_5928';
    mocks.handleChatInput.mockRejectedValueOnce(new Error(`provider failed: ${secret}`));
    const handler = mocks.handlers.get('agent-send-chat')!;

    const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame }, { text: 'Inspect this page', requestId: 'request-test' });

    expect(result).toEqual({ success: false, error: '[operation_failed] A operação falhou. Observe e reconcilie o estado atual antes de continuar.', requestId: 'request-test' });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(mocks.handleChatInput).toHaveBeenCalledWith('Inspect this page', 'tab-test');
  });

  it('does not return a raw failed-navigation URL to the renderer', async () => {
    const secret = 'PRIVATE_NAVIGATION_TOKEN_7168';
    mocks.navigateTab.mockRejectedValueOnce(new Error(`navigation failed for https://example.test/?token=${secret}`));
    const handler = mocks.handlers.get('browser-navigate')!;

    const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame }, `https://example.test/?token=${secret}`);

    expect(result).toEqual({ success: false, error: 'Navigation failed (Error).' });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('does not return provider response details to the renderer', async () => {
    const secret = 'PRIVATE_PROVIDER_ERROR_7169';
    mocks.getSidecar.mockReturnValue({ listProviderModels: vi.fn(async () => { throw new Error(secret); }) });
    const handler = mocks.handlers.get('ollama-list-models')!;

    const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame });

    expect(result).toEqual({ success: false, error: 'Provider model listing failed (Error).' });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('does not return provider response details from the active provider catalog', async () => {
    const secret = 'PRIVATE_ACTIVE_PROVIDER_ERROR_7171';
    mocks.getSidecar.mockReturnValue({ listProviderModels: vi.fn(async () => { throw new Error(secret); }) });
    const handler = mocks.handlers.get('provider-list-models')!;

    const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame }, 'openai');

    expect(result).toEqual({ success: false, provider: 'openai', error: 'Provider model listing failed (Error).' });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('does not return browser import paths or details to renderer or console', async () => {
    const secret = 'PRIVATE_IMPORT_PATH_7170';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.detectBrowsers.mockImplementationOnce(() => { throw new Error(secret); });
    try {
      const handler = mocks.handlers.get('browser-import-detect')!;
      const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame });
      expect(result).toEqual({ success: false, error: 'Browser detection failed (Error).' });
      expect(JSON.stringify([result, log.mock.calls])).not.toContain(secret);
    } finally { log.mockRestore(); }
  });

  it('does not return browser import persistence details to renderer or console', async () => {
    const secret = 'PRIVATE_IMPORT_DATA_PATH_7172';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const profile = { browser: 'Chrome', profileName: 'Default', profilePath: `/Users/private/${secret}` };
    mocks.detectBrowsers.mockReturnValueOnce([profile]);
    mocks.importAndPersistBrowserData.mockRejectedValueOnce(new Error(secret));
    try {
      const handler = mocks.handlers.get('browser-import-data')!;
      const result = await handler({ sender: mocks.sender, senderFrame: mocks.frame }, profile);
      expect(result).toEqual({ success: false, error: 'Browser data import failed (Error).' });
      expect(JSON.stringify([result, log.mock.calls])).not.toContain(secret);
    } finally { log.mockRestore(); }
  });
});
