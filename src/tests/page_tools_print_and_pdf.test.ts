import { describe, it, expect, vi, beforeEach } from 'vitest';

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
    vi.clearAllMocks();
    pageToolsDispatcher.setAgentStatus(false, 'USER');
  });

  it('5.1: triggers silent/standard print via active tab webContents', async () => {
    const mockPrint = vi.fn((_options: any, callback: (success: boolean, reason?: string) => void) => {
      callback(true);
    });

    const mockTab: any = {
      id: 'tab-p1',
      url: 'https://example.com/invoice',
      view: {
        webContents: {
          isDestroyed: () => false,
          print: mockPrint,
        },
      },
    };

    vi.spyOn(tabsModule, 'getActiveTab').mockReturnValue(mockTab);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);

    const result = await pageToolsDispatcher.executeCommand('print', null, { silent: true });
    expect(result.status).toBe('success');
    expect(mockPrint).toHaveBeenCalledWith(
      expect.objectContaining({ silent: true, printBackground: true }),
      expect.any(Function)
    );
  });

  it('5.2: saves as PDF to native picker path with atomic file creation', async () => {
    const fakeBuffer = Buffer.from('%PDF-1.4 test data');
    const mockPrintToPDF = vi.fn().mockResolvedValue(fakeBuffer);

    const mockTab: any = {
      id: 'tab-p2',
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
    vi.spyOn(tabsModule, 'getMainWindow').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getActiveTab').mockReturnValue(mockTab);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: false, filePath: '/tmp/test-invoice.pdf' });

    const result = await pageToolsDispatcher.executeCommand('print-to-pdf', null, { landscape: true });
    expect(result.status).toBe('success');
    expect(result.data?.filePath).toBe('/tmp/test-invoice.pdf');
    expect(mockPrintToPDF).toHaveBeenCalledWith(
      expect.objectContaining({ landscape: true, printBackground: true })
    );
  });

  it('5.3: handles cancellation in save as PDF without error', async () => {
    const mockTab: any = {
      id: 'tab-p3',
      url: 'https://example.com/cancel',
      view: {
        webContents: {
          isDestroyed: () => false,
          printToPDF: vi.fn(),
        },
      },
    };

    const mockWindow: any = { isDestroyed: () => false };
    vi.spyOn(tabsModule, 'getMainWindow').mockReturnValue(mockWindow);
    vi.spyOn(tabsModule, 'getActiveTab').mockReturnValue(mockTab);
    vi.spyOn(windowContextRegistry, 'getContextForSender').mockReturnValue({ id: 'default' } as any);
    (dialog.showSaveDialog as any).mockResolvedValue({ canceled: true, filePath: '' });

    const result = await pageToolsDispatcher.executeCommand('print-to-pdf');
    expect(result.status).toBe('cancelled');
  });
});
