import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';

const { mockDialog } = vi.hoisted(() => ({
  mockDialog: {
    showSaveDialog: vi.fn(),
  },
}));

vi.mock('electron', () => ({
  dialog: mockDialog,
  app: {
    getPath: vi.fn(() => '/tmp/fake-user-data'),
    isReady: vi.fn(() => true),
  },
  safeStorage: {
    isAsyncEncryptionAvailable: vi.fn(async () => false),
    encryptStringAsync: vi.fn(async () => Buffer.from('cipher')),
    decryptStringAsync: vi.fn(async () => ({ result: 'cipher', shouldReEncrypt: false })),
  },
}));

import { pageToolsDispatcher } from '../tools/page_tools_dispatcher';
import * as tabsModule from '../main/tabs';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { dialog } from 'electron';

describe('Print and PDF Page Tools (Task 5)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    pageToolsDispatcher.setAgentStatus(false, 'USER');
  });

  it('5.1: triggers silent/standard print via active tab webContents', async () => {
    const mockPrint = vi.fn((_options: any, callback: (success: boolean, reason?: string) => void) => {
      callback(true);
    });

    const mockTab: any = {
      id: 'tab-p1',
      profileId: 'default',
      windowId: 'window-101',
      url: 'https://example.com/invoice',
      view: {
        webContents: {
          isDestroyed: () => false,
          print: mockPrint,
        },
      },
    };

    const mockWindow: any = { id: 101, isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-101');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);

    const result = await pageToolsDispatcher.executeCommand('print', mockTab.view.webContents as any, { silent: true });
    expect(result.status).toBe('success');
    expect(mockPrint).toHaveBeenCalledWith(
      expect.objectContaining({ silent: true, printBackground: true }),
      expect.any(Function)
    );
  });

  it('5.2: saves as PDF to native picker path with atomic file creation', async () => {
    const fakeBuffer = Buffer.from('%PDF-1.4 test data');
    const mockPrintToPDF = vi.fn().mockResolvedValue(fakeBuffer);
    const writeFile = vi.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined as any);
    const rename = vi.spyOn(fs.promises, 'rename').mockResolvedValue(undefined);

    const mockTab: any = {
      id: 'tab-p2',
      profileId: 'default',
      windowId: 'window-102',
      title: 'Invoice 123',
      url: 'https://example.com/invoice',
      view: {
        webContents: {
          isDestroyed: () => false,
          printToPDF: mockPrintToPDF,
        },
      },
    };

    const mockWindow: any = { isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-102');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: false, filePath: '/tmp/test-invoice.pdf' });

    const result = await pageToolsDispatcher.executeCommand('print-to-pdf', mockTab.view.webContents as any, { landscape: true });
    expect(result.status).toBe('success');
    expect(result.data?.filePath).toBe('/tmp/test-invoice.pdf');
    expect(writeFile).toHaveBeenCalledOnce();
    expect(rename).toHaveBeenCalledOnce();
    expect(mockPrintToPDF).toHaveBeenCalledWith(
      expect.objectContaining({ landscape: true, printBackground: true })
    );
  });

  it('5.3: handles cancellation in save as PDF without error', async () => {
    const mockTab: any = {
      id: 'tab-p3',
      profileId: 'default',
      windowId: 'window-103',
      url: 'https://example.com/cancel',
      view: {
        webContents: {
          isDestroyed: () => false,
          printToPDF: vi.fn(),
        },
      },
    };

    const mockWindow: any = { isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-103');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(new Map([[mockTab.id, mockTab]]) as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: true, filePath: '' });

    const result = await pageToolsDispatcher.executeCommand('print-to-pdf', mockTab.view.webContents as any);
    expect(result.status).toBe('cancelled');
  });

  it('does not start PDF capture when the owner tab closes while the save dialog is open', async () => {
    let finishDialog!: (result: { canceled: boolean; filePath: string }) => void;
    const showSaveDialog = new Promise<{ canceled: boolean; filePath: string }>((resolve) => { finishDialog = resolve; });
    (dialog.showSaveDialog as any).mockReturnValue(showSaveDialog);
    const tabMap = new Map<string, any>();
    const mockPrintToPDF = vi.fn().mockResolvedValue(Buffer.from('%PDF-1.4'));
    const mockTab: any = {
      id: 'tab-p4', profileId: 'default', partition: 'persist:default', windowId: 'window-104',
      title: 'Invoice', url: 'https://example.com/invoice',
      view: { webContents: { isDestroyed: () => false, printToPDF: mockPrintToPDF } },
    };
    tabMap.set(mockTab.id, mockTab);
    const mockWindow: any = { id: 104, isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-104');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(tabMap as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default', partition: 'persist:default' } as any);

    const pending = pageToolsDispatcher.executeCommand('print-to-pdf', mockTab.view.webContents as any);
    await Promise.resolve();
    tabMap.delete(mockTab.id);
    finishDialog({ canceled: false, filePath: '/tmp/should-not-create.pdf' });

    const result = await pending;
    expect(result.status).toBe('error');
    expect(mockPrintToPDF).not.toHaveBeenCalled();
  });

  it('does not write a PDF if its owner tab closes during capture', async () => {
    let finishCapture!: (value: Buffer) => void;
    const capture = new Promise<Buffer>((resolve) => { finishCapture = resolve; });
    const mockPrintToPDF = vi.fn(() => capture);
    const writeFile = vi.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined as any);
    const tabMap = new Map<string, any>();
    const mockTab: any = {
      id: 'tab-p5', profileId: 'default', partition: 'persist:default', windowId: 'window-105',
      title: 'Invoice', url: 'https://example.com/invoice',
      view: { webContents: { isDestroyed: () => false, printToPDF: mockPrintToPDF } },
    };
    tabMap.set(mockTab.id, mockTab);
    const mockWindow: any = { id: 105, isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getWindowRefForTab').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getTabWindowIdForWebContents').mockReturnValue('window-105');
    vi.spyOn(tabsModule, 'getBrowserTabs').mockReturnValue(tabMap as any);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default', partition: 'persist:default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: false, filePath: '/tmp/closed-owner.pdf' });

    const pending = pageToolsDispatcher.executeCommand('print-to-pdf', mockTab.view.webContents as any);
    await Promise.resolve();
    await Promise.resolve();
    expect(mockPrintToPDF).toHaveBeenCalledOnce();
    tabMap.delete(mockTab.id);
    finishCapture(Buffer.from('%PDF-1.4'));

    const result = await pending;
    expect(result.status).toBe('error');
    expect(writeFile).not.toHaveBeenCalled();
  });
});
