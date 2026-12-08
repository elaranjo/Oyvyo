import { safeStorage } from 'electron';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { AttachmentVault, type StoredAttachmentTask } from '../attachments/vault';
import { attachmentConversationId, chatAttachments } from '../attachments/store';
import type { AttachmentAccess } from '../attachments/access';
import { isProtectedCredentialStorageBackend } from './settings';

export const attachmentVault = new AttachmentVault(
  (id) => new ProfileStorageFactory().getProfileDirectory(id),
  {
    available: async () =>
      (await safeStorage.isAsyncEncryptionAvailable()) &&
      (process.platform !== 'linux' ||
        isProtectedCredentialStorageBackend(process.platform, safeStorage.getSelectedStorageBackend())),
    wrap: (value) => safeStorage.encryptStringAsync(value),
    unwrap: async (wrapped) => (await safeStorage.decryptStringAsync(wrapped)).result
  }
);

export async function saveAttachmentContext(
  access: AttachmentAccess,
  task?: StoredAttachmentTask
): Promise<string | undefined> {
  try {
    const id = attachmentConversationId(access.scope.conversation);
    const saved = await attachmentVault.save(
      access.scope,
      id,
      access.uses.map((use) => use.file),
      access.check,
      task
    );
    if (saved) chatAttachments.markSaved(access.scope, id);
  } catch (error) {
    access.check();
    const full =
      error instanceof Error &&
      /ATTACHMENT_STORAGE_FULL|SQLITE_FULL|disk is full|ENOSPC/i.test(error.message);
    return (
      (full
        ? 'Faltou espaço para salvar os anexos.'
        : 'Não foi possível salvar a cópia protegida dos anexos.') +
      ' Eles estão disponíveis nesta sessão. Ao reabrir o Oyvyo, será preciso anexá-los novamente.'
    );
  }
}
