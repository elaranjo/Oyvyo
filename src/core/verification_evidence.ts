import { validateControlFacts, type ControlFacts } from './agent_control_facts';
import type { ObservationWindowEvidence } from './agent_observation_window';
import type { TypedEffectProposal } from './typed_effect_expectation';
import type { NativeToolObservation } from '../tools/native_tool_observation';
import { compactPageStructure } from './agent_page_structure';
import { selectPageContent, type PageContentEvidence } from './agent_page_content';
import { contextualExcerpt } from './context_excerpt';
import type { DecisionGateRequest } from '../ai/decision_gate';
import type { SidecarEffectAssessment } from './rust_sidecar_client';
import { isSensitiveAgentField } from '../security/agent_context_privacy';

export interface VerificationPageEvidence {
  isPdf?: boolean;
  nativeTool?: NativeToolObservation;
  nativeToolFingerprint?: string;
  content?: PageContentEvidence;
  url: string;
  title: string;
  text: string;
  fields: Array<{
    id?: string;
    name: string;
    value: string;
    placeholder?: string;
    type?: string;
    role?: string;
    autocomplete?: string;
    ariaAutocomplete?: string;
    ariaExpanded?: string;
    readOnly?: boolean;
    active?: boolean;
    listId?: string;
  }>;
  width: number;
  height: number;
  scrollY: number;
  scrollHeight: number;
}
/** The authoritative packet stays complete; model context exposes only task-relevant native state. */
export function nativeReadbackSummary(packet: NativeToolObservation, expectedTabId?: string) {
  if(packet.state.kind==='page_file')return {kind:'page_file' as const,format:packet.state.format,document_bytes:packet.state.document_bytes,asset_files:packet.state.asset_files,asset_bytes:packet.state.asset_bytes,delivered:true};
  if (packet.state.kind === 'pdf_file') return { kind: 'pdf_file' as const, bytes: packet.state.bytes, delivered: true };
  if (packet.state.kind === 'tab_self_close') return { kind: 'tab_self_close' as const, active_tab_id: packet.state.active_tab_id,
    closing_tab_id: packet.state.closing_tab_id, tab_count: packet.state.tab_ids.length, closing_tab_present: packet.state.tab_ids.includes(packet.state.closing_tab_id) };
  if (packet.state.kind === 'tab_close_handover') return { kind: 'tab_close_handover' as const, active_tab_id: packet.state.active_tab_id,
    closing_tab_id: packet.state.closing_tab_id, tab_count: packet.state.tab_ids.length, closing_tab_present: true, close_confirmed: false };
  if (packet.state.kind === 'tab_creation') return { kind: 'tab_creation' as const, active_tab_id: packet.state.active_tab_id,
    created_tab_id: packet.state.created_tab_id, previous_tab_count: packet.state.previous_tab_ids.length, tab_count: packet.state.tab_ids.length,
    task_tab_present: packet.state.tab_ids.includes(packet.before.tab_id), expected_tab_id: expectedTabId ?? null,
    expected_tab_present: expectedTabId ? packet.state.tab_ids.includes(expectedTabId) : null };
  if (packet.state.kind !== 'tabs') return packet.state;
  return { kind: 'tabs' as const, active_tab_id: packet.state.active_tab_id, tab_count: packet.state.tab_ids.length,
    task_tab_present: packet.state.tab_ids.includes(packet.before.tab_id), expected_tab_id: expectedTabId ?? null,
    expected_tab_present: expectedTabId ? packet.state.tab_ids.includes(expectedTabId) : null };
}

const sensitiveField = (field: VerificationPageEvidence['fields'][number]): boolean =>
  isSensitiveAgentField(field) || /password|secret|token|credit|card|email|phone|address|ssn/i.test(`${field.name} ${field.type}`);

/** Rank only already sanitized evidence, never targets or instructions. Sensitive
 * values cannot affect membership/order, even if the caller missed redaction. */
export function selectEvidenceFields<T extends VerificationPageEvidence['fields'][number]>(fields: T[], query: string, limit: number) {
  const tokens = (value: string): Set<string> => new Set(value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const words = [...tokens(query)].slice(0, 80);
  const ranked = fields.map((field, index) => {
    const evidence = tokens(`${field.name} ${field.placeholder ?? ''} ${field.type ?? ''} ${sensitiveField(field) ? '' : field.value}`);
    return { field, index, score: words.filter(word => evidence.has(word)).length };
  }).sort((a, b) => b.score - a.score || a.index - b.index);
  return { items: ranked.slice(0, limit), selection: ranked.some(item => item.score > 0) ? 'task_relevance' as const : 'prefix' as const };
}

export interface ControlEvidenceCapture {
  facts: ControlFacts; window?: ObservationWindowEvidence;
  nodes?: readonly { targetId: number; nodeId: string; value?: string }[];
}
/** A scoped, non-authoritative projection; identities and observed text stay local. */
export function typedControlAssessmentEvidence(proposal: TypedEffectProposal | undefined,
  before: ControlEvidenceCapture | undefined, after: ControlEvidenceCapture | undefined) {
  if (!proposal || proposal.subject.kind !== 'control' || proposal.predicate.kind !== 'control_property_equals' || !before || !after) return undefined;
  const predicate = proposal.predicate, property = predicate.property;
  const boolean = predicate.value.kind === 'boolean' && ['visible', 'enabled', 'expanded', 'checked', 'selected'].includes(property);
  const publicText = predicate.value.kind === 'text' && predicate.value.value.kind === 'public' && ['text', 'value'].includes(property)
    ? predicate.value.value.text : undefined;
  if (!boolean && publicText === undefined) return undefined;
  try { validateControlFacts(before.facts, before.window); validateControlFacts(after.facts, after.window); }
  catch { return undefined; }
  const prior = before.facts.controls.find(fact => fact.target_id === (proposal.subject as { target_id: number }).target_id);
  if (!prior || prior.value_status === 'protected' || prior.text_status === 'protected') return undefined;
  const current = after.facts.controls.find(fact => fact.node_id === prior.node_id);
  if (current && (current.value_status === 'protected' || current.text_status === 'protected')) return undefined;
  if (boolean) {
    const key = property as 'visible' | 'enabled' | 'expanded' | 'checked' | 'selected';
    return { property, before: prior[key] ?? null, after: current?.[key] ?? null,
      sameControlObserved: Boolean(current), evidenceOnly: true };
  }
  const compare = (capture: ControlEvidenceCapture, fact: typeof prior | undefined): boolean | null => {
    if (!fact) return null;
    let text: string | undefined;
    if (property === 'text' && fact.text_status === 'complete') text = fact.text;
    if (property === 'value' && fact.value_status === 'empty') text = '';
    if (property === 'value' && fact.value_status === 'complete') {
      const matches = capture.nodes?.filter(node => node.targetId === fact.target_id && node.nodeId === fact.node_id) ?? [];
      if (matches.length === 1) text = matches[0].value;
    }
    if (typeof text !== 'string' || text.length > 80 || /\[redacted\]|%5bredacted%5d|\[private-input:/i.test(text)) return null;
    return text === publicText;
  };
  return { property, comparison: 'equals_expected_public_text' as const, before: compare(before, prior), after: compare(after, current),
    sameControlObserved: Boolean(current), evidenceOnly: true };
}

/** An additional model projection; original capture coverage is never rewritten. */
export function verificationPageContext(page: VerificationPageEvidence, query = '') {
  // The native PDF viewer exposes no alternate DOM text. On an explicit evidence
  // read also preserve a wider slice instead of repeatedly projecting the same excerpt.
  const textBudget = page.isPdf || page.content?.selection === 'requested_evidence' ? 12_000 : 2400;
  const selected = selectPageContent(page.text, query, {}, false, 0, textBudget);
  const fieldCoverage: Array<{ index: number; namePartial: boolean; valuePartial: boolean; redacted: boolean }> = [];
  const selectedFields = selectEvidenceFields(page.fields, query, 12);
  const fields = selectedFields.items.map(({ field, index }) => {
    const sensitive = sensitiveField(field);
    const name = String(field.name || field.type || 'field');
    const nameText = contextualExcerpt(name, query, 128);
    const value = sensitive ? '[redacted]' : String(field.value ?? '');
    const valueText = sensitive ? value : contextualExcerpt(value, query, 80);
    fieldCoverage.push({ index, namePartial: nameText !== name, valuePartial: valueText !== value, redacted: sensitive || /\[redacted\]|%5bredacted%5d/i.test(value) });
    return `${nameText}=${valueText}`;
  });
  const url = contextualExcerpt(page.url, '', 500), title = contextualExcerpt(page.title, '', 240);
  return {
    url, title, text: selected.text, fields,
    viewport: { width: page.width, height: page.height, scrollY: page.scrollY, documentHeight: page.scrollHeight },
    summaryCoverage: {
      scope: 'model_context_projection' as const,
      text: { receivedUTF16: page.text.length, selectedUTF16: selected.text.length, budgetUTF8: textBudget,
        partial: selected.text !== page.text, selection: selected.content.selection, querySha256: selected.content.query_sha256 },
      fields: { received: page.fields.length, included: fields.length, omitted: page.fields.length - fields.length, selection: selectedFields.selection, items: fieldCoverage },
      urlPartial: url !== page.url, titlePartial: title !== page.title,
      omittedEvidenceIsNotAbsence: true
    },
    ...(page.content ? { content: { ...page.content, ...(page.content.structure ? { structure: compactPageStructure(page.content.structure) } : {}) } } : {})
  };
}
export function compactEffectPage(page: VerificationPageEvidence, query = ''): string {
  return JSON.stringify(verificationPageContext(page, query));
}

/** Match one supplied source, never a join of fields/fragments or a reference ID.
 * Structural citations require the negotiated producer contract at the caller. */
export function completionQuoteSource(page: VerificationPageEvidence, quote: string, allowStructureRead = false, query = '', answer?: string, suppliedText?: string): 'page_text' | 'structure_read' | 'document_metadata' | undefined {
  const sought = quote.trim();
  if (Array.from(quote.trim()).length < 3) return undefined;
  if (page.text.includes(sought) && (suppliedText?.includes(sought) ||
      verificationPageContext(page, query).text.includes(sought))) return 'page_text';
  // Metadata can attest only its own exact value. It cannot support a synthesis.
  if (answer?.trim() === quote.trim() && [page.title, page.url].includes(quote.trim())) return 'document_metadata';
  const structure = page.content?.structure;
  if (!allowStructureRead || structure?.status !== 'available' || structure.read?.status !== 'available') return undefined;
  // Only text actually supplied in the bounded verifier summary can substantiate
  // this claim. Its receipt may cover more than the escaped summary can show.
  const summary = compactPageStructure(structure) as { items: Array<{ reference: string; text: string }> };
  const item = summary.items.find(entry => entry.reference === structure.read!.result_reference);
  return item?.text.includes(sought) ? 'structure_read' : undefined;
}

/** A public input value is not a page citation by itself. It can support
 * completion only after the same current observation follows an accepted,
 * successful type action whose effect was independently confirmed. */
export function confirmedPublicFieldWriteSource(page: VerificationPageEvidence, quote: string, query: string,
  effect: Pick<AcceptedEffectResult, 'objectiveRevision' | 'actionType' | 'executionStatus' | 'effect' | 'impact' | 'afterGeneration'> | undefined,
  objectiveRevision: number, generation: number): 'public_field' | undefined {
  if (!effect || effect.objectiveRevision !== objectiveRevision || effect.afterGeneration !== generation ||
      effect.actionType !== 'type' || effect.executionStatus !== 'succeeded' || effect.effect !== 'confirmed' || effect.impact !== 'nonblocking') return undefined;
  const sought = quote.trim();
  if (Array.from(sought).length < 3 || /\[redacted\]|%5bredacted%5d/i.test(sought)) return undefined;
  return verificationPageContext(page, query).fields.some(field => field === sought) ? 'public_field' : undefined;
}

export interface AcceptedEffectResult {
  actionId: string;
  objectiveRevision: number;
  actionType: string;
  executionStatus: 'succeeded' | 'dispatched' | 'failed' | 'unknown';
  expectedEffect: string;
  effect: SidecarEffectAssessment['effect'];
  impact: SidecarEffectAssessment['impact'];
  beforeGeneration: number;
  afterGeneration: number;
}

/** Advisory context only. The caller records after the Rust acceptance ACK;
 * no raw arguments, page text, images, model prose or old approval are retained. */
export class AcceptedEffectHistory {
  private revision = 1;
  private total = 0;
  private results: AcceptedEffectResult[] = [];
  constructor(private readonly priorRuntimeNotRestored = false) {}

  public reset(revision: number): void { this.revision = revision; this.total = 0; this.results = []; }

  public record(assessment: SidecarEffectAssessment, operation: Pick<AcceptedEffectResult, 'actionType' | 'executionStatus' | 'expectedEffect'>): void {
    if (assessment.objectiveRevision < this.revision) return;
    if (assessment.objectiveRevision > this.revision) this.reset(assessment.objectiveRevision);
    if (this.results.length && assessment.afterGeneration <= this.results[this.results.length - 1].afterGeneration) return;
    this.results.push({ actionId: assessment.actionId, objectiveRevision: assessment.objectiveRevision,
      actionType: operation.actionType, executionStatus: operation.executionStatus, expectedEffect: operation.expectedEffect,
      effect: assessment.effect, impact: assessment.impact, beforeGeneration: assessment.beforeGeneration, afterGeneration: assessment.afterGeneration });
    this.total++;
    if (this.results.length > 4) this.results.shift();
  }

  public snapshot(revision: number) {
    const current = revision === this.revision;
    const results = current ? this.results.map(result => ({ ...result })) : [];
    const total = current ? this.total : 0;
    return { source: 'rust_accepted_effect_assessments' as const, scope: 'current_runtime_only' as const,
      objectiveRevision: revision, priorRuntimeHistory: this.priorRuntimeNotRestored ? 'not_restored' as const : 'not_applicable' as const,
      totalAccepted: total, included: results.length, omitted: total - results.length, results };
  }
}
export type AcceptedEffectContext = ReturnType<AcceptedEffectHistory['snapshot']>;

type VerificationLimits = { maxCaptureWidth: number; maxCaptureHeight: number };
type RecentAction = { action: string; status: string };
export function effectTriageRequest({ currentObjective, pending, after, plan, verificationLimits, acceptedEffects, typedQuery, typedPredicateContext, typedControlEvidence }: {
  currentObjective: string;
  pending: { before: VerificationPageEvidence; expectedOutcome: string; actionType: string; executionStatus: string;
    stabilizationTimedOut?: boolean; beforeImageBase64?: string };
  after: VerificationPageEvidence; plan: RecentAction[]; verificationLimits: VerificationLimits; acceptedEffects?: AcceptedEffectContext;
  typedQuery?: string; typedPredicateContext?: string; typedControlEvidence?: ReturnType<typeof typedControlAssessmentEvidence>;
}): DecisionGateRequest {
  const query = `${typedQuery ?? ''} ${pending.expectedOutcome} ${currentObjective}`;
  const beforeSummary = compactEffectPage(pending.before, query);
  const afterSummary = compactEffectPage(after, query);
  return {
  gate: "effect-triage",
  state: {
    objective: currentObjective,
    ...(acceptedEffects ? { acceptedEffects } : {}),
    expectedEffect: pending.expectedOutcome,
    ...(typedPredicateContext ? { typedExpectedPredicate: typedPredicateContext } : {}),
    ...(typedControlEvidence ? { typedControlEvidence } : {}),
    actionType: pending.actionType,
    executionStatus: pending.executionStatus,
    before: beforeSummary,
    after: afterSummary,
    ...(after.nativeTool ? { nativeReadback: nativeReadbackSummary(after.nativeTool) } : {}),
    pageChanged: JSON.stringify(pending.before) !== JSON.stringify(after),
    recentActionTypes: plan.slice(-4).map((item) => ({ action: item.action, status: item.status })),
    evidenceLimitations: {
      beforeContentLimitations: pending.before.content?.limitations ?? ['unknown_coverage'],
      afterContentLimitations: after.content?.limitations ?? ['unknown_coverage'],
      stabilizationTimedOut: Boolean(pending.stabilizationTimedOut),
      preActionFrameAvailable: Boolean(pending.beforeImageBase64),
      beforeTextTruncated: Buffer.byteLength(pending.before.text, 'utf8') > 2_400,
      afterTextTruncated: Buffer.byteLength(after.text, 'utf8') > 2_400,
      beforeFieldsTruncated: pending.before.fields.length > 12,
      afterFieldsTruncated: after.fields.length > 12,
      visualViewportWithinConfiguredBounds:
        after.width <= verificationLimits.maxCaptureWidth && after.height <= verificationLimits.maxCaptureHeight
    }
  },
  questions: {
    verificationPath: {
      type: "choice",
      instructions:
        "Choose what evidence path the reasoning model should use. This is triage only; do not decide whether the task succeeded. Prefer current DOM, accessibility, layout, and structured control evidence. Select visual_needed only when the original objective depends on pixels or when the specific evidence needed to assess this action is not represented in the supplied structured observations. A click, text entry, navigation, changed page, incomplete confidence, or generally complex-looking task is not by itself a reason to request vision. When the structured evidence is incomplete or contradictory but pixels are not necessary, select uncertain so the runtime can investigate or assess available text without forcing screenshot analysis.",
      options: {
        structured_sufficient: "The text and structured page observations are sufficient for reasoning.",
        visual_needed: "The reasoning model must inspect the current page visually because the original objective is pixel-dependent or the specific required state is not represented in current structured evidence.",
        uncertain: "The available structure is incomplete, contradictory, or too weak."
      }
    }
  },
  fallback: "uncertain",
  allowedBranches: ["structured_sufficient", "visual_needed", "uncertain"]
      };
}

export function completionTriageRequest({ currentObjective, proposalThought, quote, page, plan, verificationLimits, acceptedEffects }: {
  currentObjective: string; proposalThought: string; quote: string; page: VerificationPageEvidence;
  plan: RecentAction[]; verificationLimits: VerificationLimits; acceptedEffects?: AcceptedEffectContext;
}): DecisionGateRequest {
  return {
  gate: "completion-triage",
  state: {
    objective: currentObjective,
    ...(acceptedEffects ? { acceptedEffects } : {}),
    proposedDelivery: proposalThought.slice(0, 400),
    quote: quote.slice(0, 240),
    page: compactEffectPage(page, `${quote} ${currentObjective}`),
    ...(page.nativeTool ? { nativeReadback: nativeReadbackSummary(page.nativeTool) } : {}),
    expectedDeliverable: currentObjective,
    recentActionTypes: plan.slice(-4).map(item => ({ action: item.action, status: item.status })),
    evidenceLimitations: {
      contentLimitations: page.content?.limitations ?? ['unknown_coverage'],
      textTruncated: Buffer.byteLength(page.text, 'utf8') > 2_400,
      fieldsTruncated: page.fields.length > 12,
      visualFrameAssessed: false,
      viewportWithinConfiguredBounds: page.width <= verificationLimits.maxCaptureWidth && page.height <= verificationLimits.maxCaptureHeight
    }
  },
  questions: {
    verificationPath: {
      type: "choice",
      instructions: "Choose what evidence path the reasoning model needs to verify the requested delivery. This is triage only; do not decide completion. Prefer current DOM, accessibility, layout, and structured control evidence. Select visual_needed only when the original requested delivery depends on pixels or when the specific evidence required to verify that delivery is not represented in the supplied structured observations. A click, text entry, navigation, changed page, incomplete confidence, or generally complex-looking task is not by itself a reason to request vision. If evidence is incomplete or contradictory but pixels are not necessary, select uncertain so the runtime can investigate or assess available text without forcing screenshot analysis.",
      options: {
        structured_sufficient: "Current text and structured page evidence are sufficient for reasoning.",
        visual_needed: "The reasoning model must inspect the current page image because the requested delivery is pixel-dependent or the specific required state is not represented in current structured evidence.",
        uncertain: "The available evidence may be incomplete or contradictory."
      }
    }
  },
  fallback: "structured_sufficient",
  allowedBranches: ["structured_sufficient", "visual_needed", "uncertain"]
      };
}
