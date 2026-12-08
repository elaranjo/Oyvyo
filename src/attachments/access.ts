import { createHash } from 'node:crypto';
import type { AttachmentDestination, AttachmentEgressGrant } from './contracts';
import {
  attachmentConversationId,
  type AttachmentFile,
  type AttachmentScope,
  type ChatAttachmentStore
} from './store';
import { AttachmentError } from './limits';

export interface AttachmentUse {
  file: AttachmentFile;
  mode: 'text' | 'visual';
}

export const ATTACHMENT_USE_MS = 10 * 60 * 1000;

type TransferMode = AttachmentUse['mode'] | 'derived';

export interface AttachmentAccess {
  readonly unavailableFiles?: boolean;
  report?: (progress: import('./contracts').AttachmentProgress) => void;
  readonly scope: AttachmentScope;
  readonly uses: readonly AttachmentUse[];
  readonly destination: AttachmentDestination;
  readonly signal: AbortSignal;
  readonly question: string;
  authorizeTransfer(ids: string[], mode: TransferMode, destination: AttachmentDestination): Promise<void>;
  assertTransfer(ids: string[], mode: TransferMode, destination: AttachmentDestination): void;
  grantFor(
    sourceId: string,
    mode: AttachmentUse['mode'],
    destination?: AttachmentDestination
  ): AttachmentEgressGrant;
  check(): void;
  close(): void;
}

export function attachmentDestinationLabel(dest: AttachmentDestination): string {
  const endpoint = dest.provider === 'ollama' ? dest.endpoint || 'http://localhost:11434' : dest.provider;
  return (
    dest.model +
    ' · ' +
    endpoint +
    (dest.provider === 'ollama'
      ? ' (local de processamento não verificado, pode executar na nuvem)'
      : ' (processamento remoto)')
  );
}

export async function authorizeAttachmentUse(options: {
  scope: AttachmentScope;
  unavailableFiles?: boolean;
  report?: AttachmentAccess['report'];
  store: ChatAttachmentStore;
  ids: string[];
  question: string;
  destination: AttachmentDestination;
  current: () => boolean;
  configSignal: AbortSignal;
  modeFor: (file: AttachmentFile) => 'text' | 'visual';
  confirm: (details: {
    destination: string;
    question: string;
    uses: { name: string; mode: TransferMode }[];
  }) => Promise<boolean>;
}): Promise<AttachmentAccess> {
  const { store, scope, question } = options;
  if (
    !question.trim() ||
    Buffer.byteLength(question) > 8192 ||
    !options.ids.length ||
    new Set(options.ids).size !== options.ids.length ||
    options.destination.profile_id !== scope.profileId
  ) {
    throw new AttachmentError('INVALID_ATTACHMENT_REQUEST');
  }
  const uses = options.ids.map((id) => {
    const file = store.resolve(scope, id);
    if (!file) throw new AttachmentError('ATTACHMENT_UNAVAILABLE');
    return { file, mode: options.modeFor(file) };
  });
  const destination = Object.freeze({ ...options.destination });
  const session = new AbortController();
  const signal = AbortSignal.any([
    session.signal,
    options.configSignal,
    AbortSignal.timeout(ATTACHMENT_USE_MS),
    ...uses.map((use) => use.file.lifetime.signal)
  ]);
  const expires = Date.now() + ATTACHMENT_USE_MS;
  const check = () => {
    if (
      signal.aborted ||
      !options.current() ||
      expires <= Date.now() ||
      uses.some((use) => store.resolve(scope, use.file.info.id) !== use.file)
    ) {
      session.abort();
      throw new AttachmentError('ATTACHMENT_ACCESS_EXPIRED');
    }
  };
  check();
  if (
    !(await options.confirm({
      destination: attachmentDestinationLabel(destination),
      question,
      uses: uses.map(({ file, mode }) => ({ name: file.info.name, mode }))
    }))
  ) {
    session.abort();
    throw new AttachmentError('ATTACHMENT_ACCESS_DECLINED');
  }
  check();
  const conversationId = attachmentConversationId(scope.conversation);
  const purpose = createHash('sha256').update(question).digest('hex');
  const key = (id: string, mode: TransferMode, dest: AttachmentDestination) =>
    JSON.stringify([id, mode, dest.model]);
  const grants = new Set(
    uses.flatMap((use) => [
      key(use.file.info.id, use.mode, destination),
      key(use.file.info.id, 'derived', destination)
    ])
  );
  function checkScope(ids: string[], dest: AttachmentDestination) {
    check();
    if (
      dest.provider !== destination.provider ||
      dest.endpoint !== destination.endpoint ||
      dest.profile_id !== destination.profile_id ||
      dest.revision !== destination.revision ||
      !dest.model.trim() ||
      !ids.length ||
      ids.some((id) => !uses.some((use) => use.file.info.id === id))
    ) {
      throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
    }
  }
  function assertTransfer(ids: string[], mode: TransferMode, dest: AttachmentDestination) {
    checkScope(ids, dest);
    if (ids.some((id) => !grants.has(key(id, mode, dest))))
      throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
  }
  return {
    scope, unavailableFiles:options.unavailableFiles, report:options.report,
    destination,
    uses,
    question,
    signal,
    check,
    assertTransfer,
    async authorizeTransfer(ids, mode, dest) {
      checkScope(ids, dest);
      const missing = uses.filter(
        (use) => ids.includes(use.file.info.id) && !grants.has(key(use.file.info.id, mode, dest))
      );
      if (!missing.length) return;
      const approved = await options.confirm({
        destination: attachmentDestinationLabel(dest),
        question,
        uses: missing.map((use) => ({ name: use.file.info.name, mode }))
      });
      checkScope(ids, dest);
      if (!approved) {
        session.abort();
        throw new AttachmentError('ATTACHMENT_ACCESS_DECLINED');
      }
      for (const use of missing) grants.add(key(use.file.info.id, mode, dest));
    },
    close: () => session.abort(),
    grantFor(sourceId, mode, dest = destination) {
      assertTransfer([sourceId], mode, dest);
      return {
        source_id: sourceId,
        mode,
        destination: { ...dest },
        purpose_sha256: purpose,
        window_id: scope.windowId,
        conversation_id: conversationId,
        expires_at_ms: expires
      };
    }
  };
}
