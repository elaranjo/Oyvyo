import { parseRecoveryInputCatalog, recoveryReentryMatchesCatalog, type RecoveryInputCatalog } from '../core/operational_recovery_inputs';
import { parseOperationalRecoveryCatalog, recoveryReentryMatchesObjective, type OperationalRecoveryEntry, type RecoveryReentryReferences } from '../core/operational_recovery';
import { minimizeCheckpointText, type CheckpointText } from '../core/operational_checkpoint';
import { isBrowserTabTransitionReceipt, type BrowserTabTransitionReceipt } from '../tools/browser_task_contracts';
import { randomUUID } from 'crypto';
import { rawExportInspectionFields, isSensitiveAgentField, isValidBrazilianCpf, isValidBrazilianCnpj, isValidPaymentCardNumber, isValidFormattedBrazilianPhone, isValidIban, isValidFormattedUsSsn, redactAgentUrl, redactAgentText, redactAgentPropertyName, propertyNameContainsProtectedValue, redactKnownValues, redactClippedAgentText, sanitizeAgentEvidence, sanitizeAgentMarks, sanitizeAgentObservation, sanitizeObjectKeys } from './agent_context_privacy';
import type { SidecarAction } from '../core/rust_sidecar_client';
import type { ActionCommand } from '../agents/action_agent';

const REFERENCE = /^\[private-input:v1:([a-f0-9]{32})\]$/;
interface PhysicalTarget {
  once?: (event: 'destroyed', listener: () => void) => unknown;
  on?: (event: 'destroyed', listener: () => void) => unknown;
  isDestroyed?: () => boolean;
}
// Redaction belongs to the physical view lifetime. Execution authority stays
// in each task's entries and is never inherited by a subsequent task.
// Browser-generated form fields can exceed the size allowed for a user-supplied
// execution value. Preserve the original total redaction budget per store.
function checkObservedCapacity(value: string, retained: Set<string>): void {
  if (retained.has(value)) return;
  const bytes = Buffer.byteLength(value);
  if (bytes > 65536 || retained.size >= 128 ||
      bytes + Array.from(retained).reduce((sum, item) => sum + Buffer.byteLength(item), 0) > 128 * 4096) {
    throw new Error('Private observation redaction capacity is unavailable');
  }
}
class PrivateSurface {
  #values = new Set<string>();
  #inherited = new Set<string>();
  #callbacks = new Set<() => void>();
  #destroyed = false;
  #observationBlocked = false;
  constructor(readonly profileId: string, readonly tabId: string) {}
  toJSON(): undefined { return undefined; }
  get values(): readonly string[] { return [...new Set([...this.#values, ...this.#inherited])]; }
  get exposed(): boolean { return this.#values.size > 0 || this.#inherited.size > 0; }
  get destroyed(): boolean { return this.#destroyed; }
  get observationBlocked(): boolean { return this.#observationBlocked; }
  blockObservation(): void { this.#observationBlocked = true; }
  retainObserved(value: string): void {
    try { checkObservedCapacity(value, this.#values); this.retain(value); } catch (error) { this.#observationBlocked = true; throw error; }
  }
  inherit(values: readonly string[]): void {
    const next = new Set([...this.#inherited, ...values.filter(value => !this.#values.has(value))]);
    if (this.#destroyed || this.#observationBlocked || next.size > 256) throw new Error('Private input transition redaction capacity is unavailable');
    this.#inherited = next;
  }
  retain(value: string): void {
    if (!this.#destroyed && this.#inherited.has(value)) return;
    if (this.#destroyed || (!this.#values.has(value) && this.#values.size >= 128)) throw new Error('Private input surface capacity is unavailable');
    this.#values.add(value);
  }
  subscribe(callback: () => void): () => void { this.#callbacks.add(callback); return () => { this.#callbacks.delete(callback); }; }
  destroy(): void {
    this.#destroyed = true; this.#values.clear(); this.#inherited.clear();
    const callbacks = [...this.#callbacks]; this.#callbacks.clear();
    // One owner's cleanup must not prevent other owners from being revoked.
    for (const callback of callbacks) { try { callback(); } catch { /* revocation continues */ } }
  }
}
const historyOnlyImageRestrictions = new WeakSet<object>();
export function imageRestrictedByHistoryOnly(privacy: object): boolean {
  return historyOnlyImageRestrictions.has(privacy);
}
const surfaces = new WeakMap<object, PrivateSurface>();
const references = /\[private-input:v1:[a-f0-9]{32}\]/g;
interface Scope { profileId: string; tabId: string; origin: string; }
interface Entry { value: string; kind: string; ordinal: number; scope: Scope; }
export type RecoveryPrivateInputReference = Readonly<{ kind: 'recovery-private-input-v1' }>;
const recoverySource = (entry: OperationalRecoveryEntry) => JSON.stringify([entry.task_id, entry.objective_revision, entry.revision, entry.record_sha256, entry.objective,
  entry.needs_user_input, entry.stage, entry.disposition, entry.active_owner, entry.budget.action_used, entry.budget.action_limit, entry.budget.planning_used, entry.budget.planning_limit]);
function webOrigin(value: string): string {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.origin : ''; }
  catch { return ''; }
}
export function hasPrivateInputReference(value: string | undefined): boolean { return Boolean(value?.toLowerCase().includes('[private-input:')); }

/** Host-only volatile values. Serialization never exposes the store or scope. */
export class AgentPrivateInputs {
  #scope: Scope;
  #recoveryInputs = new WeakMap<RecoveryPrivateInputReference, { source: string; reentry: RecoveryReentryReferences; target: object; scope: Scope }>();
  #entries = new Map<string, Entry>();
  #closed = false;
  #checkpointRevoked = false;
  #taskId?: string;
  #unwatch?: () => void;
  #target?: object;
  #surface?: PrivateSurface;
  #exposed = false;
  #retainedRedaction = new Set<string>();
  #observationBlocked = false;
  #terminalSeal?: { taskId: string; profileId: string; tabId: string; target: WeakRef<PhysicalTarget> };
  constructor(scope: { profileId: string; tabId: string; url: string }) {
    this.#scope = { profileId: scope.profileId, tabId: scope.tabId, origin: webOrigin(scope.url) };
  }
  toJSON(): undefined { return undefined; }
  get hasValues(): boolean { return this.#entries.size > 0; }
  revoke(): void { this.#closed = true; this.#checkpointRevoked = true; }
  clear(): void { this.#recoveryInputs = new WeakMap(); this.#terminalSeal = undefined; this.#retainedRedaction.clear(); this.#entries.clear(); this.#closed = true; this.#unwatch?.(); this.#unwatch = undefined; this.#target = undefined; this.#surface = undefined; }
  watchDestruction(target: PhysicalTarget, handler: () => void): void {
    if (this.#closed || (this.#target && this.#target !== target) || target.isDestroyed?.()) { this.revoke(); throw new Error('Private input physical target changed'); }
    let surface = surfaces.get(target);
    if (!surface) {
      surface = new PrivateSurface(this.#scope.profileId, this.#scope.tabId);
      const watch = target.once ?? target.on;
      if (!watch) { this.revoke(); throw new Error('Private input target lifecycle is unavailable'); }
      surfaces.set(target, surface);
      watch.call(target, 'destroyed', () => surface!.destroy());
    }
    if (surface.observationBlocked) {
      this.revoke(); throw new Error('Private observation redaction capacity is unavailable');
    }
    if (surface.destroyed || surface.profileId !== this.#scope.profileId || surface.tabId !== this.#scope.tabId) {
      this.revoke(); throw new Error('Private input physical scope changed');
    }
    this.#target = target;
    this.#surface = surface;
    this.#unwatch ??= surface.subscribe(() => { this.revoke(); handler(); });
  }
  /** Host calls after accepting the exact Rust preparation ACK, before destroying this view.
   * Retains redaction only; no reference, target subscription or execution authority survives. */
  sealForTerminalClose(scope: { taskId: string; profileId: string; tabId: string }, target: PhysicalTarget): void {
    if (this.#terminalSeal) {
      if (this.#terminalSeal.taskId === scope.taskId && this.#terminalSeal.profileId === scope.profileId &&
          this.#terminalSeal.tabId === scope.tabId && this.#terminalSeal.target.deref() === target) return;
      throw new Error('Terminal private-input scope changed');
    }
    if (this.#closed || !this.#taskId || scope.taskId !== this.#taskId || scope.profileId !== this.#scope.profileId ||
        scope.tabId !== this.#scope.tabId || target !== this.#target || !this.#surface || this.#surface.destroyed ||
        this.#surface.observationBlocked || target.isDestroyed?.()) throw new Error('Terminal private-input scope is unavailable');
    const retained = new Set([...this.#protectedValues(), ...this.#entries.keys()]);
    if (retained.size > 512) throw new Error('Terminal private-input redaction capacity is unavailable');
    this.#retainedRedaction = retained;
    this.#exposed ||= this.#surface.exposed;
    this.#closed = true;
    this.#entries.clear();
    this.#unwatch?.(); this.#unwatch = undefined; this.#target = undefined; this.#surface = undefined;
    this.#terminalSeal = { ...scope, target: new WeakRef(target) };
    this.#taskId = undefined;
    this.#scope = { profileId: scope.profileId, tabId: scope.tabId, origin: '' };
  }
  #protectedValues(): readonly string[] { return [...new Set([...this.#entries.values()].map(entry => entry.value).concat(this.#surface?.values ?? [], [...this.#retainedRedaction]))]; }
  bindOrigin(url: string): void {
    if (this.#closed) throw new Error('Private input is unavailable');
    if (!this.#scope.origin) {
      this.#scope.origin = webOrigin(url);
      for (const entry of this.#entries.values()) if (!entry.scope.origin && entry.scope.profileId === this.#scope.profileId && entry.scope.tabId === this.#scope.tabId) entry.scope.origin = this.#scope.origin;
    }
  }
  /** Prepare redaction before the physical effect; no execution references or subscription move. */
  prepareTabTransition(scope: { taskId: string; profileId: string; tabId: string; url: string }, target: PhysicalTarget): void {
    if (this.#closed || scope.taskId !== this.#taskId || scope.profileId !== this.#scope.profileId || !scope.tabId.trim() ||
        scope.tabId === this.#scope.tabId || target === this.#target || target.isDestroyed?.()) throw new Error('Private input transition scope is unavailable');
    let surface = surfaces.get(target);
    if (!surface) {
      const watch = target.once ?? target.on;
      if (!watch) throw new Error('Private input target lifecycle is unavailable');
      surface = new PrivateSurface(scope.profileId, scope.tabId); surfaces.set(target, surface);
      watch.call(target, 'destroyed', () => surface!.destroy());
    }
    if (surface.destroyed || surface.observationBlocked || surface.profileId !== scope.profileId || surface.tabId !== scope.tabId) throw new Error('Private input physical scope changed');
    surface.inherit(this.#protectedValues());
  }
  /** Host calls only after accepting Rust's transition receipt and validating the target registry. */
  rebindAfterTabTransition(receipt: BrowserTabTransitionReceipt, url: string, target: PhysicalTarget, handler: () => void): void {
    if (this.#closed || !this.#taskId || !receipt || !isBrowserTabTransitionReceipt(receipt, { before: receipt.before, actionId: receipt.action_id, digest: receipt.command_sha256, targetTabId: receipt.tab_id }) ||
        receipt.before.task_id !== this.#taskId || receipt.before.profile_id !== this.#scope.profileId || receipt.before.tab_id !== this.#scope.tabId ||
        typeof receipt.tab_id !== 'string' || !receipt.tab_id.trim() || Buffer.byteLength(receipt.tab_id) > 128 || /\p{Cc}|[\uD800-\uDFFF]/u.test(receipt.tab_id) ||
        target === this.#target || target.isDestroyed?.()) throw new Error('Private input transition scope is unavailable');
    const retained = new Set([...this.#retainedRedaction, ...(this.#surface?.values ?? [])]);
    if (retained.size > 256) throw new Error('Private input transition redaction capacity is unavailable');
    this.prepareTabTransition({ taskId: this.#taskId, profileId: receipt.before.profile_id, tabId: receipt.tab_id, url }, target);
    // Keep old view redaction alive without revoking the new task if the old view closes.
    this.#exposed ||= this.#surface?.exposed ?? false;
    this.#retainedRedaction = retained;
    this.#unwatch?.(); this.#unwatch = undefined; this.#target = undefined; this.#surface = undefined;
    this.#scope = { profileId: receipt.before.profile_id, tabId: receipt.tab_id, origin: webOrigin(url) };
    this.watchDestruction(target, handler);
  }
  bindTask(taskId: string): void {
    if (this.#closed) throw new Error('Private input is unavailable');
    if (this.#taskId && this.#taskId !== taskId) throw new Error('Private input task scope changed');
    this.#taskId = taskId;
  }
  #add(value: string, kind: string, literal = false, distinct = false): string | undefined {
    if (!value || (!literal && REFERENCE.test(value) && this.#entries.has(value))) return;
    if (Buffer.byteLength(value, 'utf8') > 4096 || this.#closed) throw new Error('Private input is unavailable or exceeds its bound');
    if (!distinct) {
      const existing = [...this.#entries].find(([, entry]) => entry.value === value && entry.scope.profileId === this.#scope.profileId && entry.scope.tabId === this.#scope.tabId && entry.scope.origin === this.#scope.origin);
      if (existing) return existing[0];
    }
    if (this.#entries.size >= 32) throw new Error('Private input capacity exceeded');
    const reference = `[private-input:v1:${randomUUID().replace(/-/g, '')}]`;
    this.#entries.set(reference, { value, kind, ordinal: this.#entries.size + 1, scope: { ...this.#scope } });
    return reference;
  }
  isAttachmentValue(reference: string | undefined): boolean {
    return !!reference && this.#entries.get(reference)?.kind === 'attachment';
  }
  registerAttachmentValue(value: string): string {
    const reference = this.#add(value, 'attachment', true, true);
    if (!reference) throw new Error('Private attachment value is unavailable');
    return reference;
  }
  prepare(text: string): { instruction: string; display: string } {
    if (this.#closed || Buffer.byteLength(text) > 64 * 1024) throw new Error('Private input is unavailable or exceeds its bound');
    // Explicit credential/PII assignments and recognizable credential formats.
    // This is conservative extraction, not universal secret detection.
    const assignment = /\b(password|passwd|senha|user[_ -]?name|user[_ -]?id|login|usu[aá]rio|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|token|secret|segredo|cpf|cnpj|ssn|social security(?: number)?|tax(?:payer)? id|national id|identity number|rg|cnh|pis|pasep|nit|email(?:[_ -]?address)?|e-mail|phone(?:[_ -]?number)?|telefone|celular|address(?:[_ -]?line\d?)?|street[_ -]?address|home[_ -]?address|endereço|endereco|postal(?:[_ -]?code)?|post[_ -]?code|postcode|zip(?:[_ -]?code)?|cep|passport(?:[_ -]?(?:number|no))?|passaporte(?:[_ -]?numero)?|document[_ -]?number|date of birth|birth date|birthday|dob|data de nascimento|bank account|account number|bank routing|routing number|iban|swift code|medical|health|patient|diagnosis|diagnóstico|health insurance|insurance number|medical record|prontuario|saude|doenca|alergia)\s*(?::|=|\bis\b|é(?=\s))\s*/giu;
    for (const match of text.matchAll(assignment)) {
      const start = match.index! + match[0].length, quote = text[start];
      let value: string;
      if (quote === '"' || quote === "'") {
        let end = start + 1;
        while (end < text.length && text[end] !== quote) {
          if (text[end] === '\\' && text[end + 1] === quote) throw new Error('Private input quoted format is ambiguous');
          end++;
        }
        if (end === text.length) throw new Error('Private input quoted format is incomplete');
        value = text.slice(start + 1, end);
      } else {
        value = text.slice(start).split(/[,;\n&]/, 1)[0].trim();
        if (/\s/.test(value)) throw new Error('Private input values containing spaces require quotes');
      }
      this.#add(value, match[1].toLowerCase().normalize('NFD').replace(/[^a-z]/g, ''));
    }
    // Email addresses remain private even when they arrive in unlabelled
    // conversation excerpts rather than an explicitly named form field.
    for (const match of text.matchAll(/\b[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+\b/gi)) {
      this.#add(match[0], 'email');
    }
    for (const match of text.matchAll(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g)) {
      if (isValidBrazilianCpf(match[0])) this.#add(match[0], 'cpf');
    }
    for (const match of text.matchAll(/(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g)) {
      if (isValidBrazilianCnpj(match[0])) this.#add(match[0], 'cnpj');
    }
    for (const match of text.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)) {
      if (isValidPaymentCardNumber(match[0])) this.#add(match[0], 'payment_card');
    }
    for (const match of text.matchAll(/(?<!\d)(?:\+55[ -]?)?(?:\([1-9]\d\)|[1-9]\d[ -])\s*(?:9\d{4}|[2-5]\d{3})[ -]?\d{4}(?!\d)/g)) {
      if (isValidFormattedBrazilianPhone(match[0])) this.#add(match[0], 'phone');
    }
    for (const match of text.matchAll(/(?<![A-Z0-9])[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]){11,30}(?![A-Z0-9])/gi)) {
      if (isValidIban(match[0])) this.#add(match[0], 'iban');
    }
    for (const match of text.matchAll(/(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/g)) {
      if (isValidFormattedUsSsn(match[0])) this.#add(match[0], 'ssn');
    }
    for (const pattern of [/\bBearer\s+([A-Za-z0-9._~+/-]{8,})/gi, /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{12,}|npm_[A-Za-z0-9]{30,})\b/g,
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
      /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g]) {
      for (const match of text.matchAll(pattern)) this.#add(match[1] ?? match[0], 'credential');
    }
    const protectedRefs = [...text.matchAll(references)].filter(match => this.#entries.has(match[0])).map(match => ({ start: match.index!, end: match.index! + match[0].length }));
    const spans: { start: number; end: number; ref: string }[] = [];
    const ordered = [...this.#entries].sort(([, a], [, b]) => Number(b.scope.tabId === this.#scope.tabId && b.scope.origin === this.#scope.origin) - Number(a.scope.tabId === this.#scope.tabId && a.scope.origin === this.#scope.origin));
    for (const [ref, entry] of ordered) {
      for (let at = text.indexOf(entry.value); at >= 0; at = text.indexOf(entry.value, at + Math.max(1, entry.value.length))) {
        if (entry.value.length < 4 && /^[\p{L}\p{N}]+$/u.test(entry.value) &&
          (/[\p{L}\p{N}_]/u.test(text[at - 1] ?? '') || /[\p{L}\p{N}_]/u.test(text[at + entry.value.length] ?? ''))) continue;
        if (protectedRefs.some(span => at < span.end && at + entry.value.length > span.start)) continue;
        spans.push({ start: at, end: at + entry.value.length, ref });
      }
    }
    spans.sort((a, b) => a.start - b.start || b.end - a.end);
    let instruction = '', end = 0;
    for (const span of spans) { if (span.start < end) continue; instruction += text.slice(end, span.start) + span.ref; end = span.end; }
    instruction += text.slice(end);
    // Userinfo is never a reasoning credential transport. It is not converted
    // into authority to navigate with credentials.
    instruction = instruction.replace(/https?:\/\/[^\s<>"']+/g, raw => {
      try { const url = new URL(raw); if (!url.username && !url.password) return raw; url.username = ''; url.password = ''; return url.toString(); }
      catch { return raw; }
    });
    instruction = this.sanitize(instruction);
    return { instruction, display: instruction.replace(references, ref => `[dado privado: ${this.describe(ref)}]`) };
  }
  /** Explicit host re-entry: prepare fresh values locally, never accept a
   * renderer/model's claimed reference. No raw text or source escapes the lease. */
  #recoveryEntry(entry: OperationalRecoveryEntry): OperationalRecoveryEntry {
    const checked = parseOperationalRecoveryCatalog({ schema_version: 1, profile_id: this.#scope.profileId, entries: [entry] }, this.#scope.profileId).entries[0];
    if (!checked.needs_user_input || checked.active_owner || !this.#scope.origin || !this.#target || !this.#surface ||
        this.#closed || this.#surface.destroyed || this.#surface.observationBlocked) throw new Error('Recovery private input is unavailable');
    this.bindTask(checked.task_id);
    return checked;
  }
  /** Explicit values, one per original slot. No secret-pattern inference or
   * editable public objective is needed by the eventual user form. */
  prepareRecoveryValues(entry: OperationalRecoveryEntry, values: readonly string[]): RecoveryPrivateInputReference {
    const checked = this.#recoveryEntry(entry), slots = checked.objective.match(/\[redacted\]/g)?.length ?? 0;
    if (!slots || slots > 32 || !Array.isArray(values) || values.length !== slots ||
        values.some(value => typeof value !== 'string' || !value || Buffer.byteLength(value) > 4096)) throw new Error('Recovery requires one bounded private value per original slot');
    const refs = values.map(value => {
      this.#add(value, 'informação', true);
      const entry = [...this.#entries].find(([, item]) => item.value === value && item.scope.profileId === this.#scope.profileId && item.scope.tabId === this.#scope.tabId && item.scope.origin === this.#scope.origin);
      if (!entry) throw new Error('Recovery private value registration unavailable');
      return entry[0];
    });
    let index = 0;
    return this.#recoveryReference(checked, { objective: checked.objective.replace(/\[redacted\]/g, () => refs[index++]) });
  }
  /** Host-only explicit values for every needed field in one exact source.
   * Public fields are copied from the source, never supplied as editable text. */
  prepareRecoveryFieldValues(entry: OperationalRecoveryEntry, catalog: RecoveryInputCatalog,
    values: readonly { id: string; values: readonly string[] }[]): RecoveryPrivateInputReference {
    const checked = this.#recoveryEntry(entry), source = parseRecoveryInputCatalog(catalog, this.#scope.profileId, checked);
    const required = source.fields.filter(field => field.needs_user_input);
    if (source.availability !== 'available' || !Array.isArray(values) || values.length !== required.length || !required.length) throw new Error('Recovery field values require an exact available source');
    const supplied = Array.from(values);
    if (supplied.some((field, index) => !field || typeof field !== 'object' || Object.keys(field).length !== 2 ||
        !Object.hasOwn(field, 'id') || !Object.hasOwn(field, 'values') || field.id !== required[index].id || !Array.isArray(field.values) ||
        !field.values.length || field.values.length !== (required[index].text.match(/\[redacted\]/g)?.length ?? 0) ||
        Array.from(field.values).some(value => typeof value !== 'string' || !value || Buffer.byteLength(value) > 4096))) throw new Error('Recovery requires bounded values for every original field slot');
    // Validate capacity before mutating the store. On any later failure remove
    // newly minted entries; no partial preparation publishes a lease.
    const previous = new Map(this.#entries);
    const distinct = new Set([...previous.values()].map(item => item.value));
    for (const field of supplied) for (const value of field.values) distinct.add(value);
    if (distinct.size > 32) throw new Error('Private input capacity exceeded');
    try {
      let fieldIndex = 0;
      const fields = source.fields.map(field => {
        if (!field.needs_user_input) return { id: field.id, text: field.text };
        const refs = supplied[fieldIndex++].values.map((value: string) => {
          this.#add(value, 'informação', true);
          const registered = [...this.#entries].find(([, item]) => item.value === value && item.scope.profileId === this.#scope.profileId && item.scope.tabId === this.#scope.tabId && item.scope.origin === this.#scope.origin);
          if (!registered) throw new Error('Recovery private value registration unavailable');
          return registered[0];
        });
        let index = 0;
        return { id: field.id, text: field.text.replace(/\[redacted\]/g, () => refs[index++]) };
      });
      return this.#recoveryReference(checked, { objective: fields[0].text, fields }, source);
    } catch (error) { this.#entries = previous; throw error; }
  }
  prepareRecoveryInput(entry: OperationalRecoveryEntry, text: string): RecoveryPrivateInputReference {
    const checked = this.#recoveryEntry(entry);
    if (hasPrivateInputReference(text)) throw new Error('Recovery private input is unavailable');
    const prepared = this.prepare(text);
    // Checkpoint redaction removes syntax quotes around assigned private
    // values. Normalize ONLY those exact opaque-reference quotes; never infer
    // slot order from arbitrary sanitization or rewrite public wording.
    const quotedReference = /(["'])(\[private-input:v1:[a-f0-9]{32}\])\1/g;
    const unquoted = prepared.instruction.replace(quotedReference, '$2');
    // Existing assignment redaction can retain only the closing syntax quote.
    // Support that exact stored form too, without touching any other text.
    const legacyQuote = prepared.instruction.replace(quotedReference, (_match, quote: string, ref: string) => ref + quote);
    const objective = [prepared.instruction, unquoted, legacyQuote].find(candidate => recoveryReentryMatchesObjective(checked.objective, { objective: candidate }));
    if (!objective) throw new Error('Recovery input must restore the original objective slots');
    return this.#recoveryReference(checked, { objective });
  }
  #recoveryReference(checked: OperationalRecoveryEntry, reentry: RecoveryReentryReferences, catalog?: RecoveryInputCatalog): RecoveryPrivateInputReference {
    const matches = catalog ? recoveryReentryMatchesCatalog(this.#scope.profileId, checked, reentry, catalog) : recoveryReentryMatchesObjective(checked.objective, reentry);
    if (!this.#target || !matches) throw new Error('Recovery input must restore the original slots');
    const minimize = this.checkpointMinimizer({ taskId: checked.task_id, ...this.#scope });
    const fields = reentry.fields ?? [{ id: 'objective', text: reentry.objective }];
    const templates = catalog?.fields ?? [{ id: 'objective', text: checked.objective }];
    if (fields.some((field, index) => minimize(field.text).text !== templates[index].text)) throw new Error('Recovery input must preserve the exact minimized source');
    const reference = Object.freeze({ kind: 'recovery-private-input-v1' as const });
    this.#recoveryInputs.set(reference, { source: recoverySource(checked), reentry: structuredClone(reentry), target: this.#target, scope: { ...this.#scope } });
    try { this.readRecoveryInput(reference, checked, this.#scope); }
    catch (error) { this.#recoveryInputs.delete(reference); throw error; }
    return reference;
  }
  readRecoveryInput(reference: RecoveryPrivateInputReference, entry: OperationalRecoveryEntry, scope: { profileId: string; tabId: string; url?: string }): RecoveryReentryReferences {
    const lease = this.#recoveryInputs.get(reference);
    if (!lease || this.#closed || this.#checkpointRevoked || this.#taskId !== entry.task_id || lease.source !== recoverySource(entry) ||
        !this.#target || lease.target !== this.#target || !this.#surface || this.#surface.destroyed || this.#surface.observationBlocked ||
        (this.#target as PhysicalTarget).isDestroyed?.() || scope.profileId !== this.#scope.profileId || scope.tabId !== this.#scope.tabId ||
        lease.scope.profileId !== this.#scope.profileId || lease.scope.tabId !== this.#scope.tabId || lease.scope.origin !== this.#scope.origin ||
        !this.#scope.origin || scope.url !== undefined && webOrigin(scope.url) !== this.#scope.origin) throw new Error('Recovery private input scope is unavailable');
    const refs = (lease.reentry.fields?.map(field => field.text) ?? [lease.reentry.objective]).flatMap(text => text.match(/\[private-input:v1:[a-f0-9]{32}\]/g) ?? []);
    if (!refs.length || refs.some(ref => {
      const value = this.#entries.get(ref);
      return !value || value.scope.profileId !== this.#scope.profileId || value.scope.tabId !== this.#scope.tabId || value.scope.origin !== this.#scope.origin;
    })) throw new Error('Recovery private references are unavailable');
    return structuredClone(lease.reentry);
  }
  retireRecoveryInput(reference: RecoveryPrivateInputReference): void { this.#recoveryInputs.delete(reference); }
  describe(reference: string): string {
    const entry = this.#entries.get(reference);
    return entry ? `${entry.kind} #${entry.ordinal}` : 'indisponível';
  }
  /** Discover only trusted current capture fields; these values never create
   * executable entries. Physical redaction survives task retirement. */
  #retainSensitiveFields(fields: readonly Parameters<typeof isSensitiveAgentField>[0][]): void {
    if (this.#observationBlocked || this.#surface?.observationBlocked) throw new Error('Private observation redaction capacity is unavailable');
    for (const field of fields) {
      if (!isSensitiveAgentField(field) || !field.value || field.value === '[redacted]') continue;
      try {
        if (this.#closed) throw new Error('Private observation is unavailable');
        for (const value of new Set([field.value, field.value.replace(/\s+/g, ' ').trim()])) {
          if (!value) continue;
          if (this.#surface) this.#surface.retainObserved(value);
          else {
            checkObservedCapacity(value, this.#retainedRedaction);
            this.#retainedRedaction.add(value);
          }
        }
      } catch (error) { this.#observationBlocked = true; throw error; }
    }
  }
  #retainObserved(value: unknown): void {
    if (this.#observationBlocked) throw new Error('Private observation redaction capacity is unavailable');
    if (!this.#surface) return;
    if (this.#surface.observationBlocked) throw new Error('Private observation redaction capacity is unavailable');
    const strings: string[] = [], keys: string[] = [], clipped: string[] = [], visited = new WeakSet<object>();
    const collect = (item: unknown): void => {
      if (typeof item === 'string') { strings.push(item); try { const decoded = decodeURIComponent(item); if (decoded !== item) strings.push(decoded); } catch { /* literal text */ } }
      else if (item && typeof item === 'object' && !visited.has(item)) { visited.add(item); if ((item as any).textPartial === true && typeof (item as any).text === 'string') clipped.push((item as any).text); for (const [key, child] of Object.entries(item)) { keys.push(key); collect(key); collect(child); } }
    };
    collect(value);
    for (const secret of this.#protectedValues()) if (strings.some(text => redactKnownValues(text, [secret]) !== text || (/%[a-f\d]{2}/i.test(text) && propertyNameContainsProtectedValue(text, secret))) || keys.some(key => propertyNameContainsProtectedValue(key, secret)) || clipped.some(text => redactClippedAgentText(text, [secret]) !== text)) this.#surface.retainObserved(secret);
  }
  /** Only current-view evidence, never arbitrary logs or old conversation. */
  sanitizeObserved<T>(value: T): T { this.#retainObserved(value); return sanitizeAgentEvidence(this.sanitize(value), this.#protectedValues().map(value => ({ type: 'password', value }))); }
  #stringSanitizer(): (item: string) => string {
    const protectedValues = this.#protectedValues();
    const fields = protectedValues.map(value => ({ type: 'password', value }));
    const reservedSecrets = protectedValues.filter(hasPrivateInputReference);
    return item => redactKnownValues(item, reservedSecrets).split(/(\[private-input:v1:[a-f0-9]{32}\])/g)
      .map(part => REFERENCE.test(part) && this.#entries.has(part) && !protectedValues.includes(part) ? part : sanitizeAgentEvidence(part, fields)).join('');
  }
  sanitize<T>(value: T): T {
    const sanitizeString = this.#stringSanitizer();
    const protectedValues = this.#protectedValues();
    const sanitizeKey = (key: string) => redactAgentPropertyName(sanitizeString(key), protectedValues);
    const visit = (item: unknown): unknown => {
      // Remove complete/truncated secret spans before splitting references:
      // a secret can itself contain reference syntax plus a prefix/suffix.
      if (typeof item === 'string') return sanitizeString(item);
      if (Array.isArray(item)) return item.map(visit);
      if (item && typeof item === 'object') return Object.fromEntries(sanitizeObjectKeys(Object.entries(item).map(([key, child]) => [key, visit(child)]), sanitizeKey));
      return item;
    };
    return visit(value) as T;
  }
  /** Check a plain wire object without retaining a second copy of its content. */
  isSanitized(value: unknown): boolean {
    const sanitizeString = this.#stringSanitizer(), active = new WeakSet<object>();
    const protectedValues = this.#protectedValues();
    const visit = (item: unknown, trustedScopeId = false): boolean => {
      if (typeof item === 'string') {
        if (sanitizeString(item) === item) return true;
        // Browser scope identifiers are host-generated opaque IDs, not page
        // prose. Generic PII heuristics can mistake the timestamp in a tab ID
        // for a valid payment number. Only exempt the exact host-bound IDs.
        return trustedScopeId && /^[A-Za-z0-9_-]{3,128}$/.test(item) &&
          (item === this.#scope.tabId || item === this.#scope.profileId || item === this.#taskId);
      }
      if (['function', 'symbol', 'bigint'].includes(typeof item)) return false;
      if (!item || typeof item !== 'object') return true;
      if (active.has(item) || (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null)) return false;
      active.add(item);
      try {
        if (Array.isArray(item)) return item.every(child => visit(child));
        return Object.entries(item).every(([key, child]) => redactAgentPropertyName(sanitizeString(key), protectedValues) === key &&
          visit(child, (item === value && ['tabId', 'profileId', 'windowId'].includes(key)) || (key === 'task_id' && child === this.#taskId)));
      } finally { active.delete(item); }
    };
    return visit(value);
  }
  sanitizeText(value: string): string { return redactAgentText(this.sanitize(value)); }
  /** Bound once to task identity, but consult the live protected-value registry
   * on every text. This only minimizes metadata; the SDK still requires a live
   * physical ownership guard and never treats this callback as action authority. */
  checkpointMinimizer(scope: { taskId: string; profileId: string; tabId: string }): (value: string) => CheckpointText {
    const owner = { taskId: scope.taskId, profileId: scope.profileId, tabId: scope.tabId };
    const current = () => {
      if (this.#checkpointRevoked) throw new Error('Checkpoint minimizer scope unavailable');
      const sealed = this.#terminalSeal;
      if (sealed) {
        if (sealed.taskId !== owner.taskId || sealed.profileId !== owner.profileId || sealed.tabId !== owner.tabId) throw new Error('Checkpoint minimizer scope changed');
        return;
      }
      if (this.#closed || !this.#taskId || this.#taskId !== owner.taskId || this.#scope.profileId !== owner.profileId ||
          this.#scope.tabId !== owner.tabId || this.#surface?.destroyed || this.#surface?.observationBlocked ||
          (this.#target as PhysicalTarget | undefined)?.isDestroyed?.()) throw new Error('Checkpoint minimizer scope unavailable');
    };
    current();
    return value => {
      current();
      let source = value;
      let priorRedaction = /\[redacted\]/i.test(value);
      try {
        const decoded = decodeURIComponent(value);
        priorRedaction ||= /\[redacted\]/i.test(decoded);
        if (hasPrivateInputReference(decoded)) source = decoded;
      } catch { /* Keep literal malformed escaping; normal minimization still applies. */ }
      // Retire each complete reference before numeric PII detection can redact
      // a substring of its random identifier and leave a malformed slot.
      const withoutReferences = hasPrivateInputReference(source)
        ? redactKnownValues(source, this.#protectedValues().filter(hasPrivateInputReference)).replace(references, '[redacted]')
        : source;
      const text = this.sanitizeText(withoutReferences);
      // An already minimized field may still have lost information required to
      // continue. Never infer a replacement from a redaction or an expired ref.
      const needsInput = text !== value || priorRedaction || /\[redacted\]/i.test(text) || hasPrivateInputReference(value);
      const minimized = minimizeCheckpointText(source, { text, needs_user_input: needsInput });
      current(); return minimized;
    };
  }

  sanitizeObservation<T extends Parameters<typeof sanitizeAgentObservation>[0]>(page: T): ReturnType<typeof sanitizeAgentObservation<T>> {
    if (this.#terminalSeal) throw new Error('Terminal private-input page observation is unavailable');
    try{this.#retainSensitiveFields([...page.fields,...rawExportInspectionFields(page)]);}catch(error){delete(page as typeof page&{rawExportInspection?:unknown}).rawExportInspection;this.#observationBlocked=true;this.#surface?.blockObservation();throw error;}
    this.#retainObserved(page);
    const safe = sanitizeAgentObservation(page, this.#protectedValues());
    // Preserve the sanitizer's identity brand and state token on repeated reads.
    if (this.#exposed || this.#surface?.exposed) {
      if (!safe.privacy.imageBlocked) historyOnlyImageRestrictions.add(safe.privacy);
      safe.privacy.imageBlocked = true;
    }
    return safe;
  }
  sanitizeMarks<T extends Parameters<typeof sanitizeAgentMarks>[0][number]>(marks: T[]): T[] {
    if (this.#terminalSeal) throw new Error('Terminal private-input page marks are unavailable');
    this.#retainSensitiveFields(marks);
    this.#retainObserved(marks);
    return sanitizeAgentMarks(marks, this.#protectedValues());
  }
  approvalCommand(command: ActionCommand, reference: string | undefined): ActionCommand {
    if (!reference || !hasPrivateInputReference(reference)) return command;
    const label = `[dado privado: ${this.describe(reference)}]`;
    if (command.type === 'replaceText') return { ...command, data: { ...command.data, text: label } };
    if (command.type === 'selectOption') return { ...command, data: { ...command.data, value: label } };
    return command;
  }
  #markExposed(value: string): void { this.#surface?.retain(value); this.#exposed = true; }
  /** Navigation cannot use private input resolution or a minimized URI as
   * authority. Classify an inspection view, never rewrite the destination. */
  publicDestinationAllowed(value: string): boolean {
    if (this.#observationBlocked || this.#surface?.observationBlocked || redactAgentUrl(value, this.#protectedValues()) !== value) return false;
    let current = value;
    for (let depth = 0; depth <= 8; depth++) {
      if (/\[redacted\]|\[private-input:/i.test(current)) return false;
      if (depth === 8) return !/%[a-f\d]{2}/i.test(current);
      const next = current.replace(/(?:%[a-f\d]{2})+/gi, run => Buffer.from(run.replace(/%/g, ''), 'hex').toString('utf8'));
      if (next === current) return true;
      current = next;
    }
    return false;
  }
  resolveCommand(action: SidecarAction, command: ActionCommand, scope: { taskId: string; profileId: string; tabId: string; url: string; fieldOrigin?: string; destinationOrigin?: string; approved: boolean }): ActionCommand {
    const destination = command.type === 'navigate' ? command.data.url : command.type === 'nativeTool' && command.data.tool === 'tab_create' ? command.data.url : undefined;
    if (destination !== undefined && !this.publicDestinationAllowed(destination)) throw new Error('Navigation destination contains protected data');
    if (!hasPrivateInputReference(action.value)) return command;
    const entry = this.#entries.get(action.value ?? '');
    const origin = entry?.scope.origin;
    if (this.#closed || this.#surface?.destroyed || !this.#taskId || scope.taskId !== this.#taskId || !entry || !REFERENCE.test(action.value ?? '') || !scope.approved || !origin ||
      scope.profileId !== this.#scope.profileId || scope.tabId !== this.#scope.tabId || scope.profileId !== entry.scope.profileId || scope.tabId !== entry.scope.tabId || webOrigin(scope.url) !== origin ||
      webOrigin(scope.fieldOrigin ?? '') !== origin || webOrigin(scope.destinationOrigin ?? '') !== origin ||
      !Number.isSafeInteger(action.targetId) || (action.targetId ?? 0) < 1) throw new Error('Private input scope or authorization is unavailable');
    if (action.actionType === 'type' && command.type === 'replaceText') { this.#markExposed(entry.value); return { ...command, data: { ...command.data, text: entry.value } }; }
    if (action.actionType === 'select' && command.type === 'selectOption') { this.#markExposed(entry.value); return { ...command, data: { ...command.data, value: entry.value } }; }
    throw new Error('Private input purpose is not supported');
  }
}
