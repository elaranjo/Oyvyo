import { createHash, randomUUID } from 'node:crypto';
import type { AgentPrivateInputs } from '../security/agent_private_input';
import type { AttachmentFinding } from './turn';
import { AttachmentError } from './limits';

export interface AttachmentField {
  source_id: string;
  page?: number;
  label: string;
  reference: string;
}

export interface ConfirmedAttachmentField {
  sourceId: string;
  label: string;
  page?: number;
  origin: string;
  valueDigest: string;
}
type Evaluator = <T>(expression: string) => Promise<T | undefined>;

/** Keep DOM witnesses in the agent's isolated world. The model only sees references. */
export class AttachmentFieldReadback {
  readonly #key = '__oyvyoAttachment_' + randomUUID().replace(/-/g, '');
  readonly #expected = new Map<string, string>();
  constructor(readonly fields: AttachmentField[]) {}

  async capture(evaluate: Evaluator, reference: string, id: number, value: string): Promise<void> {
    if (!Number.isSafeInteger(id) || !this.fields.some((field) => field.reference === reference))
      throw new AttachmentError('INVALID_ATTACHMENT_TARGET');
    const key = JSON.stringify(this.#key),
      ref = JSON.stringify(reference);
    const captured = await evaluate<boolean>(`(() => {
      const el=window.__oyvyoTargets?.get(${id})?.el;
      if (!el?.isConnected) return false;
      (window[${key}] ??= new Map()).set(${ref},el);
      return true;
    })()`);
    if (!captured) throw new AttachmentError('ATTACHMENT_TARGET_CHANGED');
    this.#expected.set(reference, value);
  }

  async targetAlreadyFilled(evaluate: Evaluator, reference: string, id: number): Promise<boolean> {
    if (!this.#expected.has(reference) || !Number.isSafeInteger(id)) return false;
    const value = await evaluate<string>(`(() => {
      const el = window.__oyvyoTargets?.get(${id})?.el;
      if (!el?.isConnected || window[${JSON.stringify(this.#key)}]?.get(${JSON.stringify(reference)}) !== el) return null;
      return String(el.value ?? el.textContent ?? '').slice(0,4097);
    })()`);
    return value === this.#expected.get(reference);
  }

  async confirm(
    evaluate: Evaluator,
    reference: string,
    origin: string
  ): Promise<ConfirmedAttachmentField | undefined> {
    const field = this.fields.find((item) => item.reference === reference);
    const expected = this.#expected.get(reference);
    if (!field || expected === undefined) return;
    const actual = await evaluate<string>(`(() => {
      const el=window[${JSON.stringify(this.#key)}]?.get(${JSON.stringify(reference)});
      return el?.isConnected ? String(el.value ?? el.textContent ?? '').slice(0,4097) : null;
    })()`);
    if (actual !== expected) return;
    return {
      sourceId: field.source_id,
      page: field.page,
      label: field.label,
      origin,
      valueDigest: createHash('sha256').update(actual).digest('hex')
    };
  }

  async restore(evaluate: Evaluator, confirmed: ConfirmedAttachmentField[]): Promise<void> {
    for (const witness of confirmed) {
      const field = this.fields.find(
        (item) =>
          item.source_id === witness.sourceId &&
          item.page === witness.page &&
          attachmentFieldKey(item.label) === attachmentFieldKey(witness.label)
      );
      // A follow-up may select only the next field's source. The previously
      // confirmed field still has to agree with the restored site's state.
      const reference = field?.reference ?? randomUUID();
      const actual = await evaluate<string>(`(() => {
        if (location.origin !== ${JSON.stringify(witness.origin)}) return null;
        const label = ${JSON.stringify(witness.label)}.trim().toLocaleLowerCase();
        const elements = [...document.querySelectorAll('input,textarea,select')].filter(el =>
          [el.getAttribute('aria-label'), ...Array.from(el.labels ?? [], x => x.textContent), el.name, el.id]
            .some(name => name?.trim().toLocaleLowerCase() === label));
        if (elements.length !== 1) return null;
        const el = elements[0];
        (window[${JSON.stringify(this.#key)}] ??= new Map()).set(${JSON.stringify(reference)}, el);
        return String(el.value ?? '').slice(0,4097);
      })()`);
      if (
        typeof actual !== 'string' ||
        createHash('sha256').update(actual).digest('hex') !== witness.valueDigest
      )
        throw new AttachmentClarification(
          'O campo “' +
            witness.label +
            '” foi preenchido anteriormente, mas o valor não pôde ser confirmado nesta página. Confira o campo antes de continuar.'
        );
      this.#expected.set(reference, actual);
    }
  }

  async matches(evaluate: Evaluator): Promise<boolean> {
    if (this.fields.some((field) => !this.#expected.has(field.reference))) return false;
    for (const reference of this.#expected.keys()) {
      const value = await evaluate<string>(`(() => {
        const el=window[${JSON.stringify(this.#key)}]?.get(${JSON.stringify(reference)});
        if (!el?.isConnected) return null;
        return String(el.value ?? el.textContent ?? '').slice(0,4097);
      })()`);
      if (value !== this.#expected.get(reference)) return false;
    }
    return true;
  }

  async dispose(evaluate: Evaluator): Promise<void> {
    this.#expected.clear();
    await evaluate('delete window[' + JSON.stringify(this.#key) + ']').catch(() => undefined);
  }
}

export class AttachmentClarification extends Error {}

/** Keep comparable values in the task's private memory. Only field references enter action planning. */
export class TaskAttachmentFields {
  private readonly entries = new Map<string, { field: AttachmentField; value: string; name: string }>();
  get fields(): AttachmentField[] {
    return [...this.entries.values()].map((entry) => ({ ...entry.field }));
  }

  reconcile(
    findings: AttachmentFinding[],
    inputs: AgentPrivateInputs,
    preferredId?: string
  ): AttachmentField[] {
    const next = new Map(this.entries);
    for (const finding of findings) {
      for (const fact of finding.facts) {
        const key = attachmentFieldKey(fact.label);
        const previous = next.get(key);
        if (previous?.value === fact.value && (!preferredId || previous.field.source_id === preferredId))
          continue;
        if (
          previous &&
          previous.value !== fact.value &&
          (finding.sourceId !== preferredId || previous.field.source_id === preferredId)
        ) {
          const origin = (name: string, page?: number) => name + (page ? ', p. ' + page : '');
          throw new AttachmentClarification(
            'Qual fonte devo usar para o campo “' +
              fact.label +
              '”? ' +
              origin(previous.name, previous.field.page) +
              ' ou ' +
              origin(finding.name, finding.page) +
              '.'
          );
        }
        next.set(key, {
          value: fact.value,
          name: finding.name,
          field: {
            source_id: finding.sourceId,
            page: finding.page,
            label: inputs.sanitizeText(fact.label),
            reference: previous?.value === fact.value ? previous.field.reference : ''
          }
        });
      }
    }
    if (!next.size || next.size > 32)
      throw new AttachmentClarification('Quais campos da ficha devo preencher?');
    for (const [key, item] of next) {
      if (!item.field.reference) item.field.reference = inputs.registerAttachmentValue(item.value);
      this.entries.set(key, item);
    }
    return this.fields;
  }
}

export const attachmentFieldKey = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
