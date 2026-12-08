import { createHash } from 'node:crypto';
import { awaitModelPreparation } from '../ai/model_abort';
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
  if (
    (error instanceof Error && error.name === 'TimeoutError') ||
    /timeout|timed out|deadline exceeded/i.test(message)
  )
    return 'PROVIDER_TIMEOUT';
  if (
    /HTTP (400|404|415|422)\b.*\bcode=(model_not_found|unsupported_modality|unsupported_image_input)\b/i.test(
      message
    )
  )
    return 'MODEL_REPRESENTATION_UNAVAILABLE';
  if (/expired|cancel|interrupted/i.test(message)) return 'ATTACHMENT_ACCESS_EXPIRED';
  return 'CAPABILITY_UNAVAILABLE';
}

interface PendingProbe {
  controller: AbortController;
  promise: Promise<AttachmentCapability>;
  waiters: number;
}
const probes = new WeakMap<AttachmentClient, Map<string, PendingProbe>>();

export async function effectiveAttachmentCapability(
  client: AttachmentClient,
  destination: AttachmentDestination,
  mode: AttachmentUse['mode'],
  signal: AbortSignal,
  current: () => void,
  timeoutMs = 15_000
): Promise<AttachmentCapability> {
  signal.throwIfAborted();
  current();
  const cached = client.getAttachmentCapability(destination, mode);
  if (cached && cached.expires_at_ms > Date.now() + 1000) return cached;
  const key = JSON.stringify([
    destination.provider,
    destination.endpoint,
    destination.model,
    destination.profile_id,
    destination.revision,
    mode
  ]);
  const pending = probes.get(client) ?? new Map<string, PendingProbe>();
  probes.set(client, pending);
  let probe = pending.get(key);
  if (!probe) {
    const controller = new AbortController();
    const promise = client.probeAttachmentCapability(destination, mode, controller.signal, timeoutMs);
    probe = { controller, promise, waiters: 0 };
    pending.set(key, probe);
  }
  probe.waiters++;
  try {
    const cap = await awaitModelPreparation(probe.promise, signal);
    signal.throwIfAborted();
    current();
    return cap;
  } catch (error) {
    throw new AttachmentError(capabilityFailure(error));
  } finally {
    if (--probe.waiters === 0) {
      pending.delete(key);
      probe.controller.abort();
    }
  }
}

export async function* readAuthorizedAttachment(
  client: AttachmentClient,
  access: AttachmentAccess,
  use: AttachmentUse,
  turn: AbortSignal,
  pages?: number[],
  earlierQuestions: string[] = [],
  fields: string[] = [],
  destination = access.destination,
  incremental = false
) {
  const signal = AbortSignal.any([turn, access.signal]);
  const proof = () => effectiveAttachmentCapability(client, destination, use.mode, signal, access.check);
  const route = await routeAttachment(use.file, use.mode, [await proof()], {
    destination,
    signal,
    pages,
    incremental,
    question: incremental ? access.question : [access.question, ...earlierQuestions].join(' ')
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
    const grant = access.grantFor(part.source_id, use.mode, destination);
    const text = await client.readAttachmentPart(destination, cap, access.question, part, grant, signal);
    signal.throwIfAborted();
    access.check();
    yield {
      text,
      partDigest: createHash('sha256').update(part.text ?? part.png!).digest('hex'),
      sourceText: part.text,
      sourceId: part.source_id,
      page: part.page,
      coverage: route.coverage
    };
  }
}
