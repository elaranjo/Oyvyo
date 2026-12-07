import { createHash, randomUUID } from 'node:crypto';
import type { AttachmentDestination, AttachmentEgressGrant } from './contracts';
import type { AttachmentFile, AttachmentScope, ChatAttachmentStore } from './store';
import { AttachmentError } from './limits';

export interface AttachmentUse {
  file: AttachmentFile;
  mode: 'text' | 'visual';
}
const conversationIds = new WeakMap<object, string>();
export const ATTACHMENT_USE_MS = 10 * 60 * 1000;

export interface AttachmentAccess {
  readonly uses: readonly AttachmentUse[];
  readonly destination: AttachmentDestination;
  readonly signal: AbortSignal;
  readonly question: string;
  grantFor(sourceId: string, mode: AttachmentUse['mode']): AttachmentEgressGrant;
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
    uses: { name: string; mode: string }[];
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
  let conversationId = conversationIds.get(scope.conversation);
  if (!conversationId) {
    conversationId = randomUUID();
    conversationIds.set(scope.conversation, conversationId);
  }
  const purpose = createHash('sha256').update(question).digest('hex');
  return {
    destination,
    uses,
    question,
    signal,
    check,
    close: () => session.abort(),
    grantFor(sourceId, mode) {
      check();
      if (!uses.some((use) => use.file.info.id === sourceId && use.mode === mode))
        throw new AttachmentError('ATTACHMENT_SCOPE_MISMATCH');
      return {
        source_id: sourceId,
        mode,
        destination,
        purpose_sha256: purpose,
        window_id: scope.windowId,
        conversation_id: conversationId,
        expires_at_ms: expires
      };
    }
  };
}
