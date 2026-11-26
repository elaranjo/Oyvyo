import { createHash } from 'crypto';
import { isBrowserToolScope, type BrowserToolScope } from './browser_task_contracts';
import { parseNextRequirement, type TaskNextRequirement } from '../core/goal_reconciliation';
export type TerminalAssessor = 'local_reasoning' | 'external_reasoning' | 'runtime_invalidation';
export type TerminalWindowDecision =
  | { kind: 'effect'; assessor: TerminalAssessor; effect: 'confirmed' | 'not_confirmed' | 'uncertain'; impact: 'nonblocking' | 'requires_adaptation' | 'error_or_blocked' | 'uncertain'; uncertainty: 'causal_attribution' | 'incomplete_native_evidence' | 'assessment_unavailable' | null }
  | { kind: 'goal'; assessor: TerminalAssessor; status: 'complete' | 'pending' | 'uncertain'; next_requirement: TaskNextRequirement | null };
export interface TerminalWindowAssessment { schema_version: 1; before: BrowserToolScope; action_id: string; command_sha256: string; evidence_sha256: string; closed: boolean; decision: TerminalWindowDecision }
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const keys = (v: Record<string, unknown>, names: string[]) => Object.keys(v).length === names.length && names.every(key => Object.hasOwn(v,key));
export function isTerminalWindowAssessment(v: unknown): v is TerminalWindowAssessment {
 if (!object(v) || !keys(v,['schema_version','before','action_id','command_sha256','evidence_sha256','closed','decision']) || v.schema_version !== 1 || !isBrowserToolScope(v.before) ||
     typeof v.action_id !== 'string' || !v.action_id.trim() || Buffer.byteLength(v.action_id) > 128 || /\p{Cc}|[\uD800-\uDFFF]/u.test(v.action_id) ||
     ![v.command_sha256,v.evidence_sha256].every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)) || typeof v.closed !== 'boolean' || !object(v.decision)) return false;
 const d = v.decision;
 if (!['local_reasoning','external_reasoning','runtime_invalidation'].includes(d.assessor as string)) return false;
 if (d.kind === 'effect') return keys(d,['kind','assessor','effect','impact','uncertainty']) && ['confirmed','not_confirmed','uncertain'].includes(d.effect as string) &&
   ['nonblocking','requires_adaptation','error_or_blocked','uncertain'].includes(d.impact as string) && (d.effect === 'uncertain'
     ? ['causal_attribution','incomplete_native_evidence','assessment_unavailable'].includes(d.uncertainty as string) : d.uncertainty === null) &&
   (d.effect !== 'confirmed' || v.closed) && (d.assessor !== 'runtime_invalidation' || d.effect === 'uncertain' && d.impact === 'uncertain');
 if (d.kind !== 'goal' || !keys(d,['kind','assessor','status','next_requirement']) || !['complete','pending','uncertain'].includes(d.status as string) ||
     d.status === 'complete' && !v.closed || d.assessor === 'runtime_invalidation' && d.status !== 'uncertain') return false;
 try { parseNextRequirement(d.next_requirement, d.status as 'complete' | 'pending' | 'uncertain'); return true; } catch { return false; }
}
export function terminalWindowAssessmentDigest(v: TerminalWindowAssessment): string {
 if (!isTerminalWindowAssessment(v)) throw new Error('Invalid terminal window assessment');
 const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted) : object(v) ? Object.fromEntries(Object.keys(v).sort().map(key => [key, sorted(v[key])])) : v;
 return createHash('sha256').update(JSON.stringify(sorted(v))).digest('hex');
}
