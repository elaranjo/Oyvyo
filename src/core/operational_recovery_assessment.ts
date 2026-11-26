import { createHash } from 'crypto';
import { isRecoveryObservationBinding, sameRecoveryReentry, type RecoveryRestoredField, type RecoveryObservationBinding, type RecoveryAdmissionReceipt } from './operational_recovery';
import type { TaskAcknowledgement } from './task_acknowledgement';

export interface RecoveryHistoricalExpectation {
  task_id:string; objective_revision:number; action_id:string; observation_generation:number;
  observation_fingerprint:string; expected_effect:string; required_evidence:string[];
}
export interface RecoveryAssessmentContext {
  schema_version:1; binding:RecoveryObservationBinding; task_id:string; objective:string; needs_user_input:boolean;
  generation:number; observation_fingerprint:string; historical_expectation:RecoveryHistoricalExpectation|null;
  historical_expectation_sha256:string|null; historical_before_available:false; awaiting_historical_effect:boolean; restored_fields?:RecoveryRestoredField[];
}
export interface RecoveryEffectBinding { binding:RecoveryObservationBinding; historical_expectation_sha256:string }
const object=(v:unknown):v is Record<string,any>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const keys=(v:Record<string,any>,names:string[])=>Object.keys(v).length===names.length&&names.every(n=>Object.hasOwn(v,n));
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=(v:unknown,limit:number)=>typeof v==='string'&&Buffer.byteLength(v,'utf8')<=limit&&!v.includes('\0');
export const sameRecoveryBinding=(a:RecoveryObservationBinding,b:RecoveryObservationBinding)=>Object.keys(a).every(k=>a[k as keyof RecoveryObservationBinding]===b[k as keyof RecoveryObservationBinding]);
export function isRecoveryEffectBinding(v:unknown):v is RecoveryEffectBinding {
  return object(v)&&keys(v,['binding','historical_expectation_sha256'])&&isRecoveryObservationBinding(v.binding)&&hash(v.historical_expectation_sha256);
}
export function historicalExpectationDigest(e:RecoveryHistoricalExpectation):string {
  return createHash('sha256').update(JSON.stringify({task_id:e.task_id,objective_revision:e.objective_revision,action_id:e.action_id,observation_generation:e.observation_generation,
    observation_fingerprint:e.observation_fingerprint,expected_effect:e.expected_effect,required_evidence:e.required_evidence})).digest('hex');
}
export function recoveryEffectDigest(a:Record<string,any>):string {
  return createHash('sha256').update(JSON.stringify({task_id:a.task_id,objective_revision:a.objective_revision,action_id:a.action_id,before_generation:a.before_generation,after_generation:a.after_generation,
    effect:a.effect,impact:a.impact,evidence:a.evidence.map((e:any)=>({generation:e.generation,source:e.source,fingerprint:e.fingerprint})),assessor:a.assessor,uncertainty:a.uncertainty??null})).digest('hex');
}
export function validateRecoveryAssessmentContext(v:unknown,receipt:RecoveryAdmissionReceipt,known:TaskAcknowledgement,binding:RecoveryObservationBinding):RecoveryAssessmentContext {
  const invalid=():never=>{throw new Error('Invalid recovery assessment context');};
  if (!object(v)||!keys(v,['schema_version','binding','task_id','objective','needs_user_input','generation','observation_fingerprint','historical_expectation','historical_expectation_sha256','historical_before_available','awaiting_historical_effect',...(receipt.source.reentry?.fields ? ['restored_fields'] : [])])||
      v.schema_version!==1||!isRecoveryObservationBinding(v.binding)||!sameRecoveryBinding(v.binding,binding)||v.task_id!==known.task_id||!text(v.objective,16384)||!v.objective.trim()||
      (receipt.source.reentry !== undefined && v.objective !== receipt.source.reentry.objective) ||
      v.needs_user_input!==receipt.needs_user_input||v.generation!==known.observation_generation||v.generation<=receipt.observation_floor||v.observation_fingerprint!==known.observation_fingerprint||!hash(v.observation_fingerprint)||
      v.historical_before_available!==false||v.awaiting_historical_effect!==['authorized','dispatch_reserved','operation_reported'].includes(receipt.prior_stage)) return invalid();
  if (receipt.source.reentry?.fields && (!Array.isArray(v.restored_fields) || !sameRecoveryReentry({ objective: v.objective, fields: v.restored_fields }, receipt.source.reentry))) return invalid();
  const expectedPending=receipt.source.reentry?.fields?.find(field=>field.id==='pending_expectation');
  if (receipt.source.reentry?.fields && (expectedPending ? v.historical_expectation?.expected_effect !== expectedPending.text : v.historical_expectation !== null)) return invalid();
  const e=v.historical_expectation;
  if(e===null) {if(v.historical_expectation_sha256!==null)return invalid();}
  else if(!object(e)||!keys(e,['task_id','objective_revision','action_id','observation_generation','observation_fingerprint','expected_effect','required_evidence'])||
      e.task_id!==known.task_id||e.objective_revision!==known.objective_revision||!text(e.action_id,128)||!e.action_id||!Number.isSafeInteger(e.observation_generation)||e.observation_generation<1||e.observation_generation>receipt.observation_floor||
      !hash(e.observation_fingerprint)||!text(e.expected_effect,16384)||!Array.isArray(e.required_evidence)||e.required_evidence.length>32||e.required_evidence.some((x:unknown)=>!text(x,400))||
      !hash(v.historical_expectation_sha256)||v.historical_expectation_sha256!==historicalExpectationDigest(e as RecoveryHistoricalExpectation)) return invalid();
  return structuredClone(v) as unknown as RecoveryAssessmentContext;
}

export interface RecoveryFinalizationSelection {
  binding:RecoveryObservationBinding; generation:number; observation_fingerprint:string; goal_assessment_sha256:string;
  goal_status:'complete'|'pending'|'uncertain'; effect_assessment_sha256:string|null;
}
export function isRecoveryFinalizationSelection(v:unknown):v is RecoveryFinalizationSelection {
  return object(v)&&keys(v,['binding','generation','observation_fingerprint','goal_assessment_sha256','goal_status','effect_assessment_sha256'])&&isRecoveryObservationBinding(v.binding)&&Number.isSafeInteger(v.generation)&&v.generation>0&&hash(v.observation_fingerprint)&&hash(v.goal_assessment_sha256)&&['complete','pending','uncertain'].includes(v.goal_status)&&(v.effect_assessment_sha256===null||hash(v.effect_assessment_sha256));
}
