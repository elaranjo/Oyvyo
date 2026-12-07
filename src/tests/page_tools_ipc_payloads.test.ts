import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerPageToolsIpc } from '../tools/page_tools_ipc';

const { handlers, handleMock, executeCommand, resolveTrustedBrowserCaller } = vi.hoisted(() => {
  const handlers = new Map<string, (...args: any[]) => Promise<any>>();
  const handleMock = vi.fn((channel: string, handler: any) => { handlers.set(channel, handler); });
  const executeCommand = vi.fn(async (...args: unknown[]) => ({ status: 'success', data: { command: String(args[0]) } }));
  const resolveTrustedBrowserCaller = vi.fn((): { sender: any } | null => ({ sender: { id: 1 } }));
  return { handlers, handleMock, executeCommand, resolveTrustedBrowserCaller };
});

vi.mock('electron', () => ({ ipcMain: { handle: handleMock } }));
vi.mock('../tools/page_tools_dispatcher', () => ({ pageToolsDispatcher: { executeCommand } }));
vi.mock('../security/trusted_browser_caller', () => ({ resolveTrustedBrowserCaller }));

describe('page tools IPC payload validation', () => {
  const event = { sender: { id: 1 } } as any;

  beforeEach(() => {
    handlers.clear();
    handleMock.mockClear();
    executeCommand.mockClear();
    resolveTrustedBrowserCaller.mockReset().mockReturnValue({ sender: event.sender });
    registerPageToolsIpc();
  });

  it('rejects malformed search, zoom, print, and save payloads before dispatch', async () => {
    expect(await handlers.get('page-tools:find-in-page')!(event, { text: 'needle', profileId: 'other' }))
      .toEqual({ status: 'error', error: 'INVALID_ARGUMENT' });
    expect(await handlers.get('page-tools:set-zoom')!(event, { zoomLevel: 100 }))
      .toEqual({ status: 'error', error: 'INVALID_ARGUMENT' });
    expect(await handlers.get('page-tools:print')!(event, { silent: true, executablePath: '/tmp/other' }))
      .toEqual({ status: 'error', error: 'INVALID_ARGUMENT' });
    expect(await handlers.get('page-tools:save-page')!(event, { format: 'HTMLOnly', path: '/tmp/untrusted' }))
      .toEqual({ status: 'error', error: 'INVALID_ARGUMENT' });
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it('preserves valid page tool option semantics while dispatching only bounded data', async () => {
    const result = await handlers.get('page-tools:print-to-pdf')!(event, { landscape: true, printBackground: false });
    expect(result).toEqual({ status: 'success', data: { command: 'print-to-pdf' } });
    expect(executeCommand).toHaveBeenCalledWith('print-to-pdf', expect.objectContaining({ id: 1 }), { landscape: true, printBackground: false });
  });

  it('rejects subframe or destroyed callers before dispatch', async () => {
    resolveTrustedBrowserCaller.mockReturnValueOnce(null).mockReturnValueOnce(null);

    await expect(handlers.get('page-tools:zoom-in')!(event))
      .resolves.toEqual({ status: 'error', error: 'UNAUTHORIZED_CONTEXT' });
    await expect(handlers.get('page-tools:zoom-in')!(event))
      .resolves.toEqual({ status: 'error', error: 'UNAUTHORIZED_CONTEXT' });
    expect(executeCommand).not.toHaveBeenCalled();
  });
});
