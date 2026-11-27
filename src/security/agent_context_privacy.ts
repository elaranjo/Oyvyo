import { createHmac, randomBytes } from 'crypto';

const sessionKey = randomBytes(32);
const REDACTED = '[redacted]';
const sanitizedObservations = new WeakSet<object>();
// Host-only eligibility captured before planner excerpts remove raw counters.
// A mutable declaration or later re-sanitization cannot promote a rejected source.
const rawExportEligibility = new WeakMap<object, boolean>();
const observationPrivateSets = new WeakMap<object, string>();
const interactionWitnesses = new WeakMap<object, string>();
interface FieldLike {
  id?: string | number; name?: string; value?: string; placeholder?: string; type?: string;
  inputType?: string; autocomplete?: string; ariaLabel?: string; text?: string;
  visible?: boolean;
}
export interface AgentObservationPrivacy {
  redactedFieldCount: number;
  textRedacted: boolean;
  urlRedacted: boolean;
  originRedacted?: boolean;
  imageBlocked?: boolean;
  /** Private state identity, never an instruction, prompt field or persisted secret. */
  stateToken?: string;
}
interface PageLike {
  url: string; title: string; text: string; fields: FieldLike[];
  privacy?: AgentObservationPrivacy;
}

export function isSensitiveAgentField(field: FieldLike): boolean {
  const metadata = [field.id, field.name, field.placeholder, field.type, field.inputType, field.autocomplete, field.ariaLabel]
    .filter(Boolean).join(' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = metadata.replace(/[^a-z0-9]+/g, ' ');
  return /\b(password|passwd|passcode|pwd|senha|secret|segredo|token|apikey|api key|access key|private key|cvv|cvc|pin|otp|totp|mfa|one time code|cpf|cnpj|ssn|credit|card|cartao|cc number|cc csc|cc exp|email|e mail|phone|tel|telefone|celular|address|endereco|passport|passaporte)\b/.test(words);
}

/** Compare only encodings of already protected values; never decode arbitrary
 * page blobs. Prefixes are bounded by the inspected text plus one character,
 * retaining the existing trailing-excerpt guard without caching secrets. */
function privateRepresentations(secret: string, inspectedLength: number): string[] {
  if (secret === REDACTED || secret.length < 4 || !inspectedLength) return [secret];
  const bytes = Buffer.from(secret, 'utf8'), limit = inspectedLength + 1;
  const representations = [secret];
  if (inspectedLength >= 8 || Math.ceil(bytes.length * 4 / 3) <= inspectedLength) {
    const standard = bytes.subarray(0, Math.ceil(limit / 4) * 3).toString('base64').slice(0, limit);
    const url = standard.replace(/\+/g, '-').replace(/\//g, '_');
    representations.push(standard, standard.replace(/=+$/, ''), url, url.replace(/=+$/, ''));
  }
  if (inspectedLength >= 8 || bytes.length * 2 <= inspectedLength) {
    const hex = bytes.subarray(0, Math.ceil(limit / 2)).toString('hex').slice(0, limit);
    representations.push(hex, hex.toUpperCase());
  }
  return representations;
}

export function redactKnownValues(value: string, protectedValues: readonly string[]): string {
  let result = value;
  for (const secret of [...new Set(protectedValues.filter(Boolean).flatMap(secret => privateRepresentations(secret, value.length)))].sort((a, b) => b.length - a.length)) {
    if (secret === REDACTED) continue;
    if (secret.length < 4 && /^[\p{L}\p{N}]+$/u.test(secret)) {
      const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'gu'), REDACTED);
    } else result = result.split(secret).join(REDACTED);
    // DOM/AX excerpts may end in a truncated private value. A known prefix at
    // the end of a bounded string is still private, not a new public value.
    if (secret.length >= 8) {
      const prefix = secret.slice(0, 8);
      for (let at = result.indexOf(prefix); at >= 0; at = result.indexOf(prefix, at + 1)) {
        const tail = result.slice(at);
        if (tail.length < secret.length && secret.startsWith(tail)) { result = result.slice(0, at) + REDACTED; break; }
      }
    }
  }
  return result;
}

/** A clipped field may end in fewer than eight private characters. Treat
 * ambiguous short suffixes conservatively only at this declared boundary. */
export function redactClippedAgentText(value: string, protectedValues: readonly string[]): string {
  if (value.endsWith(REDACTED)) return value;
  for (const secret of protectedValues) {
    if (!secret || secret === REDACTED) continue;
    for (let size = Math.min(7, secret.length - 1, value.length); size > 0; size--) {
      if (value.endsWith(secret.slice(0, size))) return value.slice(0, -size) + REDACTED;
    }
  }
  return value;
}

const LABELED_CREDENTIAL = /\b(api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|senha)["']?\s*[:=]\s*(?:"([^"<>]{3,})"|'([^'<>]{3,})'|["']?([^\s"'&,;<>]{3,}))/gi;
function redactCredentialPatterns(result: string): string {
  return result
    .replace(/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g, REDACTED)
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16})\b/g, REDACTED)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED)
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/-]{8,}/gi, '$1 [redacted]')
    .replace(LABELED_CREDENTIAL, '$1=[redacted]');
}

export function redactAgentText(value: string, protectedValues: readonly string[] = []): string {
  return redactCredentialPatterns(redactKnownValues(value, protectedValues))
    .replace(/https?:\/\/[^\s<>"']+/gi, url => redactAgentUrl(url, protectedValues));
}

const CREDENTIAL_QUERY_NAME = /^(?:code|key|api.?key|token|access.?token|refresh.?token|id.?token|authorization|auth|session|session.?id|password|secret|client.?secret|email|phone|cpf|ssn)$/i;
const URL_PRIVACY_DECODE_DEPTH = 8;

/** Inspect valid percent octets even next to malformed syntax. This decoded
 * view is never a navigation target or a replacement public URL. */
function decodeUrlPrivacyLayer(value: string): string {
  return value.replace(/(?:%[a-f\d]{2})+/gi, octets => Buffer.from(octets.replace(/%/g, ''), 'hex').toString('utf8'));
}

function redactUrlComponent(value: string, protectedValues: readonly string[], formEncoded = false): string {
  let current = value;
  for (let depth = 0; depth <= URL_PRIVACY_DECODE_DEPTH; depth++) {
    const after = redactCredentialPatterns(redactKnownValues(current, protectedValues));
    if (after !== current) return depth === 0 ? after : REDACTED;
    if (formEncoded && current.includes('+')) {
      const form = current.replace(/\+/g, ' ');
      if (redactCredentialPatterns(redactKnownValues(form, protectedValues)) !== form) return REDACTED;
    }
    // More opaque layers cannot be classified public within this budget.
    if (depth === URL_PRIVACY_DECODE_DEPTH) return /%[a-f\d]{2}/i.test(current) ? REDACTED : value;
    const next = decodeUrlPrivacyLayer(current);
    if (next === current) return value;
    current = next;
  }
  return REDACTED;
}

function credentialQueryName(value: string): boolean {
  let current = value;
  for (let depth = 0; depth <= URL_PRIVACY_DECODE_DEPTH; depth++) {
    if (CREDENTIAL_QUERY_NAME.test(current)) return true;
    if (depth === URL_PRIVACY_DECODE_DEPTH) return /%[a-f\d]{2}/i.test(current);
    const next = decodeUrlPrivacyLayer(current);
    if (next === current) return false;
    current = next;
  }
  return true;
}

export function redactAgentUrl(value: string, protectedValues: readonly string[] = []): string {
  try {
    const url = new URL(value);
    let changed = Boolean(url.username || url.password);
    url.username = ''; url.password = '';
    if (protectedValues.some(secret => secret.length >= 4 && url.hostname.includes(secret))) { url.hostname = 'redacted.invalid'; changed = true; }
    for (const part of ['pathname', 'hash'] as const) {
      const after = redactUrlComponent(url[part], protectedValues);
      if (after !== url[part]) { url[part] = after; changed = true; }
    }
    const safeParams = new URLSearchParams();
    let queryChanged = false;
    for (const [name, before] of url.searchParams) {
      const safeName = redactUrlComponent(name, protectedValues, true);
      const after = credentialQueryName(name) ? REDACTED : redactUrlComponent(before, protectedValues, true);
      safeParams.append(safeName, after);
      queryChanged ||= safeName !== name || after !== before;
    }
    if (queryChanged) { url.search = safeParams.toString(); changed = true; }
    return redactCredentialPatterns(changed ? url.toString() : value);
  } catch { return redactUrlComponent(value, protectedValues); }
}

function redactContextTree(value: unknown, secrets: readonly string[], key = ''): unknown {
  if (typeof value === 'string') return ['destination', 'form_action'].includes(key) ? redactAgentUrl(value, secrets) : redactAgentText(value, secrets);
  if (Array.isArray(value)) return value.map(item => redactContextTree(item, secrets));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => {
    const safe = redactContextTree(item, secrets, name);
    return [name, name === 'text' && (value as { textPartial?: boolean }).textPartial === true && typeof safe === 'string' ? redactClippedAgentText(safe, secrets) : safe];
  }));
  return value;
}

/** Apply the same private-field redaction to additional DOM/AX evidence.
 * The caller owns the raw fields only for this capture; no secret cache. */
export function sanitizeAgentEvidence<T>(value: T, fields: readonly FieldLike[]): T {
  const secrets = fields.filter(isSensitiveAgentField).map(field => field.value ?? '').filter(Boolean);
  const normalized = secrets.map(secret => secret.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return redactContextTree(value, [...new Set([...secrets, ...normalized])]) as T;
}

interface RawExportInspection {
  schemaVersion:1;documentId:string;mutationEpoch:number;markup:string;sourceUtf16Units:number;
  metadata:Array<FieldLike>;metadataComplete:boolean;sensitiveMetadataComplete?:boolean;stylesText:string;stylesComplete:boolean;
}
function exportInspection(page:PageLike):RawExportInspection|undefined {
  const value=(page as PageLike&{rawExportInspection?:RawExportInspection}).rawExportInspection;
  if(!value||typeof value!=='object'||value.schemaVersion!==1||typeof value.markup!=='string'||value.markup.length>480000||Buffer.byteLength(value.markup)>1920000||
    !Number.isSafeInteger(value.sourceUtf16Units)||value.sourceUtf16Units<value.markup.length||!Number.isSafeInteger(value.mutationEpoch)||value.mutationEpoch<0)return undefined;
  if((value.sensitiveMetadataComplete ?? value.metadataComplete)!==true||typeof value.metadataComplete!=='boolean'||!Array.isArray(value.metadata)||value.metadata.length>128||value.metadata.some(m=>!m||typeof m.name!=='string'||m.name.length>512||typeof m.value!=='string'||m.value.length>4096))throw new Error('Raw export inspection capacity unavailable');
  if(typeof value.stylesText!=='string'||typeof value.stylesComplete!=='boolean')return undefined;
  if(value.stylesText.length+value.markup.length>480000||Buffer.byteLength(value.stylesText)>1920000)throw new Error('Raw export inspection capacity unavailable');
  const stats=(page as PageLike&{documentStats?:{documentId?:unknown;mutationEpoch?:unknown}}).documentStats;
  return stats&&value.documentId===stats.documentId&&value.mutationEpoch===stats.mutationEpoch?value:undefined;
}
/** Host-only redaction inputs. No execution references or inspection payload
 * enter model context; the existing physical-surface capacity still applies. */
export function rawExportInspectionFields(page:PageLike):readonly FieldLike[]{
  const value=exportInspection(page);if(!value)return [];
  const fields=value.metadata.filter(isSensitiveAgentField).filter(m=>m.value);
  const known=new Set(fields.map(m=>m.value));
  for(const match of (value.markup+'\n'+value.stylesText).matchAll(new RegExp(LABELED_CREDENTIAL.source,'gi'))){
    const secret=match[2]??match[3]??match[4];if(known.has(secret))continue;
    if(secret.length>4096||fields.length>=128)throw new Error('Raw export inspection capacity unavailable');
    known.add(secret);fields.push({name:match[1],value:secret,type:'hidden',visible:false});
  }
  return fields;
}

/** The current reader inspects top-level text and form fields. Child roots,
 * inaccessible frames and virtualized/truncated text are not complete raw-file
 * inspection, even when none of the observed values needed redaction. */
function rawSourceInspectionComplete(page: PageLike): boolean {
  const stats = (page as PageLike & { documentStats?: { sourceTextUnits?: unknown; inaccessibleFrames?: unknown; shadowRoots?: unknown;
    possibleVirtualization?: unknown; documentId?: unknown; documentRoots?: unknown } }).documentStats;
  return Boolean(stats && Number.isSafeInteger(stats.sourceTextUnits) && stats.sourceTextUnits === page.text.length &&
    stats.inaccessibleFrames === 0 && stats.shadowRoots === 0 && stats.possibleVirtualization === false &&
    typeof stats.documentId === 'string' && /^[a-f0-9]{32}$/.test(stats.documentId) && Array.isArray(stats.documentRoots) &&
    stats.documentRoots.length === 1 && stats.documentRoots[0] === stats.documentId);
}

/** Raw CDP values stay transient in the trusted host; only this result enters
 * agent context. The session HMAC preserves staleness checks after redaction. */
export function sanitizeAgentObservation<T extends PageLike>(page: T, additionalValues: readonly string[] = []): T & { privacy: AgentObservationPrivacy } {
  const privateSet = additionalValues.length ? createHmac('sha256', sessionKey).update(JSON.stringify([...new Set(additionalValues)].sort())).digest('hex') : '';
  const prior = sanitizedObservations.has(page) ? page.privacy : undefined;
  const hasInspection=Object.hasOwn(page,'rawExportInspection');
  if (prior && !hasInspection && (!additionalValues.length || observationPrivateSets.get(page) === privateSet)) return Object.assign(page, { privacy: prior });
  let inspection:RawExportInspection|undefined,inspectionFields:readonly FieldLike[]=[];
  try{inspection=exportInspection(page);inspectionFields=rawExportInspectionFields(page);}finally{delete(page as PageLike&{rawExportInspection?:unknown}).rawExportInspection;}
  const secrets = [...additionalValues, ...[...page.fields,...inspectionFields].filter(isSensitiveAgentField).map(field => field.value ?? '').filter(Boolean)];
  let redactedFieldCount = 0;
  // Generated CSS content is absent from innerText and has no form-field
  // visibility. Treat recognized protected CSS as potentially visible pixels.
  const privateStyleContent = Boolean(inspection && redactAgentText(inspection.stylesText, secrets) !== inspection.stylesText);
  let visiblePrivateValue = privateStyleContent;
  const fields = page.fields.map(field => {
    const raw = String(field.value ?? '');
    const value = isSensitiveAgentField(field) && raw ? REDACTED : redactAgentText(raw, secrets);
    const valueRedacted = value !== raw || value === REDACTED;
    const metadata = redactContextTree(field, secrets) as FieldLike;
    const contextRedacted = valueRedacted || JSON.stringify(metadata) !== JSON.stringify(field);
    if (contextRedacted) redactedFieldCount++;
    if (contextRedacted && field.type !== 'hidden' && field.visible !== false) visiblePrivateValue = true;
    return { ...metadata, value, valueRedacted, contextRedacted };
  });
  const text = redactAgentText(page.text, secrets);
  const title = redactAgentText(page.title, secrets);
  const url = redactAgentUrl(page.url, secrets);
  const privacy: AgentObservationPrivacy = { redactedFieldCount, textRedacted: text !== page.text || title !== page.title, urlRedacted: url !== page.url };
  try { privacy.originRedacted = new URL(url).origin !== new URL(page.url).origin; }
  catch { privacy.originRedacted = url !== page.url; }
  privacy.imageBlocked = visiblePrivateValue || privacy.textRedacted || privacy.urlRedacted;
  if (prior) {
    privacy.redactedFieldCount = Math.max(privacy.redactedFieldCount, prior.redactedFieldCount);
    privacy.textRedacted ||= prior.textRedacted; privacy.urlRedacted ||= prior.urlRedacted;
    privacy.originRedacted ||= prior.originRedacted; privacy.imageBlocked ||= prior.imageBlocked;
  }
  if (redactedFieldCount || privacy.textRedacted || privacy.urlRedacted || privateStyleContent) {
    privacy.stateToken = createHmac('sha256', sessionKey).update(JSON.stringify([page.url, page.title, page.text, page.fields, privateStyleContent ? inspection?.stylesText : undefined, prior?.stateToken])).digest('hex');
  }
  const sanitized = { ...page, fields, text, title, url, privacy };
  const priorEligibility = rawExportEligibility.get(page);
  const rawSafe=Boolean(inspection&&inspection.metadataComplete&&inspection.stylesComplete&&inspection.sourceUtf16Units===inspection.markup.length&&inspectionFields.length===0&&redactAgentText(inspection.markup,secrets)===inspection.markup&&redactAgentText(inspection.stylesText,secrets)===inspection.stylesText);
  const inspected = priorEligibility === undefined ? rawSourceInspectionComplete(page)&&rawSafe : priorEligibility&&(!hasInspection||rawSafe);
  rawExportEligibility.set(sanitized, inspected && privacy.redactedFieldCount === 0 && !privacy.textRedacted && !privacy.urlRedacted && !privacy.originRedacted && !privacy.imageBlocked);
  sanitizedObservations.add(sanitized);
  observationPrivateSets.set(sanitized, privateSet);
  return sanitized;
}

/** Raw PDF exports cannot use a minimized observation as proof that private
 * values are absent. Only a host-sanitized source with no privacy loss qualifies. */
export function agentPdfSourceAllowed(page: unknown): boolean {
  if (!page || typeof page !== 'object' || !sanitizedObservations.has(page) || rawExportEligibility.get(page) !== true) return false;
  const source = page as PageLike & {privacy?:AgentObservationPrivacy;content?:{structure?:{limitations?:string[]}}};
  const privacy=source.privacy;
  return Boolean(privacy && privacy.redactedFieldCount===0 && privacy.textRedacted===false && privacy.urlRedacted===false &&
    !privacy.originRedacted && !privacy.imageBlocked && !source.content?.structure?.limitations?.includes('protected_data_redacted'));
}

/** The same host provenance and no-redaction rule protects raw HTML/archive exports. */
export function agentPageSourceAllowed(page:unknown):boolean{return agentPdfSourceAllowed(page);}

/** A copied URL needs its own sanitized source identity; private body fields
 * are not exported, but any URL/origin redaction withholds the raw URL. */
export function agentClipboardUrlAllowed(page:unknown):boolean{
  if(!page||typeof page!=='object'||!sanitizedObservations.has(page))return false;
  const source=page as PageLike;
  if(!source.privacy||source.privacy.urlRedacted||source.privacy.originRedacted||Buffer.byteLength(source.url)>8192||/[\p{Cc}\uD800-\uDFFF]/u.test(source.url))return false;
  try{const url=new URL(source.url);return ['http:','https:'].includes(url.protocol)&&Boolean(url.hostname)&&!url.username&&!url.password&&url.hostname!=='redacted.invalid';}catch{return false;}
}

/** OS sharing exports only the current URL, with the same source-redaction
 * guard as clipboard URL copy. The human chooses a destination in the OS menu. */
export function agentShareUrlAllowed(page: unknown): boolean { return agentClipboardUrlAllowed(page); }

interface MarkLike extends FieldLike { interactionContext?: unknown; }
function interactionWitness(context: unknown, id?: string | number): string {
  const sorted = context && typeof context === 'object' ? Object.fromEntries(Object.entries(context).filter(([key]) => key !== 'active').sort(([a], [b]) => a.localeCompare(b))) : null;
  return createHmac('sha256', sessionKey).update(JSON.stringify([id ?? null, sorted])).digest('hex');
}
export function interactionContextMatches(mark: MarkLike, live: unknown): boolean {
  return live !== undefined && (interactionWitnesses.get(mark) ?? interactionWitness(mark.interactionContext, mark.id)) === interactionWitness(live, mark.id);
}
export function sanitizeAgentMarks<T extends MarkLike>(marks: T[], additionalValues: readonly string[] = []): T[] {
  const secrets = [...additionalValues, ...marks.filter(isSensitiveAgentField).map(field => field.value ?? '').filter(Boolean)];
  return marks.map(mark => {
    const sanitized = redactContextTree(mark, secrets) as T;
    const raw = mark.value ?? '';
    const value = isSensitiveAgentField(mark) && raw ? REDACTED : redactAgentText(raw, secrets);
    const contextRedacted = value !== raw || JSON.stringify(sanitized) !== JSON.stringify(mark);
    const result = { ...sanitized, ...(mark.value !== undefined ? { value } : {}), ...(value !== raw || value === REDACTED ? { valueRedacted: true } : {}), ...(contextRedacted ? { contextRedacted: true } : {}) };
    interactionWitnesses.set(result, interactionWitnesses.get(mark) ?? interactionWitness(mark.interactionContext, mark.id));
    return result;
  });
}
