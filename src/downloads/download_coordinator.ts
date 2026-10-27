import * as fs from 'fs';
import * as path from 'path';
import { app, dialog, shell, BrowserWindow, type DownloadItem, type WebContents, type Session } from 'electron';
import type { ProfileContext } from '../profiles/schemas';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import {
  DownloadCommand,
  DownloadItemRecord,
  DownloadProgressEvent,
  DownloadQueryOptions,
  DownloadQueryResult,
  isCommandAllowedForState,
  isTerminalDownloadState,
  isValidDownloadTransition,
} from './types';
import {
  evaluateDownloadDanger,
  resolveNonCollidingPath,
  sanitizeDownloadUrl,
  sanitizeFilename,
} from './safety';
import { DownloadStore } from './download_store';

function isPrivateContext(context?: ProfileContext): boolean {
  if (!context) return false;
  return Boolean(
    context.partition?.startsWith('transient:') ||
    context.partition?.startsWith('private:') ||
    (context as any).isPrivate
  );
}

function downloadBelongsToContext(record: DownloadItemRecord, context: ProfileContext): boolean {
  return record.profileId === context.id &&
    record.partition === context.partition &&
    record.isPrivate === isPrivateContext(context);
}

export interface DownloadCoordinatorOptions {
  storageFactory?: ProfileStorageFactory;
  getDefaultDownloadDirectory?: (profileId: string) => Promise<{ downloadDirectory?: string; askEveryTime: boolean }>;
  onDownloadEvent?: (event: DownloadProgressEvent) => void;
  promptPrivateWindowCloseChoice?: (activeCount: number) => Promise<'cancel' | 'continue'>;
  onPrivateDownloadsFinished?: (partition: string) => void;
}

interface ActiveDownloadRuntime {
  record: DownloadItemRecord;
  downloadItem?: DownloadItem;
  lastBytes: number;
  lastTime: number;
  speedSamples: number[];
  progressThrottleTimer?: NodeJS.Timeout | null;
}

export class DownloadCoordinator {
  private storageFactory?: ProfileStorageFactory;
  private getDefaultDownloadDirectory?: (profileId: string) => Promise<{ downloadDirectory?: string; askEveryTime: boolean }>;
  private onDownloadEventCallback?: (event: DownloadProgressEvent) => void;
  private promptPrivateWindowCloseChoiceCallback?: (activeCount: number) => Promise<'cancel' | 'continue'>;

  private attachedSessions = new Map<Session, (event: Electron.Event, item: DownloadItem, webContents: WebContents) => void>();
  private stores: Map<string, DownloadStore> = new Map();
  private activeRuntimes: Map<string, ActiveDownloadRuntime> = new Map();
  private inMemoryPrivateDownloads: Map<string, DownloadItemRecord> = new Map(); // id -> record
  private transientPrivateHosts: Set<string> = new Set(); // partition strings
  private onPrivateDownloadsFinished?: (partition: string) => void;

  constructor(options: DownloadCoordinatorOptions = {}) {
    this.storageFactory = options.storageFactory;
    this.getDefaultDownloadDirectory = options.getDefaultDownloadDirectory;
    this.onDownloadEventCallback = options.onDownloadEvent;
    this.promptPrivateWindowCloseChoiceCallback = options.promptPrivateWindowCloseChoice;
    this.onPrivateDownloadsFinished = options.onPrivateDownloadsFinished;
  }

  public setPrivateDownloadsFinishedCallback(callback: (partition: string) => void): void {
    this.onPrivateDownloadsFinished = callback;
  }

  public setStorageFactory(factory: ProfileStorageFactory): void {
    this.storageFactory = factory;
  }

  public setEventCallback(callback: (event: DownloadProgressEvent) => void): void {
    this.onDownloadEventCallback = callback;
  }

  public async getStoreForProfile(profileContext: ProfileContext & { isPrivate?: boolean }): Promise<DownloadStore | null> {
    const isPriv = Boolean(
      profileContext.isPrivate ||
      profileContext.partition?.startsWith('transient:') ||
      profileContext.partition?.startsWith('private:')
    );
    if (isPriv || !this.storageFactory) {
      return null;
    }
    let store = this.stores.get(profileContext.id);
    if (!store) {
      store = new DownloadStore({
        storageFactory: this.storageFactory,
        profileContext,
      });
      await store.initialize();
      this.stores.set(profileContext.id, store);
    }
    return store;
  }

  public attachToSession(sess: Session): void {
    if (this.attachedSessions.has(sess)) return;
    const listener = (event: Electron.Event, item: DownloadItem, webContents: WebContents): void => {
      void this.handleWillDownload(event, item, webContents);
    };
    this.attachedSessions.set(sess, listener);
    sess.on('will-download', listener);
  }

  public detachSession(sess: Session): void {
    const listener = this.attachedSessions.get(sess);
    if (!listener) return;
    sess.removeListener('will-download', listener);
    this.attachedSessions.delete(sess);
  }

  public async handleWillDownload(
    _event: Electron.Event,
    item: DownloadItem,
    webContents: WebContents
  ): Promise<void> {
    const rawUrl = item.getURL();
    const rawFilename = item.getFilename();
    const mimeType = item.getMimeType();
    const totalBytes = item.getTotalBytes();

    const { url, origin } = sanitizeDownloadUrl(rawUrl);
    const sanitizedName = sanitizeFilename(rawFilename);

    // Resolve context from webContents or default
    const context = windowContextRegistry.getContextForSender(webContents);
    const isPrivate = isPrivateContext(context);
    const profileId = context?.id || 'default';
    if (isPrivate && context?.partition && this.transientPrivateHosts.has(context.partition)) {
      item.cancel();
      return;
    }

    // Check danger
    const dangerType = evaluateDownloadDanger(rawUrl, sanitizedName, mimeType);

    // Resolve destination preferences
    let defaultDir = app?.getPath ? app.getPath('downloads') : '/tmp/downloads';
    let askEveryTime = false;

    if (this.getDefaultDownloadDirectory) {
      try {
        const prefs = await this.getDefaultDownloadDirectory(profileId);
        if (prefs.downloadDirectory && fs.existsSync(prefs.downloadDirectory)) {
          defaultDir = prefs.downloadDirectory;
        }
        askEveryTime = Boolean(prefs.askEveryTime);
      } catch (err) {
        console.warn('[DownloadCoordinator] Failed to fetch download preferences:', err);
      }
    }

    let resolvedSavePath = resolveNonCollidingPath(defaultDir, sanitizedName);

    if (askEveryTime && !app?.commandLine?.hasSwitch?.('headless')) {
      const parentWindow = BrowserWindow.fromWebContents(webContents) ?? undefined;
      const saveDialogOptions: Electron.SaveDialogOptions = {
        title: 'Salvar arquivo',
        defaultPath: resolvedSavePath,
      };

      const dialogResult = parentWindow
        ? await dialog.showSaveDialog(parentWindow, saveDialogOptions)
        : await dialog.showSaveDialog(saveDialogOptions);

      if (dialogResult.canceled || !dialogResult.filePath) {
        item.cancel();
        return;
      }
      resolvedSavePath = dialogResult.filePath;
    }

    item.setSavePath(resolvedSavePath);

    const downloadId = `dl_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const record: DownloadItemRecord = {
      id: downloadId,
      profileId,
      partition: context?.partition,
      isPrivate,
      url,
      origin,
      filename: path.basename(resolvedSavePath),
      savePath: resolvedSavePath,
      mimeType,
      totalBytes,
      receivedBytes: item.getReceivedBytes(),
      state: dangerType !== 'safe' ? 'blocked' : 'progressing',
      dangerType,
      startTime: Date.now(),
      paused: item.isPaused(),
      canResume: item.canResume(),
    };

    const runtime: ActiveDownloadRuntime = {
      record,
      downloadItem: item,
      lastBytes: item.getReceivedBytes(),
      lastTime: Date.now(),
      speedSamples: [],
      progressThrottleTimer: null,
    };

    this.activeRuntimes.set(downloadId, runtime);

    if (isPrivate) {
      this.inMemoryPrivateDownloads.set(downloadId, record);
    } else if (context) {
      const store = await this.getStoreForProfile(context);
      if (store) {
        await store.upsertDownload(record);
      }
    }

    this.emitEvent(record);

    item.on('updated', (_evt, state) => {
      this.handleItemUpdated(downloadId, state);
    });

    item.on('done', (_evt, state) => {
      this.handleItemDone(downloadId, state);
    });
  }

  private handleItemUpdated(id: string, electronState: 'progressing' | 'interrupted'): void {
    const runtime = this.activeRuntimes.get(id);
    if (!runtime || !runtime.downloadItem) return;

    const item = runtime.downloadItem;
    const now = Date.now();
    const received = item.getReceivedBytes();
    const total = item.getTotalBytes();
    const isPaused = item.isPaused();

    // Calculate speed sample
    const timeDelta = (now - runtime.lastTime) / 1000;
    if (timeDelta >= 0.5) {
      const bytesDelta = received - runtime.lastBytes;
      const speed = Math.max(0, Math.round(bytesDelta / timeDelta));
      runtime.speedSamples.push(speed);
      if (runtime.speedSamples.length > 5) {
        runtime.speedSamples.shift();
      }
      const avgSpeed = Math.round(
        runtime.speedSamples.reduce((a, b) => a + b, 0) / runtime.speedSamples.length
      );
      runtime.record.estimatedSpeedBytesPerSec = avgSpeed;
      runtime.lastBytes = received;
      runtime.lastTime = now;
    }

    runtime.record.receivedBytes = received;
    runtime.record.totalBytes = total;
    runtime.record.paused = isPaused;
    runtime.record.canResume = item.canResume();
    runtime.record.lastProgressTime = now;

    if (electronState === 'interrupted') {
      if (isValidDownloadTransition(runtime.record.state, 'interrupted')) {
        runtime.record.state = 'interrupted';
      }
    } else if (isPaused) {
      if (isValidDownloadTransition(runtime.record.state, 'paused')) {
        runtime.record.state = 'paused';
      }
    } else if (runtime.record.state !== 'blocked') {
      if (isValidDownloadTransition(runtime.record.state, 'progressing')) {
        runtime.record.state = 'progressing';
      }
    }

    // Throttle progress emissions to max once every 150ms unless state changed
    if (!runtime.progressThrottleTimer) {
      this.emitEvent(runtime.record);
      runtime.progressThrottleTimer = setTimeout(() => {
        runtime.progressThrottleTimer = null;
        this.emitEvent(runtime.record);
      }, 150);
    }
  }

  private handleItemDone(id: string, electronState: 'completed' | 'cancelled' | 'interrupted'): void {
    const runtime = this.activeRuntimes.get(id);
    if (!runtime) return;

    if (runtime.progressThrottleTimer) {
      clearTimeout(runtime.progressThrottleTimer);
      runtime.progressThrottleTimer = null;
    }

    const now = Date.now();
    runtime.record.endTime = now;
    runtime.record.estimatedSpeedBytesPerSec = 0;

    if (electronState === 'completed') {
      runtime.record.state = 'completed';
      runtime.record.receivedBytes = runtime.record.totalBytes > 0 ? runtime.record.totalBytes : runtime.record.receivedBytes;
      runtime.record.fileAvailable = fs.existsSync(runtime.record.savePath);
    } else if (electronState === 'cancelled') {
      runtime.record.state = 'cancelled';
      // Clean up partial file if present
      this.cleanupPartialFile(runtime.record.savePath);
    } else {
      runtime.record.state = 'failed';
      runtime.record.errorMessage = 'Download failed or was interrupted by host';
    }

    this.activeRuntimes.delete(id);

    // Persist to store if non-private
    if (!runtime.record.isPrivate) {
      const profileContext = { id: runtime.record.profileId } as ProfileContext;
      void this.getStoreForProfile(profileContext).then((store) => {
        if (store) {
          void store.upsertDownload(runtime.record);
        }
      });
    }

    this.emitEvent(runtime.record);

    // If private transient host active, check if all private downloads finished
    if (runtime.record.isPrivate) {
      this.checkTransientHostTeardown();
    }
  }

  public async executeCommand(id: string, command: DownloadCommand, callerContext: ProfileContext): Promise<{ success: boolean; error?: string }> {
    if (!callerContext || typeof callerContext.id !== 'string' || typeof callerContext.partition !== 'string') {
      return { success: false, error: 'Access denied: caller context is required' };
    }

    if (command === 'clear-history') {
      if (isPrivateContext(callerContext)) {
        for (const [downloadId, record] of this.inMemoryPrivateDownloads) {
          if (downloadBelongsToContext(record, callerContext)) this.inMemoryPrivateDownloads.delete(downloadId);
        }
      } else {
        const store = await this.getStoreForProfile(callerContext);
        if (store) await store.clearDownloads();
      }
      return { success: true };
    }

    const runtime = this.activeRuntimes.get(id);
    let record: DownloadItemRecord | null = runtime?.record || null;

    if (!record && callerContext && !isPrivateContext(callerContext)) {
      const store = await this.getStoreForProfile(callerContext);
      if (store) {
        record = store.getDownload(id);
      }
    } else if (!record && (!callerContext || isPrivateContext(callerContext))) {
      record = this.inMemoryPrivateDownloads.get(id) || null;
    }

    if (!record) {
      return { success: false, error: 'Download item not found' };
    }

    // Authorize caller context
    if (!downloadBelongsToContext(record, callerContext)) {
      return { success: false, error: 'Access denied: ProfileContext mismatch' };
    }

    if (!isCommandAllowedForState(record.state, command, record.canResume)) {
      return { success: false, error: `Command '${command}' is not valid for state '${record.state}'` };
    }

    switch (command) {
      case 'pause': {
        if (runtime?.downloadItem && !runtime.downloadItem.isPaused()) {
          runtime.downloadItem.pause();
          record.state = 'paused';
          record.paused = true;
          this.emitEvent(record);
          if (!record.isPrivate && callerContext) {
            const store = await this.getStoreForProfile(callerContext);
            if (store) await store.upsertDownload(record);
          }
          return { success: true };
        }
        return { success: false, error: 'Cannot pause item' };
      }
      case 'resume': {
        if (runtime?.downloadItem && runtime.downloadItem.canResume()) {
          runtime.downloadItem.resume();
          record.state = 'progressing';
          record.paused = false;
          this.emitEvent(record);
          if (!record.isPrivate && callerContext) {
            const store = await this.getStoreForProfile(callerContext);
            if (store) await store.upsertDownload(record);
          }
          return { success: true };
        }
        return { success: false, error: 'Cannot resume item' };
      }
      case 'cancel': {
        if (runtime?.downloadItem) {
          runtime.downloadItem.cancel();
          record.state = 'cancelled';
          this.emitEvent(record);
          if (!record.isPrivate && callerContext) {
            const store = await this.getStoreForProfile(callerContext);
            if (store) await store.upsertDownload(record);
          }
          return { success: true };
        }
        return { success: false, error: 'Cannot cancel item' };
      }
      case 'accept-danger': {
        if (record.state === 'blocked') {
          record.dangerAccepted = true;
          record.state = 'progressing';
          if (runtime?.downloadItem?.isPaused()) {
            runtime.downloadItem.resume();
          }
          this.emitEvent(record);
          if (!record.isPrivate && callerContext) {
            const store = await this.getStoreForProfile(callerContext);
            if (store) await store.upsertDownload(record);
          }
          return { success: true };
        }
        return { success: false, error: 'Item is not blocked' };
      }
      case 'retry': {
        if (!record.url) return { success: false, error: 'Cannot retry item without URL' };
        const retryRes = await this.retryDownload(id, callerContext);
        return { success: retryRes.success, error: retryRes.error };
      }
      case 'open': {
        if (record.state !== 'completed') {
          return { success: false, error: 'Cannot open non-completed file' };
        }
        if (!fs.existsSync(record.savePath)) {
          record.fileAvailable = false;
          this.emitEvent(record);
          return { success: false, error: 'File does not exist on disk' };
        }
        const openResult = await shell.openPath(record.savePath);
        if (openResult) {
          return { success: false, error: openResult };
        }
        return { success: true };
      }
      case 'show': {
        if (!fs.existsSync(record.savePath)) {
          record.fileAvailable = false;
          this.emitEvent(record);
          return { success: false, error: 'File does not exist on disk' };
        }
        shell.showItemInFolder(record.savePath);
        return { success: true };
      }
      case 'remove-history': {
        this.activeRuntimes.delete(id);
        this.inMemoryPrivateDownloads.delete(id);
        if (!record.isPrivate && callerContext) {
          const store = await this.getStoreForProfile(callerContext);
          if (store) {
            await store.removeDownload(id);
          }
        }
        return { success: true };
      }
      default:
        return { success: false, error: `Unknown command: ${command}` };
    }
  }

  public async retryDownload(id: string, callerContext?: ProfileContext): Promise<{ success: boolean; newItem?: DownloadItemRecord; error?: string }> {
    if (!callerContext || typeof callerContext.id !== 'string' || typeof callerContext.partition !== 'string') {
      return { success: false, error: 'Access denied: caller context is required' };
    }
    let priorRecord: DownloadItemRecord | null = null;
    const runtime = this.activeRuntimes.get(id);
    if (runtime) {
      priorRecord = runtime.record;
    } else if (callerContext && !isPrivateContext(callerContext)) {
      const store = await this.getStoreForProfile(callerContext);
      if (store) {
        priorRecord = store.getDownload(id);
      }
    } else {
      priorRecord = this.inMemoryPrivateDownloads.get(id) || null;
    }

    if (!priorRecord) {
      return { success: false, error: 'Prior download not found' };
    }

    if (!downloadBelongsToContext(priorRecord, callerContext)) {
      return { success: false, error: 'Access denied: ProfileContext mismatch' };
    }

    if (!isTerminalDownloadState(priorRecord.state)) {
      return { success: false, error: 'Cannot retry non-terminal download' };
    }

    // Re-sanitize url and filename
    const { url, origin } = sanitizeDownloadUrl(priorRecord.url);
    const sanitizedName = sanitizeFilename(priorRecord.filename);
    const newId = `dl_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    const newRecord: DownloadItemRecord = {
      id: newId,
      profileId: priorRecord.profileId,
      partition: priorRecord.partition,
      isPrivate: priorRecord.isPrivate,
      url,
      origin,
      filename: sanitizedName,
      savePath: priorRecord.savePath,
      mimeType: priorRecord.mimeType,
      totalBytes: priorRecord.totalBytes,
      receivedBytes: 0,
      state: 'queued',
      dangerType: evaluateDownloadDanger(url, sanitizedName, priorRecord.mimeType),
      startTime: Date.now(),
      paused: false,
      canResume: false,
      retryOfId: priorRecord.id,
    };

    if (newRecord.isPrivate) {
      this.inMemoryPrivateDownloads.set(newId, newRecord);
    } else if (callerContext) {
      const store = await this.getStoreForProfile(callerContext);
      if (store) {
        await store.upsertDownload(newRecord);
      }
    }

    this.emitEvent(newRecord);
    return { success: true, newItem: newRecord };
  }

  public async queryDownloads(context: ProfileContext, options: DownloadQueryOptions = {}): Promise<DownloadQueryResult> {
    if (!context || typeof context.id !== 'string' || typeof context.partition !== 'string') {
      return { items: [], totalCount: 0, hasMore: false };
    }
    if (isPrivateContext(context)) {
      let list = Array.from(this.inMemoryPrivateDownloads.values())
        .filter((item) => downloadBelongsToContext(item, context));
      if (options.search) {
        const q = options.search.toLowerCase();
        list = list.filter((it) => it.filename.toLowerCase().includes(q) || it.url.toLowerCase().includes(q));
      }
      if (options.state) {
        list = list.filter((it) => it.state === options.state);
      }
      list.sort((a, b) => b.startTime - a.startTime);
      const limit = options.limit || 50;
      const offset = options.offset || 0;
      return {
        items: list.slice(offset, offset + limit),
        totalCount: list.length,
        hasMore: offset + limit < list.length,
      };
    }

    if (context) {
      const store = await this.getStoreForProfile(context);
      if (store) {
        const result = store.queryDownloads(options);
        // Include any active non-persisted downloads for this profile
        const activeItems = Array.from(this.activeRuntimes.values())
          .map((r) => r.record)
          .filter((r) => !r.isPrivate && r.profileId === context.id && r.partition === context.partition);

        const mergedMap = new Map<string, DownloadItemRecord>();
        for (const item of result.items) {
          mergedMap.set(item.id, item);
        }
        for (const item of activeItems) {
          mergedMap.set(item.id, item);
        }
        const mergedList = Array.from(mergedMap.values());
        mergedList.sort((a, b) => b.startTime - a.startTime);
        return {
          items: mergedList.slice(0, options.limit || 50),
          totalCount: Math.max(result.totalCount, mergedList.length),
          hasMore: result.hasMore,
        };
      }
    }

    return { items: [], totalCount: 0, hasMore: false };
  }

  public async handleLastPrivateWindowClosing(partition: string): Promise<'cancelled' | 'continued'> {
    const activePrivate = Array.from(this.activeRuntimes.values()).filter(
      (r) => r.record.isPrivate && r.record.partition === partition && !isTerminalDownloadState(r.record.state)
    );

    if (activePrivate.length === 0) {
      for (const [id, record] of this.inMemoryPrivateDownloads) {
        if (record.partition === partition) this.inMemoryPrivateDownloads.delete(id);
      }
      return 'cancelled';
    }

    let choice: 'cancel' | 'continue' = 'continue';
    if (this.promptPrivateWindowCloseChoiceCallback) {
      choice = await this.promptPrivateWindowCloseChoiceCallback(activePrivate.length);
    }

    if (choice === 'cancel') {
      for (const runtime of activePrivate) {
        if (runtime.downloadItem) {
          runtime.downloadItem.cancel();
        }
      }
      for (const [id, record] of this.inMemoryPrivateDownloads) {
        if (record.partition === partition) this.inMemoryPrivateDownloads.delete(id);
      }
      return 'cancelled';
    } else {
      this.transientPrivateHosts.add(partition);
      return 'continued';
    }
  }

  private checkTransientHostTeardown(): void {
    if (this.transientPrivateHosts.size === 0) return;
    for (const partition of [...this.transientPrivateHosts]) {
      const activePrivate = Array.from(this.activeRuntimes.values()).some(
        (runtime) => runtime.record.isPrivate && runtime.record.partition === partition && !isTerminalDownloadState(runtime.record.state)
      );
      if (activePrivate) continue;
      this.transientPrivateHosts.delete(partition);
      for (const [id, record] of this.inMemoryPrivateDownloads) {
        if (record.partition === partition) this.inMemoryPrivateDownloads.delete(id);
      }
      this.onPrivateDownloadsFinished?.(partition);
    }
  }

  private cleanupPartialFile(savePath: string): void {
    try {
      if (fs.existsSync(savePath)) {
        fs.unlinkSync(savePath);
      }
      const crdownload = `${savePath}.crdownload`;
      if (fs.existsSync(crdownload)) {
        fs.unlinkSync(crdownload);
      }
    } catch {
      // Ignore partial deletion errors
    }
  }

  private emitEvent(record: DownloadItemRecord): void {
    if (this.onDownloadEventCallback) {
      this.onDownloadEventCallback({ item: { ...record } });
    }
  }
}
