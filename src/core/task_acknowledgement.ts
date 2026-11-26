const OPERATIONS = ['agent_recovery_admit', 'agent_checkpoint', 'agent_start', 'agent_get_state', 'agent_review_browser_tool', 'agent_begin_native_tool', 'agent_transition_tab', 'agent_record_window_close', 'agent_assess_window_close', 'agent_set_strategy', 'agent_update_objective', 'agent_pause', 'agent_intervention', 'agent_request_help', 'agent_resume', 'agent_observe', 'agent_next_action', 'agent_reconcile_planning_request', 'agent_action_result', 'agent_effect_assessment', 'agent_completion_assessment', 'agent_permission_resolve', 'agent_discard_action', 'agent_cancel'];

export interface TaskAcknowledgement {
  operation: string;
  task_id: string;
  profile_id: string;
  tab_id: string;
  objective_revision: number;
  observation_generation: number;
  observation_fingerprint: string | null;
  action_id: string | null;
  action_generation: number | null;
}

export interface TaskAcknowledgementExpectation {
  operation: string;
  taskId: string;
  profileId?: string;
  tabId?: string;
  transitionFromTabId?: string;
  terminalTransition?: boolean;
  recoveryAdmissionReset?: boolean;
  known?: TaskAcknowledgement;
  actionId: string | null;
  actionGeneration: number | null;
  requestedGeneration?: number;
  requestedRevision?: number;
}

/** Validates a successful operation against host-owned request and session metadata. */
export function validateTaskAcknowledgement(
  value: unknown, expected: TaskAcknowledgementExpectation, response: any,
  current?: TaskAcknowledgement,
): TaskAcknowledgement {
  const invalid = (): never => { throw new Error('Rust sidecar returned a mismatched operation acknowledgement'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const ack = value as TaskAcknowledgement;
  const fields = ['operation', 'task_id', 'profile_id', 'tab_id', 'objective_revision', 'observation_generation', 'observation_fingerprint', 'action_id', 'action_generation'];
  if (Object.keys(ack).length !== fields.length || fields.some(key => !Object.hasOwn(ack, key)) ||
      !OPERATIONS.includes(ack.operation) || ack.operation !== expected.operation || ack.task_id !== expected.taskId ||
      [ack.task_id, ack.profile_id, ack.tab_id].some(text => typeof text !== 'string' || !text.trim()) ||
      !Number.isSafeInteger(ack.objective_revision) || ack.objective_revision < 1 ||
      !Number.isSafeInteger(ack.observation_generation) || ack.observation_generation < 0 ||
      (ack.observation_generation === 0 ? ack.observation_fingerprint !== null :
        typeof ack.observation_fingerprint !== 'string' || !/^[a-f\d]{64}$/i.test(ack.observation_fingerprint)) ||
      (ack.action_id === null ? ack.action_generation !== null :
        typeof ack.action_id !== 'string' || !ack.action_id.trim() || !Number.isSafeInteger(ack.action_generation) || (ack.action_generation as number) < 1 || (ack.action_generation as number) > ack.observation_generation) ||
      (expected.profileId !== undefined && ack.profile_id !== expected.profileId) ||
      (expected.tabId !== undefined && ack.tab_id !== expected.tabId)) return invalid();
  const payload = response?.payload;
  const known = expected.known;
  const terminalTransition = expected.terminalTransition === true;
  const recoveryReset=expected.recoveryAdmissionReset===true;
  if(recoveryReset&&(expected.operation!=='agent_recovery_admit'||expected.requestedGeneration!==0||expected.actionId!==null||expected.actionGeneration!==null))return invalid();
  if (terminalTransition && (expected.operation !== 'agent_resume' || !known || !expected.transitionFromTabId || !expected.tabId ||
      ![expected.transitionFromTabId, expected.tabId].includes(known.tab_id) ||
      (current && (current.tab_id !== known.tab_id || current.observation_generation !== known.observation_generation || current.observation_fingerprint !== known.observation_fingerprint)))) return invalid();
  const transition = expected.operation === 'agent_transition_tab';
  if (transition && (!known || typeof expected.tabId !== 'string' || !expected.tabId.trim() || !expected.transitionFromTabId || expected.transitionFromTabId !== known.tab_id ||
      expected.tabId === known.tab_id || (current && (current.tab_id !== known.tab_id ||
      current.observation_generation !== known.observation_generation || current.observation_fingerprint !== known.observation_fingerprint)))) return invalid();
  if (!transition && !terminalTransition && expected.transitionFromTabId !== undefined) return invalid();
  for (const prior of [known, current]) {
    if (prior && (ack.profile_id !== prior.profile_id || (!transition && !terminalTransition && !recoveryReset && ack.tab_id !== prior.tab_id))) return invalid();
  }
  // A reply planned before a newer accepted revision cannot restore that revision.
  if (known && current && known.objective_revision !== current.objective_revision) return invalid();
  if (current && ack.objective_revision < current.objective_revision) return invalid();
  let revision = known?.objective_revision ?? current?.objective_revision;
  let generation = known?.observation_generation ?? current?.observation_generation;
  let fingerprint = known ? known.observation_fingerprint : current?.observation_fingerprint;
  if (expected.operation === 'agent_recovery_admit') {
    revision = expected.requestedRevision; generation = 0; fingerprint = null;
    if (response.type !== 'agent_recovery_admitted' || revision === undefined || payload?.receipt?.source?.objective_revision !== revision || payload?.state?.status !== 'Suspended') return invalid();
  } else if (expected.operation === 'agent_start' && payload?.route !== 'existing_task') {
    revision = 1; generation = 0; fingerprint = null;
  } else if (expected.operation === 'agent_update_objective') {
    if (revision === undefined || typeof payload?.changed !== 'boolean') return invalid();
    if (payload.changed) { revision++; generation = 0; fingerprint = null; }
    if (payload.objective_revision !== revision) return invalid();
  } else if (expected.operation === 'agent_observe') {
    generation = expected.requestedGeneration;
    fingerprint = payload?.observation_fingerprint;
    if (payload?.generation !== generation || (current && (generation ?? -1) <= current.observation_generation)) return invalid();
  } else if (expected.operation === 'agent_resume') {
    if (ack.objective_revision !== payload?.objective_revision || ack.observation_generation !== payload?.observation_generation) return invalid();
  }
  if ((revision !== undefined && ack.objective_revision !== revision) ||
      (expected.requestedRevision !== undefined && ack.objective_revision !== expected.requestedRevision) ||
      (generation !== undefined && ack.observation_generation !== generation) ||
      (fingerprint !== undefined && ack.observation_fingerprint !== fingerprint)) return invalid();
  if (current && !recoveryReset && !(expected.operation === 'agent_update_objective' && payload?.changed === true) && ack.observation_generation < current.observation_generation) return invalid();
  const actionId = expected.operation === 'agent_next_action' && response.type === 'agent_action' ? payload?.action?.action_id : expected.actionId;
  const actionGeneration = expected.operation === 'agent_next_action' && response.type === 'agent_action' ? payload?.generation : expected.actionGeneration;
  if (ack.action_id !== actionId || ack.action_generation !== actionGeneration) return invalid();
  if (response.type === 'agent_action' && (payload.objective_revision !== ack.objective_revision ||
      payload.profile_id !== ack.profile_id || payload.tab_id !== ack.tab_id ||
      payload.generation !== ack.observation_generation || payload.observation_fingerprint !== ack.observation_fingerprint)) return invalid();
  return { ...ack };
}
