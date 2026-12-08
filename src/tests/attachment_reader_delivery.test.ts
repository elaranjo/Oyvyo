import { expect, it, vi } from 'vitest';
import { resolveAttachmentTurn } from '../attachments/turn';
import { authorizeAttachmentUse } from '../attachments/access';
import type { AttachmentCapability, AttachmentDestination, AttachmentPart } from '../attachments/contracts';
import type { AttachmentFile, ChatAttachmentStore } from '../attachments/store';
import { providerModelFingerprint } from '../core/rust_sidecar_client';
vi.mock('../core/agent_pdf', () => ({
  prepareAttachmentPng: vi.fn(async () => 'private-pixels')
}));
it.each([true, false])(
  'keeps pixels and quoted findings scoped to the approved recipients (%s)',
  async (approve) => {
    const dest: AttachmentDestination = {
      provider: 'ollama',
      model: 'controller-text',
      endpoint: 'http://127.0.0.1:12345',
      profile_id: 'p',
      revision: '1'
    };
    const files: AttachmentFile[] = ['png', 'text'].map((kind, i) => ({
      info: {
        id: 'id' + i,
        kind: kind as 'png' | 'text',
        mode: i ? 'text' : 'visual',
        name: 'source' + i,
        size: 12
      },
      data: Buffer.from('private-text'),
      lifetime: new AbortController()
    }));
    const access = await authorizeAttachmentUse({
      scope: { profileId: 'p', windowId: 'w', partition: 'p', conversation: [] },
      ids: files.map((f) => f.info.id),
      question: 'Compare as fontes',
      store: {
        resolve: (_s: unknown, id: string) => files.find((f) => f.info.id === id)
      } as ChatAttachmentStore,
      destination: dest,
      current: () => true,
      configSignal: new AbortController().signal,
      modeFor: (f) => f.info.mode,
      confirm: async (d) => d.destination.includes('controller-text') || approve
    });
    const calls: { model: string; part: AttachmentPart }[] = [];
    const planWithProvider = vi.fn(
      async (_provider: string, model: string, messages: { role: string; content: string }[]) => {
        expect(model).toBe('controller-text');
        expect(JSON.stringify(messages)).not.toContain('private-pixels');
        const payload = JSON.parse(messages[1].content);
        if (payload.findings) {
          expect(payload.findings[0].answer).toBe('visual-result');
          return JSON.stringify({ answer: 'combined', citations: [1, 2] });
        }
        return JSON.stringify({
          browser: false,
          fill_only: false,
          preferred_file: null,
          fields: [],
          reads: files.map(() => ({ visual: false, pages: [], visual_pages: [] }))
        });
      }
    );
    const client = {
      planWithProvider,
      listProviderModels: async () => ['alternate'],
      getAttachmentCapability: () => undefined,
      probeAttachmentCapability: async (d: AttachmentDestination, mode: AttachmentCapability['mode']) => {
        const verified = d.model === 'alternate' || mode === 'text';
        return {
          mode,
          profile_id: d.profile_id,
          revision: d.revision,
          state: verified ? 'verified' : 'unknown',
          proof_id: verified ? 'proof' : null,
          reason: verified ? 'synthetic_probe_matched' : 'probe_inconclusive',
          expires_at_ms: Date.now() + 60_000,
          fingerprint: providerModelFingerprint(d.provider, d.model, d.endpoint)
        } as AttachmentCapability;
      },
      readAttachmentPart: vi.fn(
        async (
          d: AttachmentDestination,
          _cap: unknown,
          _question: string,
          part: AttachmentPart,
          grant: { destination: AttachmentDestination }
        ) => {
          expect(grant.destination).toEqual(d);
          calls.push({ model: d.model, part });
          return JSON.stringify({
            status: 'found',
            answer: part.png ? 'visual-result' : 'text-result',
            quote: part.text ?? '',
            facts: []
          });
        }
      )
    };
    const pending = resolveAttachmentTurn(client, access, access.signal);
    if (approve) {
      expect((await pending).answer).toContain('combined');
      expect(calls.map((c) => [c.model, c.part.png ?? c.part.text])).toEqual([
        ['alternate', 'private-pixels'],
        ['controller-text', 'private-text']
      ]);
    } else {
      await expect(pending).rejects.toThrow('ATTACHMENT_ACCESS_DECLINED');
      expect(calls).toHaveLength(0);
      expect(planWithProvider).toHaveBeenCalledTimes(1);
    }
    expect(dest.model).toBe('controller-text');
  }
);
