import type { InteractionWaitProgress } from '../agents/task_contracts';
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export function parseInteractionWaitProgress(value: unknown): InteractionWaitProgress | undefined {
  if (!record(value) || value.type !== 'interactionWait' || typeof value.waiting !== 'boolean' ||
      (value.reason !== 'task_tab_inactive' && value.reason !== 'native_input_active' && value.reason !== 'document_unavailable') ||
      typeof value.taskId !== 'string' || !value.taskId || value.taskId.length > 128 ||
      !Number.isSafeInteger(value.objectiveRevision) || Number(value.objectiveRevision) < 1 ||
      !Number.isSafeInteger(value.generation) || Number(value.generation) < 0) return undefined;
  return { type: 'interactionWait', waiting: value.waiting, reason: value.reason as InteractionWaitProgress['reason'],
    taskId: value.taskId, objectiveRevision: Number(value.objectiveRevision), generation: Number(value.generation) };
}
export function reduceInteractionWait(current: InteractionWaitProgress | null, envelope: unknown): InteractionWaitProgress | null {
  if (!record(envelope)) return current;
  if (envelope.busy === false) return null;
  if (envelope.busy !== true) return current;
  const event = parseInteractionWaitProgress(envelope.progress);
  if (!event) return current;
  if (current?.taskId === event.taskId && (event.objectiveRevision < current.objectiveRevision ||
      (event.objectiveRevision === current.objectiveRevision && event.generation < current.generation))) return current;
  if (!event.waiting) return current?.taskId === event.taskId ? null : current;
  return event;
}

/** Subscribe before reading; a late snapshot must never overwrite a live event. */
export function observeAgentStatus(source: {
  subscribe: (receive: (status: unknown) => void) => (() => void) | undefined;
  read: () => Promise<unknown>;
}, receive: (status: unknown) => void): () => void {
  let disposed = false;
  let liveEventReceived = false;
  const unsubscribe = source.subscribe(status => {
    if (disposed) return;
    liveEventReceived = true;
    receive(status);
  });
  void Promise.resolve().then(() => source.read()).then(status => {
    if (!disposed && !liveEventReceived) receive(status);
  }).catch(() => {});
  return () => { disposed = true; unsubscribe?.(); };
}
