import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DownloadCoordinator } from '../downloads/download_coordinator';
import { createProfileContext } from '../profiles/schemas';
import { windowContextRegistry } from '../profiles/window_context_registry';

vi.mock('electron', () => ({
  app: {
    getPath: () => '/tmp',
    commandLine: { hasSwitch: () => false },
  },
  BrowserWindow: { fromWebContents: () => undefined },
  dialog: { showSaveDialog: vi.fn() },
  shell: { openPath: vi.fn(), showItemInFolder: vi.fn() },
}));

const context = createProfileContext({
  id: 'profile-download-race',
  name: 'Download Race',
  status: 'active',
  schemaVersion: 1,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}, 'persist:download-race', true);

function createDownloadItem(savePath = '/tmp/chosen-file.zip') {
  const item = new EventEmitter() as EventEmitter & Record<string, any>;
  Object.assign(item, {
    getURL: () => 'https://example.test/chosen-file.zip',
    getFilename: () => 'chosen-file.zip',
    getMimeType: () => 'application/zip',
    getTotalBytes: () => 128,
    getReceivedBytes: () => 0,
    getSavePath: () => savePath,
    isPaused: () => false,
    canResume: () => false,
    cancel: vi.fn(),
    setSavePath: vi.fn(),
    setSaveDialogOptions: vi.fn(),
  });
  return item;
}

function createWebContents(id = 8801) {
  const contents = Object.assign(new EventEmitter(), {
    id,
    isDestroyed: () => false,
  });
  windowContextRegistry.bindWebContents(contents as any, context);
  return contents;
}

afterEach(() => windowContextRegistry.clear());

describe('DownloadCoordinator will-download event timing', () => {
  it('cancels downloads from WebContents without a registered profile owner', async () => {
    const item = createDownloadItem();
    const unownedContents = Object.assign(new EventEmitter(), {
      id: 8802,
      isDestroyed: () => false,
    });
    const coordinator = new DownloadCoordinator({
      getDefaultDownloadDirectory: () => ({ downloadDirectory: '/tmp', askEveryTime: false }),
    });

    await coordinator.handleWillDownload({} as Electron.Event, item as any, unownedContents as any);

    expect(item.cancel).toHaveBeenCalledOnce();
    expect(item.setSavePath).not.toHaveBeenCalled();
    expect(item.setSaveDialogOptions).not.toHaveBeenCalled();
  });

  it('sets the configured save path synchronously before the event callback yields', async () => {
    const item = createDownloadItem();
    const coordinator = new DownloadCoordinator({
      getDefaultDownloadDirectory: () => ({ downloadDirectory: '/tmp', askEveryTime: false }),
    });

    const handling = coordinator.handleWillDownload({} as Electron.Event, item as any, createWebContents() as any);
    expect(item.setSavePath).toHaveBeenCalledWith('/tmp/chosen-file.zip');
    await handling;
  });

  it('configures Electron’s native save dialog synchronously when the user asks every time', async () => {
    const item = createDownloadItem();
    const coordinator = new DownloadCoordinator({
      getDefaultDownloadDirectory: () => ({ downloadDirectory: '/tmp', askEveryTime: true }),
    });

    const handling = coordinator.handleWillDownload({} as Electron.Event, item as any, createWebContents() as any);
    expect(item.setSaveDialogOptions).toHaveBeenCalledWith({
      title: 'Salvar arquivo',
      defaultPath: '/tmp/chosen-file.zip',
    });
    expect(item.setSavePath).not.toHaveBeenCalled();
    await handling;
  });

  it('cancels only native save dialogs owned by the WebContents being destroyed', async () => {
    const firstItem = createDownloadItem('');
    const secondItem = createDownloadItem('');
    const firstContents = createWebContents(8803);
    const secondContents = createWebContents(8804);
    const events: Array<{ item: { state: string } }> = [];
    const coordinator = new DownloadCoordinator({
      getDefaultDownloadDirectory: () => ({ downloadDirectory: '/tmp', askEveryTime: true }),
      onDownloadEvent: (event) => events.push(event as { item: { state: string } }),
    });
    firstItem.cancel.mockImplementation(() => firstItem.emit('done', {}, 'cancelled'));
    secondItem.cancel.mockImplementation(() => secondItem.emit('done', {}, 'cancelled'));

    await coordinator.handleWillDownload({} as Electron.Event, firstItem as any, firstContents as any);
    await coordinator.handleWillDownload({} as Electron.Event, secondItem as any, secondContents as any);
    firstContents.emit('destroyed');

    expect(firstItem.cancel).toHaveBeenCalledOnce();
    expect(secondItem.cancel).not.toHaveBeenCalled();
    expect(events.at(-1)?.item.state).toBe('cancelled');

    secondContents.emit('destroyed');
    expect(secondItem.cancel).toHaveBeenCalledOnce();
  });

  it('keeps a native-dialog download when its owner closes after choosing a save path', async () => {
    let selectedPath = '';
    const item = createDownloadItem(selectedPath);
    item.getSavePath = () => selectedPath;
    const contents = createWebContents(8805);
    const coordinator = new DownloadCoordinator({
      getDefaultDownloadDirectory: () => ({ downloadDirectory: '/tmp', askEveryTime: true }),
    });

    await coordinator.handleWillDownload({} as Electron.Event, item as any, contents as any);
    selectedPath = '/tmp/user-selected.zip';
    contents.emit('destroyed');

    expect(item.cancel).not.toHaveBeenCalled();
  });

  it('does not delete an existing default-path file when the native save dialog is cancelled', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'download-dialog-cancel-'));
    const existingFile = path.join(directory, 'chosen-file.zip');
    fs.writeFileSync(existingFile, 'keep');
    const item = createDownloadItem('');
    const coordinator = new DownloadCoordinator({
      getDefaultDownloadDirectory: () => ({ downloadDirectory: directory, askEveryTime: true }),
    });

    try {
      await coordinator.handleWillDownload({} as Electron.Event, item as any, createWebContents() as any);
      item.emit('done', {}, 'cancelled');
      expect(fs.readFileSync(existingFile, 'utf8')).toBe('keep');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('serializes an early terminal event after the initial record write', async () => {
    const item = createDownloadItem('/tmp/selected-by-user.zip');
    const writes: Array<{ state: string; savePath: string }> = [];
    let releaseStore!: (store: any) => void;
    const pendingStore = new Promise<any>((resolve) => { releaseStore = resolve; });
    const coordinator = new DownloadCoordinator({
      getDefaultDownloadDirectory: () => ({ downloadDirectory: '/tmp', askEveryTime: false }),
    });
    vi.spyOn(coordinator, 'getStoreForProfile').mockReturnValue(pendingStore);

    const handling = coordinator.handleWillDownload({} as Electron.Event, item as any, createWebContents() as any);
    expect(item.setSavePath).toHaveBeenCalled();
    await handling;

    item.emit('done', {}, 'completed');
    releaseStore({
      upsertDownload: async (record: { state: string; savePath: string }) => {
        writes.push({ state: record.state, savePath: record.savePath });
      },
    });

    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes.map(({ state }) => state)).toEqual(['progressing', 'completed']);
    expect(writes.at(-1)?.savePath).toBe('/tmp/selected-by-user.zip');
  });
});
