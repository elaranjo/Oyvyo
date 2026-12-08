import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename } from 'node:path';
import type { AttachmentInfo, AttachmentSelection } from './contracts';
import { AttachmentError, attachmentLimits } from './limits';
import { inspectAttachment } from './format';
import { readAttachmentPdf, validateAttachmentImage } from '../core/agent_pdf';

export interface AttachmentScope {
  windowId: string;
  profileId: string;
  partition: string;
  conversation: object;
  conversationOwnerId?: string;
}

export interface AttachmentFile {
  evidence?: import('./evidence').SourceEvidence[];
  progress?: import('./contracts').AttachmentProgress;
  info: AttachmentInfo;
  data: Buffer;
  lifetime: AbortController;
}

export interface AttachmentReadLocation {
  sourceId: string;
  page?: number;
  mode: 'text' | 'visual';
  partial: boolean;
}

export interface TaskAttachmentSnapshot {
  version: 1;
  conversationId: string;
  taskId: string;
  revision: number;
  sourceIds: string[];
  locations: AttachmentReadLocation[];
}

const conversationIds = new WeakMap<object, string>();
export function attachmentConversationId(conversation: object): string {
  const existing = conversationIds.get(conversation);
  if (existing) return existing;
  const id = randomUUID();
  conversationIds.set(conversation, id);
  return id;
}

interface Collection {
  tasks: Map<string, TaskAttachmentSnapshot>;
  owner: AttachmentScope;
  files: Map<string, AttachmentFile>;
}

function sameOwner(left: AttachmentScope, right: AttachmentScope): boolean {
  return (
    left.conversation === right.conversation &&
    left.windowId === right.windowId &&
    left.profileId === right.profileId &&
    left.partition === right.partition
  );
}

/** Read a bounded snapshot from a single handle, independent of later path changes. */
async function readSnapshot(path: string, signal: AbortSignal): Promise<Buffer> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    signal.throwIfAborted();
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0) throw new AttachmentError('INVALID_FILE');
    if (stat.size > attachmentLimits.fileBytes) throw new AttachmentError('FILE_TOO_LARGE');
    const data = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < data.length) {
      signal.throwIfAborted();
      const { bytesRead } = await handle.read(data, offset, data.length - offset, offset);
      if (!bytesRead) throw new AttachmentError('FILE_CHANGED');
      offset += bytesRead;
    }
    const after = await handle.stat();
    if (after.size !== stat.size || after.ctimeMs !== stat.ctimeMs) throw new AttachmentError('FILE_CHANGED');
    return data;
  } finally {
    await handle.close();
  }
}

export class ChatAttachmentStore {
  #collections = new WeakMap<object, Collection>();
  #selecting = new WeakSet<object>();
  #durable = new WeakMap<object, string>();

  savedConversation(conversation: object): string | undefined { return this.#durable.get(conversation); }

  markSaved(scope: AttachmentScope, id: string): void {
    if (this.#collection(scope) && attachmentConversationId(scope.conversation) === id)
      this.#durable.set(scope.conversation, id);
  }

  restore(scope: AttachmentScope, manifest: import('./vault').AttachmentManifest, files: AttachmentFile[]): void {
    if (scope.partition !== 'persist:profile-' + scope.profileId || manifest.owner !== scope.conversationOwnerId ||
        this.#collections.has(scope.conversation) || this.#selecting.has(scope.conversation) ||
        files.length !== manifest.files.length || manifest.tasks.some(task => task.binding.conversationId !== manifest.conversationId ||
          task.binding.sourceIds.some(id => !files.some(file => file.info.id === id))))
      throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
    for (const file of files) file.info.incorporated = true;
    conversationIds.set(scope.conversation, manifest.conversationId);
    this.#collections.set(scope.conversation, {owner:scope, files:new Map(files.map(file => [file.info.id,file])),
      tasks:new Map(manifest.tasks.map(task => [task.binding.taskId, structuredClone(task.binding)]))});
    this.markSaved(scope, manifest.conversationId);
  }


  #collection(scope: AttachmentScope): Collection | undefined {
    const collection = this.#collections.get(scope.conversation);
    return collection && sameOwner(collection.owner, scope) ? collection : undefined;
  }

  hasFiles(conversation: object): boolean {
    return Boolean(this.#collections.get(conversation)?.files.size);
  }

  discardTask(scope: AttachmentScope, taskId: string): void {
    const collection = this.#collection(scope), task = collection?.tasks.get(taskId);
    if (!collection || !task) return;
    collection.tasks.delete(taskId);
    for (const id of task.sourceIds)
      if (![...collection.tasks.values()].some(other => other.sourceIds.includes(id))) this.remove(scope,id);
  }

  dispose(conversation: object, erase?: (scope: AttachmentScope, id: string) => void): void {
    const collection = this.#collections.get(conversation);
    if (!collection) return;
    const durable = this.#durable.get(conversation);
    for (const id of collection.files.keys()) this.remove(collection.owner, id);
    if (durable) erase?.(collection.owner,durable);
    this.#collections.delete(conversation);
    this.#durable.delete(conversation);
  }

  resolve(scope: AttachmentScope, id: string): AttachmentFile | undefined {
    return this.#collection(scope)?.files.get(id);
  }

  bindTaskSources(scope: AttachmentScope, taskId: string, ids: readonly string[],
    locations: readonly AttachmentReadLocation[] = []): TaskAttachmentSnapshot {
    const collection = this.#collection(scope);
    if (!collection || !taskId || !ids.length || ids.some(id => !collection.files.has(id)) ||
        locations.some(location => !ids.includes(location.sourceId))) {
      throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
    }
    const task = collection.tasks.get(taskId) ?? {
      version: 1 as const, conversationId: attachmentConversationId(scope.conversation),
      taskId, revision: 0, sourceIds: [], locations: []
    };
    const sources = [...new Set([...task.sourceIds, ...ids])];
    if (sources.length !== task.sourceIds.length) task.revision++;
    task.sourceIds = sources;
    for (const location of locations) {
      const existing = task.locations.find(item => item.sourceId === location.sourceId &&
        item.page === location.page && item.mode === location.mode);
      if (!existing) task.locations.push({ ...location });
      else existing.partial &&= location.partial;
    }
    collection.tasks.set(taskId, task);
    return structuredClone(task);
  }

  taskSources(scope: AttachmentScope, taskId: string): TaskAttachmentSnapshot | undefined {
    const task = this.#collection(scope)?.tasks.get(taskId);
    return task && structuredClone(task);
  }

  resolveTaskSource(scope: AttachmentScope, taskId: string, id: string): AttachmentFile | undefined {
    const collection = this.#collection(scope);
    return collection?.tasks.get(taskId)?.sourceIds.includes(id) ? collection.files.get(id) : undefined;
  }

  list(scope: AttachmentScope): AttachmentInfo[] {
    return Array.from(this.#collection(scope)?.files.values() ?? [], (file) => ({ ...file.info }));
  }

  setPdfMode(scope: AttachmentScope, id: string, mode: 'text' | 'visual'): boolean {
    const file = this.resolve(scope, id);
    if (!file?.info.pdf || (mode === 'text' && !file.info.pdf.hasText)) return false;
    if (file.info.mode !== mode) {
      file.lifetime.abort();
      file.lifetime = new AbortController();
      file.info = { ...file.info, mode };
    }
    return true;
  }

  remove(scope: AttachmentScope, id: string): boolean {
    const file = this.resolve(scope, id);
    if (!file) return false;
    const collection = this.#collection(scope)!;
    collection.files.delete(id);
    for (const task of collection.tasks.values()) {
      if (!task.sourceIds.includes(id)) continue;
      task.sourceIds = task.sourceIds.filter(source => source !== id);
      task.locations = task.locations.filter(location => location.sourceId !== id);
      task.revision++;
    }
    file.lifetime.abort();
    delete file.evidence;
    file.data.fill(0);
    return true;
  }

  async select(
    scope: AttachmentScope,
    choose: () => Promise<string[]>,
    current: () => boolean
  ): Promise<AttachmentSelection> {
    const result: AttachmentSelection = { files: [], errors: [] };
    if (this.#selecting.has(scope.conversation)) throw new Error('SELECTION_BUSY');
    this.#selecting.add(scope.conversation);
    try {
      const paths = await choose();
      if (!current()) throw new Error('CONVERSATION_CHANGED');
      if (paths.length === 0) return result;
      let collection = this.#collection(scope);
      if (!collection) {
        this.dispose(scope.conversation);
        collection = { owner: scope, files: new Map(), tasks: new Map() };
        this.#collections.set(scope.conversation, collection);
      }
      if (paths.length + collection.files.size > attachmentLimits.count)
        throw new Error('TOO_MANY_ATTACHMENTS');
      // Stage as a batch so a window switch or close cannot leave hidden selections.
      const staged: AttachmentFile[] = [];
      let bytes = Array.from(collection.files.values()).reduce((sum, file) => sum + file.info.size, 0);
      for (const path of paths) {
        const name = basename(path);
        try {
          const deadline = Date.now() + attachmentLimits.preparationMs;
          const timeout = AbortSignal.timeout(attachmentLimits.preparationMs);
          const data = await Promise.race([
            readSnapshot(path, timeout),
            new Promise<never>((_, reject) => {
              timeout.addEventListener('abort', () => reject(new AttachmentError('PREPARATION_TIMEOUT')), {
                once: true
              });
            })
          ]);
          if (bytes + data.length > attachmentLimits.conversationBytes)
            throw new AttachmentError('ATTACHMENT_BUDGET_EXCEEDED');
          const kind = inspectAttachment(name, data);
          if (kind === 'jpeg' || kind === 'png') {
            const valid = await validateAttachmentImage(data, kind, deadline);
            if (!valid)
              throw new AttachmentError(Date.now() >= deadline ? 'PREPARATION_TIMEOUT' : 'INVALID_IMAGE');
          }
          let pdf: AttachmentInfo['pdf'];
          if (kind === 'pdf') {
            const inspection = await readAttachmentPdf(data, {}, timeout);
            if (inspection.status === 'encrypted') throw new AttachmentError('PDF_ENCRYPTED');
            if (inspection.status !== 'read')
              throw new AttachmentError(Date.now() >= deadline ? 'PREPARATION_TIMEOUT' : 'INVALID_PDF');
            pdf = {
              pageCount: inspection.pageCount,
              readablePages: inspection.pages.length,
              hasText: inspection.pages.some((page) => Boolean(page.text))
            };
          }
          if (Date.now() >= deadline) throw new AttachmentError('PREPARATION_TIMEOUT');
          const mode = kind === 'text' || pdf?.hasText ? 'text' : 'visual';
          const info: AttachmentInfo = {
            id: randomUUID(),
            name,
            size: data.length,
            kind,
            mode,
            ...(pdf ? { pdf } : {})
          };
          staged.push({ data, info, lifetime: new AbortController() });
          bytes += data.length;
        } catch (error) {
          result.errors.push({
            name,
            reason: error instanceof AttachmentError ? error.message : 'FILE_UNREADABLE'
          });
        }
        if (!current() || this.#collections.get(scope.conversation) !== collection) {
          for (const file of staged) {
            file.lifetime.abort();
            file.data.fill(0);
          }
          throw new Error('CONVERSATION_CHANGED');
        }
      }
      for (const file of staged) {
        collection.files.set(file.info.id, file);
        result.files.push({ ...file.info });
      }
      return result;
    } finally {
      this.#selecting.delete(scope.conversation);
    }
  }
}

export const chatAttachments = new ChatAttachmentStore();
