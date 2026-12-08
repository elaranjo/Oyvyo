import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { providerModelFingerprint } from '../core/rust_sidecar_client';
import { routeAttachment } from '../attachments/route';
import { ChatAttachmentStore } from '../attachments/store';

describe('conversation attachment snapshots', () => {
  let root: string;
  const scope = {
    windowId: 'window-1',
    profileId: 'personal',
    partition: 'private:personal',
    conversation: []
  };
  let store: ChatAttachmentStore;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'oyvyo-attachment-'));
    store = new ChatAttachmentStore();
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('keeps distinct snapshots of namesakes, scoped to the original conversation', async () => {
    await mkdir(join(root, 'second'));
    const first = join(root, 'registro.txt');
    const second = join(root, 'second', 'registro.txt');
    await writeFile(first, 'alpha');
    await writeFile(second, 'beta');
    const selection = await store.select(
      scope,
      async () => [first, second],
      () => true
    );
    const [a, b] = selection.files;
    expect(selection.errors).toEqual([]);
    expect(a.name).toBe(b.name);
    expect(a.id).not.toBe(b.id);
    expect(JSON.stringify(selection)).not.toContain(root);
    await writeFile(first, 'changed');
    expect(store.resolve(scope, a.id)?.data.toString()).toBe('alpha');
    expect(store.resolve(scope, b.id)?.data.toString()).toBe('beta');
    for (const foreign of [
      { windowId: 'window-2' },
      { profileId: 'work' },
      { partition: 'persist:personal' },
      { conversation: [] }
    ]) {
      expect(store.resolve({ ...scope, ...foreign }, a.id)).toBeUndefined();
      expect(store.remove({ ...scope, ...foreign }, a.id)).toBe(false);
    }
    const retained = store.resolve(scope, a.id)!;
    expect(store.remove(scope, a.id)).toBe(true);
    expect(retained.lifetime.signal.aborted).toBe(true);
    expect(retained.data.every((byte) => byte === 0)).toBe(true);
    expect(store.list(scope)).toEqual([b]);
  });

  it('keeps task sources and original locators through chat compaction with namesake files', async () => {
    const conversation = [{ text: 'primeiro turno' }];
    const owner = { ...scope, conversation };
    await mkdir(join(root, 'outro'));
    const first = join(root, 'ficha.txt');
    const second = join(root, 'outro', 'ficha.txt');
    await writeFile(first, 'Prazo: julho. Detalhe ainda não lido: lote AB-27.');
    await writeFile(second, 'Prazo: março. Lote XY-81.');
    const {
      files: [a, b]
    } = await store.select(
      owner,
      async () => [first, second],
      () => true
    );
    const early = store.bindTaskSources(
      owner,
      't1',
      [a.id],
      [{ sourceId: a.id, mode: 'text', partial: true }]
    );
    store.bindTaskSources(owner, 't2', [b.id]);
    conversation.splice(0, conversation.length, { text: 'resumo sem valores' });
    expect(store.taskSources(owner, 't1')).toEqual(early);
    const restoredFile = store.resolveTaskSource(owner, 't1', a.id)!;
    const destination = {
      provider: 'ollama' as const,
      model: 'fixture',
      profile_id: owner.profileId,
      revision: '1'
    };
    const route = await routeAttachment(
      restoredFile,
      'text',
      [
        {
          ...destination,
          mode: 'text',
          state: 'verified',
          proof_id: 'a'.repeat(64),
          expires_at_ms: Date.now() + 60_000,
          reason: 'synthetic_probe_matched',
          fingerprint: providerModelFingerprint('ollama', 'fixture')
        }
      ],
      { destination, question: 'Qual é o lote?', signal: new AbortController().signal }
    );
    const evidence = [];
    for await (const part of route.parts) evidence.push(part);
    expect(evidence).toEqual([{ source_id: a.id, text: expect.stringContaining('AB-27') }]);
    expect(store.resolveTaskSource(owner, 't1', b.id)).toBeUndefined();
    expect(store.resolveTaskSource({ ...owner, profileId: 'outro' }, 't2', b.id)).toBeUndefined();
    expect(store.resolveTaskSource({ ...owner, conversation: [] }, 't2', b.id)).toBeUndefined();
    const duplicate = store.bindTaskSources(owner, 't1', [a.id]);
    expect(duplicate.revision).toBe(early.revision);
    duplicate.sourceIds.length = 0;
    expect(store.remove(owner, a.id)).toBe(true);
    expect(store.taskSources(owner, 't1')).toMatchObject({
      revision: early.revision + 1,
      sourceIds: [],
      locations: []
    });
    expect(store.resolveTaskSource(owner, 't2', b.id)?.data.toString()).toContain('XY-81');
  });

  it('does not retain anything on native dialog cancellation or conversation change', async () => {
    expect(
      await store.select(
        scope,
        async () => [],
        () => true
      )
    ).toEqual({ files: [], errors: [] });
    const file = join(root, 'ficha.txt');
    await writeFile(file, 'one');
    let checks = 0;
    await expect(
      store.select(
        scope,
        async () => [file],
        () => ++checks === 1
      )
    ).rejects.toThrow('CONVERSATION_CHANGED');
    expect(store.list(scope)).toEqual([]);
  });
});

describe('attachment admission limits', () => {
  it('applies per-file, count and aggregate budgets at admission', async () => {
    const root = await mkdtemp(join(tmpdir(), 'oyvyo-budget-'));
    try {
      const { attachmentLimits: limits } = await import('../attachments/limits.js');
      const store = new ChatAttachmentStore();
      const scope = { profileId: 'p', partition: 'p', windowId: 'w', conversation: [] };
      const paths = [0, 1, 2, 3].map((i) => join(root, i + '.txt'));
      for (const [index, size] of [
        limits.fileBytes - 1,
        limits.fileBytes,
        2,
        limits.fileBytes + 1
      ].entries()) {
        await writeFile(paths[index], Buffer.alloc(size, 0x61));
      }
      const result = await store.select(
        scope,
        async () => paths,
        () => true
      );
      expect(result.files.map((f) => f.size)).toEqual([limits.fileBytes - 1, limits.fileBytes]);
      expect(result.errors.map((e) => e.reason)).toEqual(['ATTACHMENT_BUDGET_EXCEEDED', 'FILE_TOO_LARGE']);
      const many = new ChatAttachmentStore();
      await expect(
        many.select(
          scope,
          async () => Array(limits.count + 1).fill(paths[2]),
          () => true
        )
      ).rejects.toThrow('TOO_MANY_ATTACHMENTS');
      expect(
        (
          await many.select(
            scope,
            async () => Array(limits.count).fill(paths[2]),
            () => true
          )
        ).files
      ).toHaveLength(limits.count);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
