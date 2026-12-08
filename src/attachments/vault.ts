import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AttachmentInfo } from './contracts';
import { AttachmentError, attachmentLimits } from './limits';
import type { AttachmentFile, AttachmentScope, TaskAttachmentSnapshot } from './store';
import { isValidProfileId } from '../profiles/schemas';

export interface StoredAttachmentTask {
  confirmedFields?: import('./task').ConfirmedAttachmentField[];
  binding: TaskAttachmentSnapshot;
  objective: string;
  status: 'active' | 'suspended' | 'completed';
  stepCount: number;
  fillOnly: boolean;
}
export interface AttachmentManifest {
  readings?: { version: 1; entries: import('./evidence').SourceEvidence[] };
  owner?: string;
  version: 1;
  conversationId: string;
  files: AttachmentInfo[];
  tasks: StoredAttachmentTask[];
}
export interface KeyProtection {
  available(): Promise<boolean>;
  wrap(key: string): Promise<Buffer>;
  unwrap(envelope: Buffer): Promise<string>;
}

const quota = 128 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function seal(key: Buffer, associated: string, data: Buffer): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(associated));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
}
function unseal(key: Buffer, associated: string, sealed: Uint8Array): Buffer {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
    decipher.setAAD(Buffer.from(associated));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
  } catch {
    throw new AttachmentError('ATTACHMENT_COPY_CORRUPT');
  }
}

export class AttachmentVault {
  constructor(
    private directory: (profileId: string) => string,
    private protection: KeyProtection,
    private quotaBytes = quota
  ) {}

  private async use<T>(
    scope: Pick<AttachmentScope, 'profileId' | 'partition'>,
    create: boolean,
    operation: (db: DatabaseSync, key: Buffer) => T
  ): Promise<T | undefined> {
    if (scope.partition !== 'persist:profile-' + scope.profileId) return undefined;
    if (!isValidProfileId(scope.profileId)) throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
    const directory = join(this.directory(scope.profileId), 'attachments');
    const path = join(directory, 'sources.sqlite');
    if (!create && !existsSync(path)) return undefined;
    if (!(await this.protection.available())) throw new AttachmentError('ATTACHMENT_KEY_UNAVAILABLE');
    if (create) mkdirSync(directory, { recursive: true, mode: 0o700 });
    const db = new DatabaseSync(path, { timeout: 2000 });
    let key: Buffer | undefined;
    try {
      chmodSync(path, 0o600);
      const version = db.prepare('PRAGMA user_version').get()?.user_version;
      if (version !== 1 && version !== 0) throw new AttachmentError('ATTACHMENT_VERSION_UNSUPPORTED');
      db.exec('PRAGMA secure_delete=ON; PRAGMA synchronous=FULL;');
      if (version === 0)
        db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS protection (id INTEGER PRIMARY KEY CHECK(id=1), envelope BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS manifests (conversation TEXT PRIMARY KEY, sealed BLOB NOT NULL);
        CREATE TABLE IF NOT EXISTS files (conversation TEXT NOT NULL, source TEXT NOT NULL, sealed BLOB NOT NULL, PRIMARY KEY(conversation, source));
        PRAGMA user_version=1; COMMIT;`);
      const readKey = () =>
        db.prepare('SELECT envelope FROM protection WHERE id=1').get()?.envelope as Uint8Array | undefined;
      let envelope = readKey();
      if (!envelope) {
        if (!create || db.prepare('SELECT 1 FROM manifests LIMIT 1').get())
          throw new AttachmentError('ATTACHMENT_KEY_UNAVAILABLE');
        const fresh = randomBytes(32);
        try {
          const wrapped = await this.protection.wrap(fresh.toString('base64'));
          db.prepare('INSERT OR IGNORE INTO protection VALUES (1, ?)').run(wrapped);
          envelope = readKey();
        } finally {
          fresh.fill(0);
        }
      }
      if (!envelope) throw new AttachmentError('ATTACHMENT_KEY_UNAVAILABLE');
      key = Buffer.from(await this.protection.unwrap(Buffer.from(envelope)), 'base64');
      if (key.length !== 32) throw new AttachmentError('ATTACHMENT_KEY_UNAVAILABLE');
      return operation(db, key);
    } finally {
      key?.fill(0);
      db.close();
    }
  }

  private manifest(
    db: DatabaseSync,
    key: Buffer,
    profile: string,
    conversation: string
  ): AttachmentManifest | undefined {
    const row = db.prepare('SELECT sealed FROM manifests WHERE conversation=?').get(conversation);
    if (!row) return undefined;
    const plain = unseal(key, JSON.stringify([profile, conversation, 'manifest']), row.sealed as Uint8Array);
    try {
      const parsed = JSON.parse(plain.toString('utf8'));
      if (parsed.version !== 1) throw new AttachmentError('ATTACHMENT_VERSION_UNSUPPORTED');
      if (
        parsed.conversationId !== conversation ||
        !Array.isArray(parsed.files) ||
        !Array.isArray(parsed.tasks)
      )
        throw new AttachmentError('ATTACHMENT_COPY_CORRUPT');
      return parsed;
    } finally {
      plain.fill(0);
    }
  }

  async save(
    scope: AttachmentScope,
    conversation: string,
    files: readonly AttachmentFile[],
    current: () => void,
    task?: StoredAttachmentTask
  ): Promise<boolean> {
    if (!uuid.test(conversation) || (task && task.binding.conversationId !== conversation))
      throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
    return (
      (await this.use(scope, true, (db, key) => {
        current();
        db.exec('BEGIN IMMEDIATE');
        try {
          const manifest: AttachmentManifest = this.manifest(db, key, scope.profileId, conversation) ?? {
            version: 1 as const,
            owner: scope.conversationOwnerId,
            conversationId: conversation,
            files: [],
            tasks: []
          };
          if (manifest.owner !== scope.conversationOwnerId)
            throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
          for (const file of files) {
            if (
              file.lifetime.signal.aborted ||
              !uuid.test(file.info.id) ||
              file.info.size !== file.data.length ||
              file.data.length > attachmentLimits.fileBytes
            )
              throw new AttachmentError('ATTACHMENT_UNAVAILABLE');
            if (manifest.files.some((info) => info.id === file.info.id)) continue;
            const bytes = seal(key, JSON.stringify([scope.profileId, conversation, file.info.id]), file.data);
            db.prepare('INSERT INTO files VALUES (?,?,?)').run(conversation, file.info.id, bytes);
            manifest.files.push({ ...file.info });
          }
          if (task) {
            if (!task.binding.sourceIds.every((id) => manifest.files.some((file) => file.id === id)))
              throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
            manifest.tasks = manifest.tasks.filter(
              (previous) => previous.binding.taskId !== task.binding.taskId
            );
            manifest.tasks.push(task);
          }
          // Keep the encrypted source usable even if its recoverable observations do not fit.
          const incoming = new Set(files.map(file => file.info.id));
          const entries = [
            ...(manifest.readings?.version === 1 ? manifest.readings.entries.filter(entry => !incoming.has(entry.sourceId)) : []),
            ...files.flatMap(file => file.evidence ?? [])
          ];
          delete manifest.readings;
          const used = db.prepare(
            'SELECT (SELECT COALESCE(SUM(length(sealed)),0) FROM manifests WHERE conversation<>?) + (SELECT COALESCE(SUM(length(sealed)),0) FROM files) AS bytes'
          ).get(conversation);
          const budget = Math.min(1024 * 1024, this.quotaBytes - Number(used?.bytes) - 28);
          if (entries.length) {
            manifest.readings = {version:1, entries:[]};
            let remaining = budget - Buffer.byteLength(JSON.stringify(manifest));
            for (const entry of entries.reverse()) {
              const size = Buffer.byteLength(JSON.stringify(entry)) + 1;
              if (size > remaining) continue;
              manifest.readings.entries.push(entry);
              remaining -= size;
            }
            if (manifest.readings.entries.length) manifest.readings.entries.reverse();
            else delete manifest.readings;
          }
          const plain = Buffer.from(JSON.stringify(manifest));
          try {
            if (plain.length > 1024 * 1024) throw new AttachmentError('ATTACHMENT_STORAGE_FULL');
            db.prepare('INSERT OR REPLACE INTO manifests VALUES (?,?)').run(
              conversation,
              seal(key, JSON.stringify([scope.profileId, conversation, 'manifest']), plain)
            );
          } finally {
            plain.fill(0);
          }
          const usage = db
            .prepare(
              'SELECT (SELECT COALESCE(SUM(length(sealed)),0) FROM manifests) + (SELECT COALESCE(SUM(length(sealed)),0) FROM files) AS used'
            )
            .get();
          if (
            Number(usage?.used) > this.quotaBytes ||
            manifest.files.reduce((total, f) => total + f.size, 0) > attachmentLimits.conversationBytes
          )
            throw new AttachmentError('ATTACHMENT_STORAGE_FULL');
          current();
          db.exec('COMMIT');
          return true;
        } catch (error) {
          if (db.isTransaction) db.exec('ROLLBACK');
          throw error;
        }
      })) ?? false
    );
  }

  async removeSource(scope: AttachmentScope, conversation: string, source: string): Promise<void> {
    if (!uuid.test(conversation) || !uuid.test(source))
      throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
    await this.use(scope, false, (db, key) => {
      db.exec('BEGIN IMMEDIATE');
      const manifest = this.manifest(db, key, scope.profileId, conversation);
      if (!manifest) return;
      if (manifest.owner !== scope.conversationOwnerId)
        throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
      this.prune(db, key, scope.profileId, manifest, [source]);
      db.exec('COMMIT');
    });
  }

  async discardTask(scope: Pick<AttachmentScope, 'profileId' | 'partition'>, taskId: string): Promise<void> {
    await this.use(scope, false, (db, key) => {
      db.exec('BEGIN IMMEDIATE');
      for (const row of db.prepare('SELECT conversation FROM manifests').all()) {
        const manifest = this.manifest(db, key, scope.profileId, String(row.conversation))!;
        const removed = manifest.tasks.find((task) => task.binding.taskId === taskId);
        if (!removed) continue;
        manifest.tasks = manifest.tasks.filter((task) => task !== removed);
        const unused = removed.binding.sourceIds.filter(
          (id) => !manifest.tasks.some((task) => task.binding.sourceIds.includes(id))
        );
        this.prune(db, key, scope.profileId, manifest, unused);
      }
      db.exec('COMMIT');
    });
  }

  private prune(
    db: DatabaseSync,
    key: Buffer,
    profile: string,
    manifest: AttachmentManifest,
    ids: string[]
  ): void {
    const conversation = manifest.conversationId;
    for (const id of ids)
      db.prepare('DELETE FROM files WHERE conversation=? AND source=?').run(conversation, id);
    manifest.files = manifest.files.filter((file) => !ids.includes(file.id));
    if (manifest.readings) manifest.readings.entries = manifest.readings.entries.filter(entry => !ids.includes(entry.sourceId));
    for (const task of manifest.tasks) {
      if (!task.binding.sourceIds.some((id) => ids.includes(id))) continue;
      task.binding.revision++;
      task.binding.sourceIds = task.binding.sourceIds.filter((id) => !ids.includes(id));
      task.binding.locations = task.binding.locations.filter((location) => !ids.includes(location.sourceId));
      task.confirmedFields = task.confirmedFields?.filter((field) => !ids.includes(field.sourceId));
    }
    manifest.tasks = manifest.tasks.filter((task) => task.binding.sourceIds.length);
    if (!manifest.files.length) db.prepare('DELETE FROM manifests WHERE conversation=?').run(conversation);
    else {
      const plain = Buffer.from(JSON.stringify(manifest));
      try {
        db.prepare('UPDATE manifests SET sealed=? WHERE conversation=?').run(
          seal(key, JSON.stringify([profile, conversation, 'manifest']), plain),
          conversation
        );
      } finally {
        plain.fill(0);
      }
    }
  }

  /** A closing conversation can be erased by its host-owned opaque ID even when the OS key is locked. */
  eraseConversation(scope: AttachmentScope, conversation: string): void {
    if (scope.partition !== 'persist:profile-' + scope.profileId) return;
    if (!isValidProfileId(scope.profileId) || !uuid.test(conversation))
      throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
    const path = join(this.directory(scope.profileId), 'attachments', 'sources.sqlite');
    if (!existsSync(path)) return;
    const db = new DatabaseSync(path, { timeout: 2000 });
    try {
      if (db.prepare('PRAGMA user_version').get()?.user_version !== 1)
        throw new AttachmentError('ATTACHMENT_VERSION_UNSUPPORTED');
      db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
      db.prepare('DELETE FROM files WHERE conversation=?').run(conversation);
      db.prepare('DELETE FROM manifests WHERE conversation=?').run(conversation);
      db.exec('COMMIT');
    } finally {
      db.close();
    }
  }

  async load(scope: Pick<AttachmentScope, 'partition' | 'profileId'>, conversation: string) {
    if (!uuid.test(conversation)) throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
    return this.use(scope, false, (db, key) => {
      db.exec('BEGIN');
      const manifest = this.manifest(db, key, scope.profileId, conversation);
      if (!manifest) return undefined;
      const files: AttachmentFile[] = [];
      try {
        for (const info of manifest.files) {
          const row = db
            .prepare('SELECT sealed FROM files WHERE conversation=? AND source=?')
            .get(conversation, info.id);
          if (!row) throw new AttachmentError('ATTACHMENT_COPY_CORRUPT');
          const data = unseal(
            key,
            JSON.stringify([scope.profileId, conversation, info.id]),
            row.sealed as Uint8Array
          );
          const evidence = manifest.readings?.version === 1
            ? manifest.readings.entries.filter(entry => entry.version === 1 && entry.sourceId === info.id) : [];
          files.push({ info, data, lifetime: new AbortController(), evidence });
          if (data.length !== info.size) throw new AttachmentError('ATTACHMENT_COPY_CORRUPT');
        }
        return { manifest, files };
      } catch (error) {
        for (const file of files) file.data.fill(0);
        throw error;
      }
    });
  }
}
