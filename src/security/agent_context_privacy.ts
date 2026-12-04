import { createHmac, randomBytes } from 'crypto';
import { domainToASCII, domainToUnicode } from 'url';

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
  return /\b(password|passwd|passcode|pwd|senha|username|user name|userid|user id|login|usuario|secret|segredo|token|apikey|api key|access key|private key|cvv|cvc|pin|otp|totp|mfa|one time code|cpf|cnpj|ssn|social security|social security number|tax id|taxpayer id|national id|identity number|identity document|rg|cnh|pis|pasep|nit|credit|card|cartao|cc number|cc csc|cc exp|email|e mail|phone|tel|telefone|celular|address|endereco|postal|postal code|postcode|zip|zip code|zipcode|cep|passport|passaporte|date of birth|birth date|birthday|dob|data de nascimento|nascimento|bank account|account number|bank routing|routing number|iban|swift code|medical|health|patient|diagnosis|diagnostico|health insurance|insurance number|medical record|prontuario|saude|doenca|alergia)\b/.test(words);
}

/** Validates a Brazilian CPF before treating an unlabelled 11-digit value as PII. */
export function isValidBrazilianCpf(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (!/^\d{11}$/.test(digits) || /^([\d])\1{10}$/.test(digits)) return false;
  const checkDigit = (prefix: string, firstWeight: number) => {
    const sum = [...prefix].reduce((total, digit, index) => total + Number(digit) * (firstWeight - index), 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  return checkDigit(digits.slice(0, 9), 10) === Number(digits[9]) &&
    checkDigit(digits.slice(0, 10), 11) === Number(digits[10]);
}

/** Validates a Brazilian CNPJ using both check digits before treating it as unlabelled PII. */
export function isValidBrazilianCnpj(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const checkDigit = (prefix: string, weights: readonly number[]) => {
    const sum = [...prefix].reduce((total, digit, index) => total + Number(digit) * weights[index], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const firstWeights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const secondWeights = [6, ...firstWeights];
  return checkDigit(digits.slice(0, 12), firstWeights) === Number(digits[12]) &&
    checkDigit(digits.slice(0, 13), secondWeights) === Number(digits[13]);
}

/** Validates a card-like digit sequence with Luhn to avoid redacting arbitrary numbers. */
export function isValidPaymentCardNumber(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (!/^\d{13,19}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index--) {
    let digit = Number(digits[index]);
    if (double) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Accepts explicitly formatted Brazilian numbers; unformatted digit strings are ambiguous. */
export function isValidFormattedBrazilianPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  const national = digits.startsWith('55') && (digits.length === 12 || digits.length === 13) ? digits.slice(2) : digits;
  if (national.length !== 10 && national.length !== 11) return false;
  const areaCode = Number(national.slice(0, 2));
  if (areaCode < 11 || areaCode > 99) return false;
  const subscriber = national.slice(2);
  return subscriber.length === 9 ? subscriber[0] === '9' : /^[2-5]/.test(subscriber);
}

/** Validates IBAN check digits with mod-97 without converting the value to a large integer. */
export function isValidIban(value: string): boolean {
  const iban = value.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  let remainder = 0;
  for (const character of iban.slice(4) + iban.slice(0, 4)) {
    const expanded = character >= 'A' && character <= 'Z' ? String(character.charCodeAt(0) - 55) : character;
    for (const digit of expanded) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

/** Recognizes only a well-formed US SSN shape with unissued area/group/serial ranges excluded. */
export function isValidFormattedUsSsn(value: string): boolean {
  const match = /^(\d{3})-(\d{2})-(\d{4})$/.exec(value);
  if (!match) return false;
  const area = Number(match[1]), group = Number(match[2]), serial = Number(match[3]);
  return area > 0 && area !== 666 && area < 900 && group > 0 && serial > 0;
}

function redactUnlabelledBrazilianCpfs(value: string): string {
  return value.replace(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g, candidate =>
    isValidBrazilianCpf(candidate) ? REDACTED : candidate);
}

function redactUnlabelledBrazilianCnpjs(value: string): string {
  return value.replace(/(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g, candidate =>
    isValidBrazilianCnpj(candidate) ? REDACTED : candidate);
}

function redactUnlabelledPaymentCards(value: string): string {
  return value.replace(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g, candidate =>
    isValidPaymentCardNumber(candidate) ? REDACTED : candidate);
}

function redactUnlabelledBrazilianPhones(value: string): string {
  return value.replace(/(?<!\d)(?:\+55[ -]?)?(?:\([1-9]\d\)|[1-9]\d[ -])\s*(?:9\d{4}|[2-5]\d{3})[ -]?\d{4}(?!\d)/g, candidate =>
    isValidFormattedBrazilianPhone(candidate) ? REDACTED : candidate);
}

function redactUnlabelledIbans(value: string): string {
  return value.replace(/(?<![A-Z0-9])[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]){11,30}(?![A-Z0-9])/gi, candidate =>
    isValidIban(candidate) ? REDACTED : candidate);
}

function redactUnlabelledUsSsns(value: string): string {
  return value.replace(/(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/g, candidate =>
    isValidFormattedUsSsn(candidate) ? REDACTED : candidate);
}

/** Compare only encodings of already protected values; never decode arbitrary
 * page blobs. Prefixes are bounded by the inspected text plus one character,
 * retaining the existing trailing-excerpt guard without caching secrets. */
function privateRepresentations(secret: string, inspectedLength: number): string[] {
  if (secret === REDACTED || !inspectedLength) return [secret];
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
  let replacements = 0;
  for (const secret of [...new Set(protectedValues.filter(Boolean).flatMap(secret => privateRepresentations(secret, value.length)))].sort((a, b) => b.length - a.length)) {
    if (secret === REDACTED) continue;
    // Existing redaction markers are trusted placeholders. Do not recursively
    // redact their letters when a protected value is itself very short.
    const segments = result.split(REDACTED);
    const previousReplacements = replacements;
    for (const segment of segments) {
      for (let index = segment.indexOf(secret); index !== -1; index = segment.indexOf(secret, index + secret.length)) {
        // A one-character secret can match millions of times. Withhold the
        // whole string before allocating a much larger replacement result.
        if (++replacements > 4096) return REDACTED;
      }
    }
    if (replacements !== previousReplacements) result = segments.map(part => part.split(secret).join(REDACTED)).join(REDACTED);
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

const LABELED_CREDENTIAL = /\b(api[_ -]?(?:key|token)|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|senha|user[_ -]?name|user[_ -]?id|login|usu[aá]rio|e-?mail|token|csrf|xsrf|authorization|auth|session(?:[_ -]?id)?|postal(?:[_ -]?code)?|post[_ -]?code|postcode|zip(?:[_ -]?code)?|cep)["']?\s*[:=]\s*(?!(?:["']?(?:\[redacted\]|%5bredacted%5d)["']?)(?:\s|$|[,;&]))(?:"([^"<>]{3,})"|'([^'<>]{3,})'|["']?([^\s"'&,;<>]{3,}))/gi;
const LABELED_ADDRESS = /(^|[\r\n;])(\s*(?:(?:home|billing|shipping|residential|street)\s+)?(?:address|endereço|endereco|logradouro)\s*[:=]\s*)([^;\r\n]{3,}?\S)(\s*)(?=;|\r?\n|$)/gim;
const LABELED_IDENTITY_OR_HEALTH = /(^|[\r\n;|])(\s*(?:date\s+of\s+birth|birth\s+date|birthdate|dob|data\s+de\s+nascimento|nascimento|passport(?:[ _-]?(?:number|no))?|passaporte(?:[ _-]?n[uú]mero)?|document(?:[ _-]?number)|national[ _-]?id|identity[ _-]?number|rg|cnh|pis|pasep|nit|medical[ _-]?record|prontu[aá]rio|health[ _-]?insurance|diagn[oó]stico|diagnosis|allerg(?:y|ies)|alergia)\s*[:=]\s*)([^;\r\n|]{3,}?\S)(\s*)(?=[;|]|\r?\n|$)/gim;
function redactCredentialPatterns(result: string): string {
  return result
    .replace(/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g, REDACTED)
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{12,}|npm_[A-Za-z0-9]{30,})\b/gi, REDACTED)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/gi, REDACTED)
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/-]{8,}/gi, '$1 [redacted]')
    .replace(LABELED_CREDENTIAL, '$1=[redacted]')
    .replace(LABELED_ADDRESS, '$1$2[redacted]$4')
    .replace(LABELED_IDENTITY_OR_HEALTH, '$1$2[redacted]$4');
}

export function redactAgentText(value: string, protectedValues: readonly string[] = []): string {
  const result = redactUnlabelledUsSsns(redactUnlabelledIbans(redactUnlabelledBrazilianPhones(redactUnlabelledPaymentCards(redactUnlabelledBrazilianCnpjs(redactUnlabelledBrazilianCpfs(redactCredentialPatterns(redactKnownValues(value, protectedValues))))))))
    .replace(/https?:\/\/[^\s<>"']+/gi, url => redactAgentUrl(url, protectedValues));
  // Page text and diagnostics may contain encoded values outside a URL. Do
  // not pass through an encoded secret merely because there is no URL parser.
  if (/%[a-f\d]{2}/i.test(result) && protectedValues.some(secret => propertyNameContainsProtectedValue(result, secret))) return REDACTED;
  return result;
}

const CREDENTIAL_QUERY_NAME = /^(?:code|key|api.?key|token|access.?token|refresh.?token|id.?token|authorization|auth|session|session.?id|password|secret|client.?secret|user.?name|user.?id|login|usu[aá]rio|email(?:.?address)?|phone(?:.?number)?|cpf|ssn|address(?:.?line\d?)?|street(?:.?address)?|home.?address|postal.?code|post.?code|postcode|zip(?:.?code)?|cep|passport(?:.?number|.?no)?|passaporte(?:.?numero)?|document.?number|national.?id|identity.?number|rg|cnh|pis|pasep|nit|tax.?id|taxpayer.?id|date.?of.?birth|birth.?date|birthdate|birthday|dob|data.?de.?nascimento|datadenascimento|bank.?account|account.?number|bank.?routing|routing.?number|iban|swift.?code|medical.?record|health.?insurance|insurance.?number|diagnosis|diagnostico|patient|allerg(?:y|ies)|alergia)$/i;
const URL_PRIVACY_DECODE_DEPTH = 8;

/** Inspect valid percent octets even next to malformed syntax. This decoded
 * view is never a navigation target or a replacement public URL. */
function decodeUrlPrivacyLayer(value: string): string {
  return value.replace(/(?:%[a-f\d]{2})+/gi, octets => Buffer.from(octets.replace(/%/g, ''), 'hex').toString('utf8'));
}

function shortPrivateForms(secret: string): string[] {
  if (!secret || secret.length >= 4) return [];
  const bytes = Buffer.from(secret, 'utf8'), base64 = bytes.toString('base64').replace(/=+$/, ''), hex = bytes.toString('hex');
  return [secret, base64, base64.replace(/\+/g, '-').replace(/\//g, '_'), hex, hex.toUpperCase()];
}

/** Raw exports retain hidden markup and CSS, so even a short private value
 * embedded inside a longer token cannot safely be treated as public. */
function rawSourceContainsShortPrivate(value: string, secrets: readonly string[]): boolean {
  const short = secrets.flatMap(shortPrivateForms);
  if (!short.length) return false;
  let current = value;
  for (let depth = 0; depth <= URL_PRIVACY_DECODE_DEPTH; depth++) {
    const form = current.includes('+') ? current.replace(/\+/g, ' ') : current;
    if (short.some(secret => current.includes(secret) || form.includes(secret))) return true;
    const next = decodeUrlPrivacyLayer(current);
    if (next === current) return false;
    current = next;
  }
  return /%[a-f\d]{2}/i.test(current);
}

function redactUrlComponent(value: string, protectedValues: readonly string[], formEncoded = false, strictShort = false): string {
  const short = strictShort ? protectedValues.flatMap(shortPrivateForms) : [];
  let current = value;
  for (let depth = 0; depth <= URL_PRIVACY_DECODE_DEPTH; depth++) {
    if (redactUnlabelledUsSsns(current) !== current || redactUnlabelledIbans(current) !== current || redactUnlabelledPaymentCards(current) !== current || redactUnlabelledBrazilianCnpjs(current) !== current || redactUnlabelledBrazilianCpfs(current) !== current ||
        redactUnlabelledBrazilianPhones(current) !== current) return REDACTED;
    // Short credentials can be concatenated with attacker-controlled text.
    // Word boundaries appropriate for ordinary prose are unsafe for URLs.
    if (short.some(secret => current.includes(secret))) return REDACTED;
    const after = redactCredentialPatterns(redactKnownValues(current, protectedValues));
    if (after !== current) return depth === 0 ? after : REDACTED;
    if (formEncoded && current.includes('+')) {
      const form = current.replace(/\+/g, ' ');
      if (short.some(secret => form.includes(secret))) return REDACTED;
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

/** Property names can carry URL-encoded page data, not only plain text. */
export function redactAgentPropertyName(value: string, protectedValues: readonly string[]): string {
  return redactAgentText(redactUrlComponent(value, protectedValues, true), protectedValues);
}

/** Inspect the known secret separately from generic credential-pattern masking. */
export function propertyNameContainsProtectedValue(value: string, secret: string): boolean {
  let current = value;
  for (let depth = 0; depth <= URL_PRIVACY_DECODE_DEPTH; depth++) {
    if (redactKnownValues(current, [secret]) !== current) return true;
    const form = current.replace(/\+/g, ' ');
    if (redactKnownValues(form, [secret]) !== form) return true;
    const next = decodeUrlPrivacyLayer(current);
    if (next === current) return false;
    if (depth === URL_PRIVACY_DECODE_DEPTH) return true;
    current = next;
  }
  return true;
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
  return redactAgentUrlNested(value, protectedValues, 0);
}

function nestedUrlNeedsRedaction(value: string, protectedValues: readonly string[], nesting: number): boolean {
  let candidate = value;
  for (let depth = 0; depth <= URL_PRIVACY_DECODE_DEPTH; depth++) {
    try {
      // An outer parameter can carry either an absolute URL or a relative
      // route/query. Resolve relative candidates only for inspection, never as
      // a navigation target or replacement for a public value.
      const bareQuery = /^[^/?#=&\s]+=[^\s]*$/.test(candidate);
      const relative = bareQuery || candidate.startsWith('//') || (!/^[a-z][a-z\d+.-]*:/i.test(candidate) && /[?#]/.test(candidate));
      const parsed = relative ? new URL(bareQuery ? `?${candidate}` : candidate, 'https://url-inspection.invalid/') : new URL(candidate);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const inspected = relative ? parsed.href : candidate;
        return nesting >= 4 || redactAgentUrlNested(inspected, protectedValues, nesting + 1) !== inspected;
      }
    } catch { /* Continue decoding only within the bounded inspection budget. */ }
    const decoded = decodeUrlPrivacyLayer(candidate);
    if (decoded === candidate) return false;
    candidate = decoded;
  }
  return /%[a-f\d]{2}/i.test(candidate);
}

function redactAgentUrlNested(value: string, protectedValues: readonly string[], nesting: number): string {
  try {
    const url = new URL(value);
    let changed = Boolean(url.username || url.password);
    url.username = ''; url.password = '';
    // URL hostnames are case-insensitive and normalized to lowercase by URL.
    // Check known encodings too: the original value can have been embedded
    // into a hostname before the browser normalized its casing.
    const unicodeHostname = domainToUnicode(url.hostname).normalize('NFC').toLowerCase();
    if (protectedValues.some(secret => {
      if (!secret) return false;
      const hostnameForm = /[\s/:?#@\\]/u.test(secret) ? '' : domainToASCII(secret);
      return unicodeHostname.includes(secret.normalize('NFC').toLowerCase()) ||
        [...privateRepresentations(secret, url.hostname.length), ...shortPrivateForms(secret), hostnameForm]
        .some(representation => representation && url.hostname.includes(representation.toLowerCase()));
    })) {
      url.hostname = 'redacted.invalid'; changed = true;
    }
    if (url.port && protectedValues.some(secret => shortPrivateForms(secret).some(form => url.port.includes(form)))) {
      url.port = ''; changed = true;
    }
    for (const part of ['pathname', 'hash'] as const) {
      const after = redactUrlComponent(url[part], protectedValues, false, true);
      if (after !== url[part]) { url[part] = after; changed = true; }
    }
    // OAuth and client-side routes can put query parameters in the fragment.
    // A public anchor without parameter syntax remains unchanged.
    if (url.hash) {
      const fragment = url.hash.slice(1);
      const query = fragment.includes('?') ? fragment.slice(fragment.indexOf('?') + 1) : fragment;
      const params = new URLSearchParams(query);
      if ([...params].some(([name, value]) => credentialQueryName(name) ||
          nestedUrlNeedsRedaction(value, protectedValues, nesting))) {
        url.hash = REDACTED;
        changed = true;
      }
    }
    const safeParams = new URLSearchParams();
    let queryChanged = false;
    for (const [name, before] of url.searchParams) {
      const safeName = redactUrlComponent(name, protectedValues, true, true);
      const after = credentialQueryName(name) || nestedUrlNeedsRedaction(before, protectedValues, nesting)
        ? REDACTED : redactUrlComponent(before, protectedValues, true, true);
      safeParams.append(safeName, after);
      queryChanged ||= safeName !== name || after !== before;
    }
    if (queryChanged) { url.search = safeParams.toString(); changed = true; }
    return redactCredentialPatterns(changed ? url.toString() : value);
  } catch { return redactUrlComponent(value, protectedValues, false, true); }
}

/** Opaque replacement for protected property names. Never merge colliding keys. */
export function sanitizeObjectKeys(entries: Array<[string, unknown]>, sanitizeKey: (key: string) => string): Array<[string, unknown]> {
  const reserved = new Set(entries.map(([key]) => key));
  let sequence = 0;
  return entries.map(([key, value]) => {
    if (sanitizeKey(key) === key) return [key, value];
    for (let attempt = 0; attempt < 4096; attempt++) {
      const candidate = `_${String.fromCharCode(97 + sequence % 26)}${Math.floor(sequence++ / 26)}_`;
      if (!reserved.has(candidate) && sanitizeKey(candidate) === candidate) { reserved.add(candidate); return [candidate, value]; }
    }
    throw new Error('Private property redaction capacity unavailable');
  });
}

function redactContextTree(value: unknown, secrets: readonly string[], key = '', redactKeys = true): unknown {
  if (typeof value === 'string') return ['destination', 'form_action'].includes(key) ? redactAgentUrl(value, secrets) : redactAgentText(value, secrets);
  if (Array.isArray(value)) return value.map(item => redactContextTree(item, secrets, '', redactKeys));
  if (value && typeof value === 'object') {
    const entries: Array<[string, unknown]> = Object.entries(value).map(([name, item]) => {
    const safe = redactContextTree(item, secrets, name, redactKeys);
    return [name, name === 'text' && (value as { textPartial?: boolean }).textPartial === true && typeof safe === 'string' ? redactClippedAgentText(safe, secrets) : safe];
    });
    return Object.fromEntries(redactKeys ? sanitizeObjectKeys(entries, name => redactAgentPropertyName(name, secrets)) : entries);
  }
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
  const privateStyleContent = Boolean(inspection && (redactAgentText(inspection.stylesText, secrets) !== inspection.stylesText || rawSourceContainsShortPrivate(inspection.stylesText, secrets)));
  let visiblePrivateValue = privateStyleContent;
  const fields = page.fields.map(field => {
    const raw = String(field.value ?? '');
    const value = isSensitiveAgentField(field) && raw ? REDACTED : redactAgentText(raw, secrets);
    const valueRedacted = value !== raw || value === REDACTED;
    const metadata = redactContextTree(field, secrets, '', false) as FieldLike;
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
  const rawSafe=Boolean(inspection&&inspection.metadataComplete&&inspection.stylesComplete&&inspection.sourceUtf16Units===inspection.markup.length&&inspectionFields.length===0&&!rawSourceContainsShortPrivate(inspection.markup,secrets)&&redactAgentText(inspection.markup,secrets)===inspection.markup&&redactAgentText(inspection.stylesText,secrets)===inspection.stylesText);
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
    const sanitized = redactContextTree(mark, secrets, '', false) as T;
    const raw = mark.value ?? '';
    const value = isSensitiveAgentField(mark) && raw ? REDACTED : redactAgentText(raw, secrets);
    const contextRedacted = value !== raw || JSON.stringify(sanitized) !== JSON.stringify(mark);
    const result = { ...sanitized, ...(mark.value !== undefined ? { value } : {}), ...(value !== raw || value === REDACTED ? { valueRedacted: true } : {}), ...(contextRedacted ? { contextRedacted: true } : {}) };
    interactionWitnesses.set(result, interactionWitnesses.get(mark) ?? interactionWitness(mark.interactionContext, mark.id));
    return result;
  });
}
