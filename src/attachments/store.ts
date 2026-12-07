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
}

export interface AttachmentFile {
  info: AttachmentInfo;
  data: Buffer;
  lifetime: AbortController;
}

interface Collection {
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

  #collection(scope: AttachmentScope): Collection | undefined {
    const collection = this.#collections.get(scope.conversation);
    return collection && sameOwner(collection.owner, scope) ? collection : undefined;
  }

  hasFiles(conversation: object): boolean {
    return Boolean(this.#collections.get(conversation)?.files.size);
  }

  dispose(conversation: object): void {
    const collection = this.#collections.get(conversation);
    if (!collection) return;
    for (const id of collection.files.keys()) this.remove(collection.owner, id);
    this.#collections.delete(conversation);
  }

  resolve(scope: AttachmentScope, id: string): AttachmentFile | undefined {
    return this.#collection(scope)?.files.get(id);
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
    this.#collection(scope)!.files.delete(id);
    file.lifetime.abort();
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
        collection = { owner: scope, files: new Map() };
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
