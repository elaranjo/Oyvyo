import type { RustSidecarClient } from '../core/rust_sidecar_client';
import type { AttachmentAccess, AttachmentUse } from './access';
import type { AttachmentCapability, AttachmentDestination } from './contracts';
import { AttachmentError } from './limits';
import { routeAttachment } from './route';

export type AttachmentClient = Pick<
  RustSidecarClient,
  'probeAttachmentCapability' | 'getAttachmentCapability' | 'readAttachmentPart'
>;

export function capabilityFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/401|403|authenticat|API key|credentials/i.test(message)) return 'PROVIDER_AUTHENTICATION';
  if (/timeout|timed out/i.test(message)) return 'PROVIDER_TIMEOUT';
  if (/expired|cancel|interrupted/i.test(message)) return 'ATTACHMENT_ACCESS_EXPIRED';
  return 'CAPABILITY_UNAVAILABLE';
}

export async function effectiveAttachmentCapability(
  client: AttachmentClient,
  destination: AttachmentDestination,
  mode: AttachmentUse['mode'],
  signal: AbortSignal,
  current: () => void
): Promise<AttachmentCapability> {
  signal.throwIfAborted();
  current();
  const cached = client.getAttachmentCapability(destination, mode);
  let cap: AttachmentCapability;
  try {
    cap = cached ?? (await client.probeAttachmentCapability(destination, mode, signal));
  } catch (error) {
    throw new AttachmentError(capabilityFailure(error));
  }
  signal.throwIfAborted();
  current();
  return cap;
}

export async function* readAuthorizedAttachment(
  client: AttachmentClient,
  access: AttachmentAccess,
  use: AttachmentUse,
  turn: AbortSignal,
  pages?: number[],
  earlierQuestions: string[] = [],
  fields: string[] = []
) {
  const signal = AbortSignal.any([turn, access.signal]);
  const proof = () =>
    effectiveAttachmentCapability(client, access.destination, use.mode, signal, access.check);
  const route = await routeAttachment(use.file, use.mode, [await proof()], {
    destination: access.destination,
    signal,
    pages,
    question: [access.question, ...earlierQuestions].join(' ')
  });
  for await (const item of route.parts) {
    const part = {
      ...item,
      ...(fields.length ? { requested_fields: fields } : {}),
      ...(earlierQuestions.length
        ? { previous_questions: earlierQuestions.slice(-3).map((q) => q.slice(0, 1024)) }
        : {})
    };
    const cap = await proof();
    const grant = access.grantFor(part.source_id, use.mode);
    const text = await client.readAttachmentPart(
      access.destination,
      cap,
      access.question,
      part,
      grant,
      signal
    );
    signal.throwIfAborted();
    access.check();
    yield {
      text,
      sourceText: part.text,
      sourceId: part.source_id,
      page: part.page,
      coverage: route.coverage
    };
  }
}
