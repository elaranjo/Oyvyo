import { it, expect } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChatAttachmentStore } from '../attachments/store';
import { bindAttachmentReply, attachmentReplies } from '../attachments/replies';
import { serializeSessionWindows } from '../session/session_serializer';
import type { ChatMessage } from '../main/tabs';
it.each(['persist:profile-one', 'private:one'])(
  'does not recover selected files or derived replies in %s',
  async (partition) => {
    const dir = await mkdtemp(join(tmpdir(), 'oyvyo-privacy-'));
    try {
      const marker = 'SYNTHETIC_ONLY_44';
      const path = join(dir, marker + '.txt');
      await writeFile(path, marker);
      const scope = { profileId: 'one', windowId: 'w', partition, conversation: [] as ChatMessage[] };
      const store = new ChatAttachmentStore();
      const { files } = await store.select(
        scope,
        async () => [path],
        () => true
      );
      const file = store.resolve(scope, files[0].id)!;
      const reply: ChatMessage = { id: 'reply', role: 'assistant', text: marker, thinking: marker };
      scope.conversation.push(reply);
      bindAttachmentReply(reply, [file.lifetime.signal], 'Reanexar');
      expect(scope.conversation.filter((m) => !attachmentReplies.has(m))).toEqual([]);
      const tab = {
        id: 'tab',
        url: 'https://example.org/',
        title: 'Page',
        messages: scope.conversation,
        reattachFiles: store.hasFiles(scope.conversation)
      };
      const snapshot = serializeSessionWindows([{ id: 'w', tabs: [tab], activeTabIndex: 0, partition }]);
      expect(JSON.stringify(snapshot)).not.toContain(marker);
      if (partition.startsWith('private')) expect(snapshot).toEqual([]);
      else expect(snapshot[0].tabs[0].reattachFiles).toBe(true);
      store.dispose(scope.conversation);
      expect(file.data.every((b) => b === 0)).toBe(true);
      expect(JSON.stringify(reply)).not.toContain(marker);
      expect(new ChatAttachmentStore().resolve(scope, files[0].id)).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
);
