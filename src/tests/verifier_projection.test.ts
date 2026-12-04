import { describe, it, expect } from 'vitest';
import { verificationPageContext, compactEffectPage, completionQuoteSource, confirmedPublicFieldWriteSource, effectTriageRequest, completionTriageRequest, typedControlAssessmentEvidence } from '../core/verification_evidence';
import { selectPageContent } from '../core/agent_page_content';
const page = (text: string) => ({ ...selectPageContent(text, ''), url: 'https://example.test', title: 'Public', fields: [], width: 800, height: 600, scrollY: 0, scrollHeight: 600 });
describe('Explicit verifier projection coverage', () => {
  it('selects a late fact by task without rewriting original packet coverage', () => {
    const source = page('Generic public details. '.repeat(200) + '\nCobalto amount: 37 café 🦜.');
    const original = structuredClone(source.content);
    const projection = verificationPageContext(source, 'Cobalto amount');
    expect(projection.text).toContain('Cobalto amount: 37 café 🦜.');
    expect(projection.summaryCoverage.text).toMatchObject({ receivedUTF16: source.text.length, selectedUTF16: projection.text.length, partial: true, budgetUTF8: 2400, selection: 'task_relevance' });
    expect(projection.content).toEqual(original); expect(source.content).toEqual(original);
    expect(Buffer.byteLength(projection.text)).toBeLessThanOrEqual(2400);
    const scrolled = verificationPageContext({ ...source, scrollY: 620 }, 'Cobalto amount');
    expect(scrolled.viewport.scrollY).toBe(620);
    expect(scrolled.text).toEqual(projection.text);
    expect(JSON.parse(compactEffectPage(source, 'Cobalto amount'))).toEqual(projection);
  });
  it('preserves text across the document for native PDFs and expanded evidence reads', () => {
    const text = 'Attribution near the beginning. ' + 'Middle of document. '.repeat(240) + 'Closing fact.';
    const ordinary = page(text);
    for (const source of [{ ...ordinary, isPdf: true }, { ...ordinary, ...selectPageContent(text, '', {}, true) }]) {
      const projection = verificationPageContext(source, 'Closing fact');
      expect(projection.text).toBe(text);
      expect(completionQuoteSource(source, 'Attribution near the beginning.', false, 'Closing fact')).toBe('page_text');
      expect(projection.summaryCoverage.text.partial).toBe(false);
    }
  });
  it('projects only current, same-control boolean evidence without native identities', () => {
    const doc = 'a'.repeat(32), identity = `agent-element-v1:${doc}:${'b'.repeat(32)}`;
    const window = { status: 'consistent', document_id: doc, capture_epoch: 1 } as any;
    const fact = { target_id: 10, node_id: identity, value_status: 'unavailable', text_status: 'unavailable', checked: false } as const;
    const before = { window, facts: { schema_version: 1 as const, document_id: doc, capture_epoch: 1, controls: [fact] } };
    const after = structuredClone(before); after.facts.controls[0] = { ...fact, target_id: 42, checked: true } as any;
    const proposal = { schema_version: 1, subject: { kind: 'control', target_id: 10 }, predicate: { kind: 'control_property_equals', property: 'checked', value: { kind: 'boolean', value: true } } } as const;
    const result = typedControlAssessmentEvidence(proposal, before, after);
    expect(result).toEqual({ property: 'checked', before: false, after: true, sameControlObserved: true, evidenceOnly: true });
    expect(JSON.stringify(result)).not.toContain(identity);
    const { checked: _checked, ...unobserved } = after.facts.controls[0];
    void _checked;
    after.facts.controls[0] = unobserved as any;
    expect(typedControlAssessmentEvidence(proposal, before, after)).toMatchObject({ after: null, sameControlObserved: true });
    after.facts.controls[0] = { ...after.facts.controls[0], node_id: `agent-element-v1:${doc}:${'c'.repeat(32)}` };
    expect(typedControlAssessmentEvidence(proposal, before, after)).toMatchObject({ after: null, sameControlObserved: false });
    after.facts.controls[0] = { ...fact, value_status: 'protected' } as any;
    expect(typedControlAssessmentEvidence(proposal, before, after)).toBeUndefined();
    expect(typedControlAssessmentEvidence(proposal, before, undefined)).toBeUndefined();
  });
  it.each(['text', 'value'])('compares complete public %s without exposing observed text', property => {
    const doc = 'a'.repeat(32), identity = `agent-element-v1:${doc}:${'b'.repeat(32)}`;
    const window = { status: 'consistent', document_id: doc, capture_epoch: 1 } as any;
    const fact = { target_id: 10, node_id: identity, value_status: 'complete', text_status: 'complete', text: 'OLD_OBSERVED_TEXT' } as const;
    const before = { window, facts: { schema_version: 1 as const, document_id: doc, capture_epoch: 1, controls: [fact] }, nodes: [{ targetId: 10, nodeId: identity, value: 'OLD_OBSERVED_TEXT' }] };
    const after = structuredClone(before); after.facts.controls[0] = { ...fact, text: 'REQUESTED_PUBLIC_TEXT' } as any; after.nodes[0].value = 'REQUESTED_PUBLIC_TEXT';
    const proposal = { schema_version: 1, subject: { kind: 'control', target_id: 10 }, predicate: { kind: 'control_property_equals', property, value: { kind: 'text', value: { kind: 'public', text: 'REQUESTED_PUBLIC_TEXT' } } } } as any;
    const result = typedControlAssessmentEvidence(proposal, before, after);
    expect(result).toEqual({ property, comparison: 'equals_expected_public_text', before: false, after: true, sameControlObserved: true, evidenceOnly: true });
    expect(JSON.stringify(result)).not.toContain('OLD_OBSERVED_TEXT'); expect(JSON.stringify(result)).not.toContain(identity);
    if (property === 'value') {
      after.nodes = [];
      expect(typedControlAssessmentEvidence(proposal, before, after)).toMatchObject({ after: null });
      after.facts.controls[0] = { ...fact, value_status: 'empty' } as any;
      proposal.predicate.value.value.text = '';
      expect(typedControlAssessmentEvidence(proposal, before, after)).toMatchObject({ after: true });
    }
    after.facts.controls[0] = { ...fact, text_status: 'partial', text: undefined, value_status: 'partial' } as any;
    delete (after.facts.controls[0] as any).text;
    expect(typedControlAssessmentEvidence(proposal, before, after)).toMatchObject({ after: null });
    after.facts.controls[0] = { ...fact, text_status: 'protected', value_status: 'protected', text: undefined } as any;
    delete (after.facts.controls[0] as any).text;
    expect(typedControlAssessmentEvidence(proposal, before, after)).toBeUndefined();
    proposal.predicate.value.value = { kind: 'protected_reference', reference_id: 'private-ref' };
    expect(typedControlAssessmentEvidence(proposal, before, before)).toBeUndefined();
  });
  it('prioritizes the typed public predicate in triage evidence selection', () => {
    const fact = 'Cobalto quota: 37 café 🦜.';
    const source = page('Generic public details. '.repeat(200) + '\n' + fact);
    const request = effectTriageRequest({ currentObjective: 'Inspect the result', pending: { before: source, expectedOutcome: 'The result is shown', actionType: 'click', executionStatus: 'succeeded' }, after: source, plan: [], verificationLimits: { maxCaptureWidth: 1920, maxCaptureHeight: 1200 }, typedQuery: 'Cobalto quota', typedPredicateContext: '{"kind":"text_appears"}' });
    const state = request.state as any;
    expect(JSON.parse(state.after).text).toContain(fact);
    expect(state.typedExpectedPredicate).toBe('{"kind":"text_appears"}');
  });
  it('keeps visual triage under the DOM-first pixel-evidence rule', () => {
    const source = page('Artemis II will test systems for future lunar missions.');
    const limits = { maxCaptureWidth: 1920, maxCaptureHeight: 1200 };
    const effect = effectTriageRequest({ currentObjective: 'Search for a source and summarize its text',
      pending: { before: source, expectedOutcome: 'Google results are visible', actionType: 'click', executionStatus: 'succeeded' },
      after: source, plan: [], verificationLimits: limits });
    const completion = completionTriageRequest({ currentObjective: 'Summarize the source text', proposalThought: '', quote: '', page: source,
      plan: [], verificationLimits: limits });
    for (const request of [effect, completion]) {
      const triage = request.questions.verificationPath;
      expect(triage.instructions).toContain('Prefer current DOM, accessibility, layout, and structured control evidence');
      expect(triage.instructions).toContain('only when the original');
      expect(triage.instructions).toContain('not by itself a reason to request vision');
      if (triage.type !== 'choice') throw new Error('Expected a choice question');
      expect(triage.options.visual_needed).toContain('specific required state');
    }
  });
  it('accepts a quote only from the actual supplied projection and its contiguous source', () => {
    const quote = 'Cobalto amount: 37.';
    const source = page('Generic public details. '.repeat(200) + '\n' + quote);
    expect(completionQuoteSource(source, quote)).toBeUndefined();
    expect(completionQuoteSource(source, quote, false, 'Cobalto amount')).toBe('page_text');
    expect(completionQuoteSource(source, 'Cobalto amount: 99.', false, 'Cobalto amount')).toBeUndefined();
    expect(completionQuoteSource(source, 'cobalto amount: 37.', false, 'Cobalto amount')).toBeUndefined();
    expect(completionQuoteSource(source, quote, false, '', undefined, 'cobalto amount: 37.')).toBeUndefined();
  });
  it('accepts a public field projection only after a matching confirmed type effect in the same observation', () => {
    const source = { ...page('A public form.'), fields: [
      { name: 'Public name', value: 'Ada' },
      { name: 'password', type: 'password', value: 'PRIVATE_FIXTURE' },
    ] };
    const effect = { objectiveRevision: 2, afterGeneration: 8, actionType: 'type', executionStatus: 'succeeded', effect: 'confirmed', impact: 'nonblocking' } as const;
    expect(confirmedPublicFieldWriteSource(source, 'Public name=Ada', 'Public name Ada', effect, 2, 8)).toBe('public_field');
    expect(confirmedPublicFieldWriteSource(source, 'Public name=Ada', 'Public name Ada', undefined, 2, 8)).toBeUndefined();
    expect(confirmedPublicFieldWriteSource(source, 'Public name=Ada', 'Public name Ada', { ...effect, afterGeneration: 7 }, 2, 8)).toBeUndefined();
    expect(confirmedPublicFieldWriteSource(source, 'Public name=Ada', 'Public name Ada', { ...effect, actionType: 'click' }, 2, 8)).toBeUndefined();
    expect(confirmedPublicFieldWriteSource(source, 'password=PRIVATE_FIXTURE', 'password', effect, 2, 8)).toBeUndefined();
  });
  it('declares omitted fields, names and values, preserving redaction without exposing private lengths', () => {
    const source = { ...page('Public'), fields: Array.from({ length: 15 }, (_, index) => ({ name: index === 0 ? 'n'.repeat(200) : index === 1 ? 'apiToken' : `public-${index}`, value: index === 1 ? 'SYNTHETIC_PRIVATE' : index === 2 ? '[redacted]' : 'á'.repeat(100) })) };
    const projection = verificationPageContext(source);
    expect(projection.fields).toHaveLength(12);
    expect(projection.summaryCoverage.fields).toMatchObject({ received: 15, included: 12, omitted: 3 });
    expect(projection.summaryCoverage.fields.items[0]).toMatchObject({ namePartial: true, valuePartial: true, redacted: false });
    expect(projection.summaryCoverage.fields.items[1]).toMatchObject({ redacted: true, valuePartial: false });
    expect(projection.summaryCoverage.fields.items[2].redacted).toBe(true);
    expect(JSON.stringify(projection)).not.toContain('SYNTHETIC_PRIVATE');
    expect(projection.summaryCoverage.fields.items[1]).not.toHaveProperty('valueLength');
  });
  it('includes a late relevant field and its late value instead of the first unrelated fields', () => {
    const fields = Array.from({ length: 30 }, (_, index) => ({ name: `unrelated-${index}`, value: 'Public unrelated value' }));
    fields[29] = { name: 'Cobalto quota', value: 'Common details. '.repeat(40) + '\nCobalto quota: 37 café 🦜.' };
    const source = { ...page('Public index'), fields };
    const original = structuredClone(source);
    const projection = verificationPageContext(source, 'Cobalto quota');
    expect(projection.fields[0]).toContain('Cobalto quota: 37 café 🦜.');
    expect(projection.summaryCoverage.fields).toMatchObject({ received: 30, included: 12, omitted: 18, selection: 'task_relevance' });
    expect(projection.summaryCoverage.fields.items[0]).toMatchObject({ index: 29, valuePartial: true, redacted: false });
    expect(source).toEqual(original);
    expect(new Set(projection.summaryCoverage.fields.items.map(item => item.index)).size).toBe(12);
    for (const field of projection.fields) expect(Buffer.byteLength(field)).toBeLessThanOrEqual(209);
  });
  it('preserves a late field fact beyond the former 16000-unit projection prefix', () => {
    const fact = 'Cobalto quota: 37 café 🦜.';
    const fields = Array.from({ length: 30 }, (_, i) => ({ name: `unrelated-${i}`, value: 'Public irrelevant details.' }));
    fields[29] = { name: 'Cobalto quota', value: 'Public irrelevant details.\n'.repeat(1400) + fact };
    const source = { ...page('Public'), fields };
    const projection = verificationPageContext(source, 'Cobalto quota');
    expect(projection.fields[0]).toContain(fact);
    expect(projection.summaryCoverage.fields).toMatchObject({ received: 30, omitted: 18, selection: 'task_relevance' });
    expect(projection.summaryCoverage.fields.items[0]).toMatchObject({ index: 29, valuePartial: true });
    expect(projection.summaryCoverage.omittedEvidenceIsNotAbsence).toBe(true);
    expect(Buffer.byteLength(projection.fields[0])).toBeLessThanOrEqual(209);
    expect(source.fields[29].value).toContain(fact);
  });
  it('does not rank a protected value as relevant or expose it through selection metadata', () => {
    const fields = Array.from({ length: 20 }, (_, index) => ({ name: `public-${index}`, value: 'Unrelated public fact' }));
    fields[19] = { name: 'apiToken', value: 'Cobalto_SECRET_SYNTHETIC' };
    const result = verificationPageContext({ ...page('Public'), fields }, 'Cobalto_SECRET_SYNTHETIC');
    expect(result.summaryCoverage.fields.items.map(item => item.index)).not.toContain(19);
    expect(result.summaryCoverage.fields).toMatchObject({ selection: 'prefix', omitted: 8 });
    expect(JSON.stringify(result)).not.toContain('Cobalto_SECRET_SYNTHETIC');
  });
  it.each([
    { name: 'public', placeholder: 'Digite sua senha' },
    { name: 'public', autocomplete: 'cc-number' },
    { name: 'public', id: 'cpf' },
    { name: 'public', type: 'email' },
    { name: 'passwordfield' },
  ])('redacts and excludes sensitive values from relevance using metadata: %o', metadata => {
    const fields = Array.from({ length: 20 }, (_, index) => ({ name: `public-${index}`, value: 'Unrelated public fact' }));
    fields[19] = { ...metadata, value: 'Cobalto_SECRET_SYNTHETIC' };
    const late = verificationPageContext({ ...page('Public'), fields }, 'Cobalto_SECRET_SYNTHETIC');
    expect(late.summaryCoverage.fields.items.map(item => item.index)).not.toContain(19);
    expect(JSON.stringify(late)).not.toContain('Cobalto_SECRET_SYNTHETIC');
    const visible = verificationPageContext({ ...page('Public'), fields: [fields[19]] }, 'Cobalto_SECRET_SYNTHETIC');
    expect(visible.fields[0]).toContain('[redacted]');
    expect(visible.summaryCoverage.fields.items[0].redacted).toBe(true);
    expect(JSON.stringify(visible)).not.toContain('Cobalto_SECRET_SYNTHETIC');
  });
  it('normalizes accents while choosing late names and preserves prefix order without matches', () => {
    const fields = Array.from({ length: 15 }, (_, index) => ({ name: `unrelated-${index}`, value: 'Public' }));
    fields[14] = { name: 'Confirmação Âmbar', value: 'Disponível' };
    const source = { ...page('Public'), fields };
    expect(verificationPageContext(source, 'confirmacao ambar').summaryCoverage.fields.items[0].index).toBe(14);
    const missing = verificationPageContext(source, 'NoSuchField');
    expect(missing.summaryCoverage.fields.items.map(item => item.index)).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(missing.summaryCoverage.omittedEvidenceIsNotAbsence).toBe(true);
  });
  it('declares url/title and UTF8 text cuts without splitting valid Unicode', () => {
    const source = { ...page('🦜'.repeat(800)), url: 'https://example.test/' + '🦜'.repeat(200), title: '🦜'.repeat(100) };
    const projection = verificationPageContext(source);
    expect(projection.summaryCoverage).toMatchObject({ urlPartial: true, titlePartial: true, text: { partial: true } });
    for (const [text, budget] of [[projection.url, 500], [projection.title, 240], [projection.text, 2400]] as const) {
      expect(Buffer.byteLength(text)).toBeLessThanOrEqual(budget);
      expect(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(text))).toBe(text);
    }
    const triage = effectTriageRequest({ currentObjective: 'Inspect the public fact', pending: { before: source, expectedOutcome: 'Fact remains observable', actionType: 'wait', executionStatus: 'succeeded' }, after: source, plan: [], verificationLimits: { maxCaptureWidth: 1920, maxCaptureHeight: 1200 } });
    expect((triage.state as any).evidenceLimitations).toMatchObject({ beforeTextTruncated: true, afterTextTruncated: true });
  });
  it('preserves exact short text and makes a missing query match no assertion of absence', () => {
    const source = page('Public short café 🦜.');
    expect(verificationPageContext(source).text).toBe(source.text);
    const long = verificationPageContext(page('Known public details '.repeat(200)), 'NoSuchFact');
    expect(long.text).not.toContain('NoSuchFact');
    expect(long.summaryCoverage.omittedEvidenceIsNotAbsence).toBe(true);
    expect(long.summaryCoverage.text.partial).toBe(true);
  });
});
