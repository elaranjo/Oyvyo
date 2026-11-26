import { describe, expect, it } from 'vitest';
import { validateTaskAcknowledgement, type TaskAcknowledgement } from '../core/task_acknowledgement';

const known: TaskAcknowledgement = {
  operation: 'agent_observe', task_id: 'task', profile_id: 'profile', tab_id: 'tab',
  objective_revision: 2, observation_generation: 3, observation_fingerprint: 'a'.repeat(64),
  action_id: null, action_generation: null,
};
const expected = { operation: 'agent_permission_resolve', taskId: 'task', profileId: 'profile', tabId: 'tab',
  known, actionId: 'action', actionGeneration: 3 };
const approved = { ...known, operation: expected.operation, action_id: 'action', action_generation: 3 };

describe('operation acknowledgement temporal identity', () => {
  it('binds an operation to its action and host-owned task context', () => {
    expect(validateTaskAcknowledgement(approved, expected, { type: 'agent_permission_resolved' }, known)).toEqual(approved);
  });
  it.each([
    { operation: 'agent_action_result' }, { task_id: 'foreign' }, { profile_id: 'foreign' }, { tab_id: 'foreign' },
    { objective_revision: 1 }, { observation_generation: 2 }, { observation_fingerprint: 'b'.repeat(64) },
    { action_id: 'foreign' }, { action_generation: 2 }, { permission: 'allow' }, { action_generation: 1.5 },
    { observation_fingerprint: null }, { objective_revision: Number.MAX_SAFE_INTEGER + 1 },
  ])('rejects incompatible or forged identity: %j', mutation => {
    expect(() => validateTaskAcknowledgement({ ...approved, ...mutation }, expected, { type: 'agent_permission_resolved' }, known)).toThrow();
  });
  it('does not restore a revision that changed while the request was outstanding', () => {
    expect(() => validateTaskAcknowledgement(approved, expected, {}, { ...known, objective_revision: 3 })).toThrow();
  });
  it('accepts exactly the observed generation/fingerprint and rejects out-of-order observation replies', () => {
    const request = { operation: 'agent_observe', taskId: 'task', known, actionId: null, actionGeneration: null, requestedGeneration: 4 };
    const ack = { ...known, observation_generation: 4, observation_fingerprint: 'b'.repeat(64) };
    const response = { payload: { generation: 4, observation_fingerprint: 'b'.repeat(64) } };
    expect(validateTaskAcknowledgement(ack, request, response, known)).toEqual(ack);
    expect(() => validateTaskAcknowledgement(ack, request, response, { ...known, observation_generation: 5 })).toThrow();
  });
  it('increments a changed objective once and invalidates its previous observation', () => {
    const request = { operation: 'agent_update_objective', taskId: 'task', known, actionId: null, actionGeneration: null };
    const ack = { ...known, operation: request.operation, objective_revision: 3, observation_generation: 0, observation_fingerprint: null };
    expect(validateTaskAcknowledgement(ack, request, { payload: { changed: true, objective_revision: 3 } }, known)).toEqual(ack);
    expect(() => validateTaskAcknowledgement({ ...ack, observation_generation: 3, observation_fingerprint: known.observation_fingerprint }, request, { payload: { changed: true, objective_revision: 3 } }, known)).toThrow();
    expect(() => validateTaskAcknowledgement({ ...known, operation: request.operation }, request, { payload: { changed: false, objective_revision: 2 } }, { ...known, observation_generation: 4 })).toThrow();
  });
  it('binds a resumed task to the explicit scope and response revision/generation', () => {
    const request = { operation: 'agent_resume', taskId: 'task', profileId: 'profile', tabId: 'tab', actionId: null, actionGeneration: null };
    const ack = { ...known, operation: request.operation };
    expect(validateTaskAcknowledgement(ack, request, { payload: { objective_revision: 2, observation_generation: 3 } })).toEqual(ack);
    expect(() => validateTaskAcknowledgement(ack, request, { payload: { objective_revision: 1, observation_generation: 3 } })).toThrow();
  });
});


it('permits a single explicit tab transition while rejecting delayed old-scope replies', () => {
  const request = { operation: 'agent_transition_tab', taskId: 'task', profileId: 'profile', tabId: 'other', transitionFromTabId: 'tab', known, actionId: 'activate', actionGeneration: 3 };
  const ack = { ...known, operation: request.operation, tab_id: 'other', action_id: 'activate', action_generation: 3 };
  expect(validateTaskAcknowledgement(ack, request, {}, known)).toEqual(ack);
  expect(() => validateTaskAcknowledgement(ack, { ...request, operation: 'agent_get_state' }, {}, known)).toThrow();
  expect(() => validateTaskAcknowledgement(ack, request, {}, { ...known, tab_id: 'third' })).toThrow();
  expect(() => validateTaskAcknowledgement(ack, request, {}, { ...known, observation_generation: 4 })).toThrow();
  expect(() => validateTaskAcknowledgement(approved, expected, {}, ack)).toThrow();
});


it('binds terminal continuation to the explicit destination without weakening ordinary resume', () => {
  const request = { operation: 'agent_resume', taskId: 'task', profileId: 'profile', tabId: 'destination', transitionFromTabId: 'tab', terminalTransition: true, known, actionId: 'close', actionGeneration: 3 };
  const ack = { ...known, operation: 'agent_resume', tab_id: 'destination', action_id: 'close', action_generation: 3 };
  const response = { payload: { objective_revision: 2, observation_generation: 3 } };
  expect(validateTaskAcknowledgement(ack, request, response, known)).toEqual(ack);
  expect(validateTaskAcknowledgement(ack, { ...request, known: ack }, response, ack)).toEqual(ack);
  for (const mutation of [{ terminalTransition: false }, { operation: 'agent_get_state' }, { transitionFromTabId: undefined }, { tabId: 'foreign' }]) {
    expect(() => validateTaskAcknowledgement(ack, { ...request, ...mutation }, response, known)).toThrow();
  }
  expect(() => validateTaskAcknowledgement(ack, request, response, { ...known, observation_generation: 4 })).toThrow();
  expect(() => validateTaskAcknowledgement(ack, request, response, { ...known, tab_id: 'foreign' })).toThrow();
});


it('allows an explicitly admitted recovery to reset generation and rebind its tab without lowering the objective revision',()=>{
  const request={operation:'agent_recovery_admit',taskId:'task',profileId:'profile',tabId:'new-tab',known,actionId:null,actionGeneration:null,requestedRevision:2,requestedGeneration:0,recoveryAdmissionReset:true};
  const ack={...known,operation:request.operation,tab_id:'new-tab',observation_generation:0,observation_fingerprint:null};const reply={type:'agent_recovery_admitted',payload:{receipt:{source:{objective_revision:2}},state:{status:'Suspended'}}};
  expect(validateTaskAcknowledgement(ack,request,reply,known)).toEqual(ack);expect(()=>validateTaskAcknowledgement(ack,{...request,recoveryAdmissionReset:false},reply,known)).toThrow();expect(()=>validateTaskAcknowledgement({...ack,profile_id:'other'},request,reply,known)).toThrow();expect(()=>validateTaskAcknowledgement(ack,{...request,requestedRevision:1},reply,known)).toThrow();
});
it('cannot use the recovery admission reset flag to bypass an ordinary operation temporal guard',()=>{
  expect(()=>validateTaskAcknowledgement({...known,observation_generation:0,observation_fingerprint:null},{operation:'agent_observe',taskId:'task',known,actionId:null,actionGeneration:null,requestedGeneration:0,recoveryAdmissionReset:true},{payload:{generation:0,observation_fingerprint:null}},known)).toThrow();
});
