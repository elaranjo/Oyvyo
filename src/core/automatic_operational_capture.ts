import type { RustSidecarClient } from './rust_sidecar_client';
import { isCheckpointStorage, type CheckpointStorage, type CommittedCheckpoint } from './operational_checkpoint';
import type { AgentPrivateInputs } from '../security/agent_private_input';
import { safeAgentFailureDiagnosticCode } from '../security/agent_failure';

export interface OperationalCaptureOwner { taskId: string; profileId: string; tabId: string; phase: 'capture' | 'dispatch' }
export class OperationalCaptureError extends Error {
  constructor(readonly checkpointPhase?: string, readonly reasonCode = 'operation_failed') {
    super('Não foi possível confirmar o salvamento do checkpoint operacional.');
    this.name = 'OperationalCaptureError';
  }
}
// Lifecycle and tab transfer are captured explicitly, after host ownership and
// the live private registry have been bound to the accepted destination.
const MUTATIONS = new Set<keyof RustSidecarClient>([
  'observeTask', 'nextTaskAction', 'setTaskStrategy', 'updateTaskObjective', 'pauseTask', 'recordTaskIntervention',
  'resolveTaskActionPermission', 'recordTaskActionResult', 'assessTaskEffect', 'assessTaskCompletion',
  'beginNativeToolAction', 'recordTerminalWindowClose', 'assessTerminalWindowClose', 'discardTaskAction',
]);

export function automaticOperationalCapture(raw: RustSidecarClient, options: {
  storage: CheckpointStorage;
  inputs: AgentPrivateInputs;
  scope: () => { taskId: string; profileId: string; tabId: string };
  isCurrent: (owner: OperationalCaptureOwner) => boolean;
  isCancelled: () => boolean;
  onCommitted?: (phase: string, receipt: CommittedCheckpoint) => void;
  onFailure?: (phase: string, reasonCode: string) => void;
}) {
  const storage = structuredClone(options.storage);
  if (!isCheckpointStorage(storage) || typeof options.isCurrent !== 'function' ||
      !['agent.task-storage.v1', 'agent.checkpoint-write.v1', 'agent.checkpoint-dispatch.v1', 'agent.operational-capture.v1', 'agent.checkpoint-planning-budget.v1', 'agent.checkpoint-planning-progress.v1', 'agent.operation-ack.v1'].every(cap => raw.status.capabilities.includes(cap))) {
    throw new OperationalCaptureError();
  }
  let admitted = false, closed = false, failure: OperationalCaptureError | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  let queued = 0;
  const healthy = () => { if (closed || failure || options.isCancelled()) throw failure ?? new OperationalCaptureError(); };
  const write = (phase: string, actionId?: string, additionalGuard: () => boolean = () => true): Promise<CommittedCheckpoint> => {
    healthy();
    if (!admitted || queued >= 4) { failure = new OperationalCaptureError(); return Promise.reject(failure); }
    const owner = { ...options.scope(), phase: actionId === undefined ? 'capture' as const : 'dispatch' as const };
    queued++;
    const pending = tail.then(async () => {
      healthy();
      const current = () => {
        const scope = options.scope();
        return !closed && !failure && !options.isCancelled() && owner.profileId === storage.profile_id &&
          scope.taskId === owner.taskId && scope.profileId === owner.profileId && scope.tabId === owner.tabId &&
          options.isCurrent({ ...owner }) === true && additionalGuard() === true;
      };
      if (!current()) throw new OperationalCaptureError();
      const minimize = options.inputs.checkpointMinimizer(owner);
      const receipt = await raw.writeTaskCheckpoint(owner.taskId, storage, minimize, { isCurrent: current, ...(actionId !== undefined ? { dispatchActionId: actionId } : {}) });
      if (!current()) throw new OperationalCaptureError();
      options.onCommitted?.(phase, receipt);
      return receipt;
    }).catch(error => {
      if (!failure) {
        const reasonCode = safeAgentFailureDiagnosticCode(error);
        failure = new OperationalCaptureError(phase, reasonCode);
        try { options.onFailure?.(phase, reasonCode); } catch { /* Diagnostics cannot change task safety. */ }
      }
      throw failure;
    }).finally(() => { queued--; });
    // The queue retains no raw source texts. A failed write poisons subsequent
    // mutations; a catch inside model recovery cannot silently skip durability.
    tail = pending.catch(() => undefined);
    return pending;
  };
  const sidecar = new Proxy(raw, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      if (!MUTATIONS.has(key as keyof RustSidecarClient)) return value.bind(target);
      return async (...args: unknown[]) => {
        healthy();
        if (!admitted) throw new OperationalCaptureError();
        let value: unknown;
        try { value = await Reflect.apply(Reflect.get(target, key), target, args); }
        catch (error) { if (admitted) await write(`${String(key)}-rejected`); throw error; }
        if (admitted) await write(String(key));
        return value;
      };
    },
  });
  return {
    sidecar,
    activate: async () => { healthy(); options.inputs.bindTask(options.scope().taskId); admitted = true; await write('admission'); },
    capture: async (phase: string) => write(phase),
    reserveDispatch: async (actionId: string, current: () => boolean) => write('dispatch', actionId, current),
    get failed() { return Boolean(failure); },
    get failurePhase() { return failure?.checkpointPhase; },
    get failureReasonCode() { return failure?.reasonCode; },
    // This retires callbacks, not a claim of native I/O drainage. On failure the
    // runtime awaits native suspension/cancel ACK; suspension preserves recovery
    // and cancellation closes only already sanitized records.
    close: () => { closed = true; },
  };
}
