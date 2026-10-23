import { describe, it, expect, vi } from 'vitest';

const { MockMenuItem, MockMenu } = vi.hoisted(() => {
  class MockMenuItem {
    id?: string;
    label?: string;
    type?: string;
    role?: string;
    enabled?: boolean;
    click?: () => void;
    submenu?: MockMenu;
    constructor(options: any) {
      Object.assign(this, { enabled: true, ...options });
    }
  }

  class MockMenu {
    items: MockMenuItem[] = [];
    append(item: MockMenuItem) {
      this.items.push(item);
    }
    popup() {}
  }

  return { MockMenuItem, MockMenu };
});

vi.mock('electron', () => ({
  Menu: MockMenu,
  MenuItem: MockMenuItem,
  clipboard: {
    writeText: vi.fn(),
    readText: vi.fn(() => ''),
  },
  dialog: {
    showSaveDialog: vi.fn(),
  },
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

import { buildNativeContextMenu, isSafeWebUrl } from '../tools/context_menu';

describe('Native Context Menu (Task 4)', () => {
  it('4.1 & 4.2: validates web URLs and rejects unsafe schemes in context actions', () => {
    expect(isSafeWebUrl('https://example.com')).toBe(true);
    expect(isSafeWebUrl('http://insecure.site/page')).toBe(true);
    expect(isSafeWebUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeWebUrl('data:text/html,<h1>hi</h1>')).toBe(false);
    expect(isSafeWebUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeWebUrl('')).toBe(false);
    expect(isSafeWebUrl(null)).toBe(false);
  });

  it('4.3: builds link context menu with open, new-tab, background-tab and copy actions', () => {
    const mockWindow: any = { isDestroyed: () => false };
    const mockWebContents: any = {
      isDestroyed: () => false,
      loadURL: vi.fn(),
      canGoBack: () => false,
      canGoForward: () => false,
    };

    const menu = buildNativeContextMenu(mockWindow, mockWebContents, {
      x: 100,
      y: 200,
      linkURL: 'https://example.com/link',
    } as any);

    const labels = (menu as any).items.map((i: any) => i.label);
    expect(labels).toContain('Abrir link');
    expect(labels).toContain('Abrir link em nova aba');
    expect(labels).toContain('Abrir link em aba de fundo');
    expect(labels).toContain('Copiar endereço do link');

    const selectionMenu = buildNativeContextMenu(mockWindow, mockWebContents, {
      x: 1,
      y: 1,
      selectionText: 'browser tabs',
    } as any);
    const selectionLabels = (selectionMenu as any).items.map((i: any) => i.label);
    expect(selectionLabels.some((label: string) => label?.startsWith('Pesquisar no Google'))).toBe(true);
    expect(selectionLabels.some((label: string) => label?.startsWith('Pesquisar em aba de fundo'))).toBe(true);
  });

  it('4.4: builds editable context menu with enabled/disabled edit capabilities', () => {
    const mockWindow: any = { isDestroyed: () => false };
    const mockWebContents: any = { isDestroyed: () => false };

    const menu = buildNativeContextMenu(mockWindow, mockWebContents, {
      x: 50,
      y: 50,
      isEditable: true,
      editFlags: {
        canUndo: true,
        canRedo: false,
        canCut: true,
        canCopy: true,
        canPaste: false,
        canDelete: true,
        canSelectAll: true,
      },
    } as any);

    const undoItem = (menu as any).items.find((i: any) => i.role === 'undo' || i.label === 'Desfazer');
    const redoItem = (menu as any).items.find((i: any) => i.role === 'redo' || i.label === 'Refazer');

    expect(undoItem?.enabled).toBe(true);
    expect(redoItem?.enabled).toBe(false);
  });
});
