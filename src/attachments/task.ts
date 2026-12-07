import { randomUUID } from 'node:crypto';
import type { AgentPrivateInputs } from '../security/agent_private_input';
import type { AttachmentFinding } from './turn';
import { AttachmentError } from './limits';

export interface AttachmentField {
  source_id: string;
  page?: number;
  label: string;
  reference: string;
}

export function attachmentTaskFields(
  findings: AttachmentFinding[],
  inputs: AgentPrivateInputs
): AttachmentField[] {
  const byLabel = new Map<string, string>();
  const fields = findings.flatMap((finding) =>
    finding.facts.map((fact) => {
      const key = fact.label.normalize('NFC').trim().toLowerCase();
      const reference = byLabel.get(key) ?? inputs.registerAttachmentValue(fact.value);
      byLabel.set(key, reference);
      return {
        source_id: finding.sourceId,
        page: finding.page,
        label: fact.label,
        reference
      };
    })
  );
  if (!fields.length || fields.length > 32) throw new AttachmentError('ATTACHMENT_FIELD_COUNT');
  return fields.map((field) => ({ ...field, label: inputs.sanitizeText(field.label) }));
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

  async matches(evaluate: Evaluator): Promise<boolean> {
    for (const { reference } of this.fields) {
      if (!this.#expected.has(reference)) return false;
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
