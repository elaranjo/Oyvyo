import { ChatAttachmentStore, attachmentConversationId } from '../attachments/store';
import { serializeSessionWindows } from '../session/session_serializer';
import { validateSerializableTab } from '../session/types';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile, readdir, mkdtemp, rm, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, it, vi } from 'vitest';
import { AttachmentVault, type KeyProtection } from '../attachments/vault';
import type { AttachmentFile } from '../attachments/store';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
const marker = 'SYNTHETIC_DOCUMENT_ALBA_742';
const makeFile = (): AttachmentFile => ({
  info: {
    id: randomUUID(),
    name: marker + '.txt',
    kind: 'text',
    mode: 'text',
    size: Buffer.byteLength(marker)
  },
  data: Buffer.from(marker),
  lifetime: new AbortController()
});
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'oyvyo-attachment-vault-'));
  dirs.push(root);
  const osKey = randomBytes(32);
  const protection: KeyProtection = {
    available: vi.fn(async () => true),
    wrap: async (s) => {
      const nonce = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', osKey, nonce);
      const body = Buffer.concat([cipher.update(s), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), body]);
    },
    unwrap: async (value) => {
      const cipher = createDecipheriv('aes-256-gcm', osKey, value.subarray(0, 12));
      cipher.setAuthTag(value.subarray(12, 28));
      return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString();
    }
  };
  const vault = new AttachmentVault(() => root, protection);
  const file = makeFile(),
    conversation = randomUUID();
  const scope = {
    profileId: 'test-profile',
    partition: 'persist:profile-test-profile',
    windowId: 'w',
    conversation: {}
  };
  const task = {
    binding: {
      version: 1 as const,
      conversationId: conversation,
      taskId: 'test-task',
      revision: 1,
      sourceIds: [file.info.id],
      locations: []
    },
    objective: marker,
    status: 'active' as const,
    stepCount: 2,
    fillOnly: true
  };
  return {
    root,
    vault,
    scope,
    file,
    conversation,
    task,
    protection,
    osKey,
    path: join(root, 'attachments', 'sources.sqlite')
  };
}

it('encrypts names, bytes and task state and enforces the storage budget atomically', async () => {
  const f = await setup();
  await f.vault.save(f.scope, f.conversation, [f.file], () => {}, f.task);
  for (const name of await readdir(join(f.root, 'attachments')))
    expect((await readFile(join(f.root, 'attachments', name))).includes(Buffer.from(marker))).toBe(false);
  const small = new AttachmentVault(() => f.root, f.protection, 1);
  await expect(small.save(f.scope, f.conversation, [makeFile()], () => {})).rejects.toThrow(
    'ATTACHMENT_STORAGE_FULL'
  );
  const restored = await f.vault.load(f.scope, f.conversation);
  expect(restored?.manifest.tasks).toEqual([f.task]);
  expect(restored?.files.map((file) => file.data.toString())).toEqual([marker]);
});

it('preserves the prior commit when the key is unavailable or a manifest write fails with a full disk', async () => {
  const f = await setup();
  vi.mocked(f.protection.available).mockResolvedValueOnce(false);
  await expect(f.vault.save(f.scope, f.conversation, [f.file], () => {})).rejects.toThrow(
    'ATTACHMENT_KEY_UNAVAILABLE'
  );
  expect(await readdir(f.root)).toEqual([]);
  await f.vault.save(f.scope, f.conversation, [f.file], () => {});
  const db = new DatabaseSync(f.path);
  db.exec(
    "CREATE TRIGGER full BEFORE INSERT ON manifests BEGIN SELECT RAISE(ROLLBACK,'database or disk is full'); END;"
  );
  db.close();
  await expect(f.vault.save(f.scope, f.conversation, [makeFile()], () => {})).rejects.toThrow('disk is full');
  const inspect = new DatabaseSync(f.path);
  expect(inspect.prepare('SELECT count(*) AS n FROM files').get()?.n).toBe(1);
  inspect.close();
  expect((await f.vault.load(f.scope, f.conversation))?.files[0].data.toString()).toBe(marker);
});

it('recovers the committed file and manifest after a writer exits during its transaction', async () => {
  const f = await setup();
  await f.vault.save(f.scope, f.conversation, [f.file], () => {}, f.task);
  const child = spawnSync(process.execPath, [
    '-e',
    `
    const db=new(require('node:sqlite').DatabaseSync)(process.argv[1]);
    db.exec('BEGIN IMMEDIATE');
    db.prepare('INSERT INTO files VALUES(?,?,?)').run(process.argv[2],'interrupted',require('node:crypto').randomBytes(128*1024));
    process.exit(17);
  `,
    f.path,
    f.conversation
  ]);
  expect(child.status, child.stderr.toString()).toBe(17);
  const cold = new AttachmentVault(() => f.root, f.protection);
  expect((await cold.load(f.scope, f.conversation))?.manifest.tasks).toEqual([f.task]);
  const db = new DatabaseSync(f.path);
  expect(db.prepare('SELECT count(*) AS n FROM files').get()?.n).toBe(1);
  db.close();
});

it('uses no protection backend or disk in a private partition', async () => {
  const f = await setup();
  expect(
    await f.vault.save({ ...f.scope, partition: 'private:test' }, f.conversation, [f.file], () => {})
  ).toBe(false);
  expect(f.protection.available).not.toHaveBeenCalled();
  expect(await readdir(f.root)).toEqual([]);
});

it('recovers a moved original through the opaque session reference and rejects a corrupt copy', async () => {
  const f = await setup();
  const original = join(f.root,'original.txt');
  await writeFile(original, marker + '\nPreviously unread value A813');
  const before = new ChatAttachmentStore();
  const selection = await before.select(f.scope, async () => [original], () => true);
  const id = selection.files[0].id, file = before.resolve(f.scope,id)!;
  const binding = before.bindTaskSources(f.scope,'work',[id]);
  const stored = {...f.task,binding,stepCount:3};
  await f.vault.save(f.scope,binding.conversationId,[file],()=>{},stored);
  before.markSaved(f.scope,binding.conversationId);
  const tab = {id:'tab',url:'https://example.org',title:'Form',reattachFiles:true,
    attachmentConversationId:before.savedConversation(f.scope.conversation)};
  const saved = serializeSessionWindows([{id:'w',tabs:[tab],activeTabIndex:0}])[0].tabs[0];
  expect(JSON.stringify(saved)).not.toContain(marker);
  expect(validateSerializableTab({...saved,attachmentConversationId:undefined})).toMatchObject({reattachFiles:true});
  await rename(original,original+'.moved');
  const cold = new ChatAttachmentStore(), scope={...f.scope,conversation:{}};
  const result = await f.vault.load(scope,saved.attachmentConversationId!);
  cold.restore(scope,result!.manifest,result!.files);
  expect(attachmentConversationId(scope.conversation)).toBe(binding.conversationId);
  expect(result!.manifest.tasks[0].stepCount).toBe(3);
  expect(cold.resolveTaskSource(scope,'work',id)?.data.toString()).toContain('Previously unread value A813');
  const db = new DatabaseSync(f.path);
  db.prepare('UPDATE files SET sealed=zeroblob(length(sealed))').run();
  db.close();
  await expect(f.vault.load(scope,binding.conversationId)).rejects.toThrow('ATTACHMENT_COPY_CORRUPT');
});

it('revokes one source after reopen and drops a discarded task only after its last shared source owner', async () => {
  const f=await setup(), second=makeFile();
  const a={...f.task,binding:{...f.task.binding,sourceIds:[f.file.info.id,second.info.id]}};
  const b={...f.task,binding:{...f.task.binding,taskId:'other-task'}};
  await f.vault.save(f.scope,f.conversation,[f.file,second],()=>{},a);
  await f.vault.save(f.scope,f.conversation,[f.file],()=>{},b);
  const cold=new AttachmentVault(()=>f.root,f.protection);
  await cold.discardTask(f.scope,a.binding.taskId);
  const saved=await cold.load(f.scope,f.conversation);
  expect(saved?.files.map(item=>item.info.id)).toEqual([f.file.info.id]);
  expect(saved?.manifest.tasks.map(item=>item.binding.taskId)).toEqual([b.binding.taskId]);
  await cold.removeSource(f.scope,f.conversation,f.file.info.id);
  expect(await cold.load(f.scope,f.conversation)).toBeUndefined();
});

it('cannot reopen normal files in a private partition and erases the closed conversation with a locked key', async () => {
  const f=await setup();
  await f.vault.save(f.scope,f.conversation,[f.file],()=>{},f.task);
  expect(await f.vault.load({...f.scope,partition:'private:test'},f.conversation)).toBeUndefined();
  vi.mocked(f.protection.available).mockResolvedValue(false);
  f.vault.eraseConversation(f.scope,f.conversation);
  vi.mocked(f.protection.available).mockResolvedValue(true);
  expect(await f.vault.load(f.scope,f.conversation)).toBeUndefined();
});

it('restores scoped readings after compaction, evicts them within quota, and accepts old manifests', async () => {
  const f = await setup();
  await f.vault.save(f.scope,f.conversation,[f.file],()=>{});
  const legacy = await f.vault.load(f.scope,f.conversation);
  expect(legacy?.manifest.readings).toBeUndefined();
  expect(legacy?.files[0].evidence).toEqual([]);
  const reading = {version:1 as const, sourceId:f.file.info.id,partDigest:'part',mode:'text' as const,
    partial:false,page:1,question:'Qual a data?',observation:'17/09/2030',quote:marker, facts:[]};
  f.file.evidence = [reading];
  await f.vault.save(f.scope,f.conversation,[f.file],()=>{},f.task);
  const cold = new AttachmentVault(()=>f.root,f.protection);
  const saved = (await cold.load(f.scope,f.conversation))!;
  expect(saved.files[0].evidence).toEqual([reading]);
  const owner = {...f.scope,conversation:[{text:'Resumo'}]};
  const store = new ChatAttachmentStore();
  store.restore(owner,saved.manifest,saved.files);
  expect(store.resolve(owner,f.file.info.id)?.evidence).toEqual([reading]);
  const tight = new AttachmentVault(()=>f.root,f.protection, Buffer.byteLength(JSON.stringify(legacy!.manifest))+
    Buffer.byteLength(JSON.stringify(f.task))+f.file.data.length+80);
  await tight.save(f.scope,f.conversation,[f.file],()=>{},f.task);
  expect((await cold.load(f.scope,f.conversation))?.files[0]).toMatchObject({data:f.file.data,evidence:[]});
  f.file.lifetime.abort();
  await expect(cold.save(f.scope,f.conversation,[f.file],()=>{})).rejects.toThrow('ATTACHMENT_UNAVAILABLE');
  await cold.removeSource(f.scope,f.conversation,f.file.info.id);
  expect(await cold.load(f.scope,f.conversation)).toBeUndefined();
});
