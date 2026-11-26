"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isSensitiveAgentField = isSensitiveAgentField;
exports.redactKnownValues = redactKnownValues;
exports.redactClippedAgentText = redactClippedAgentText;
exports.redactAgentText = redactAgentText;
exports.redactAgentUrl = redactAgentUrl;
exports.sanitizeAgentEvidence = sanitizeAgentEvidence;
exports.sanitizeAgentObservation = sanitizeAgentObservation;
exports.agentPdfSourceAllowed = agentPdfSourceAllowed;
exports.agentPageSourceAllowed = agentPageSourceAllowed;
exports.agentClipboardUrlAllowed = agentClipboardUrlAllowed;
exports.interactionContextMatches = interactionContextMatches;
exports.sanitizeAgentMarks = sanitizeAgentMarks;
const crypto_1 = require("crypto");
const sessionKey = (0, crypto_1.randomBytes)(32);
const REDACTED = '[redacted]';
const sanitizedObservations = new WeakSet();
const observationPrivateSets = new WeakMap();
const interactionWitnesses = new WeakMap();
function isSensitiveAgentField(field) {
    const metadata = [field.id, field.name, field.placeholder, field.type, field.inputType, field.autocomplete, field.ariaLabel]
        .filter(Boolean).join(' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const words = metadata.replace(/[^a-z0-9]+/g, ' ');
    return /\b(password|passwd|passcode|pwd|senha|secret|segredo|token|apikey|api key|access key|private key|cvv|cvc|pin|otp|totp|mfa|one time code|cpf|cnpj|ssn|credit|card|cartao|cc number|cc csc|cc exp|email|e mail|phone|tel|telefone|celular|address|endereco|passport|passaporte)\b/.test(words);
}
function redactKnownValues(value, protectedValues) {
    let result = value;
    for (const secret of [...new Set(protectedValues)].filter(Boolean).sort((a, b) => b.length - a.length)) {
        if (secret === REDACTED)
            continue;
        if (secret.length < 4 && /^[\p{L}\p{N}]+$/u.test(secret)) {
            const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            result = result.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'gu'), REDACTED);
        }
        else
            result = result.split(secret).join(REDACTED);
        // DOM/AX excerpts may end in a truncated private value. A known prefix at
        // the end of a bounded string is still private, not a new public value.
        if (secret.length >= 8) {
            const prefix = secret.slice(0, 8);
            for (let at = result.indexOf(prefix); at >= 0; at = result.indexOf(prefix, at + 1)) {
                const tail = result.slice(at);
                if (tail.length < secret.length && secret.startsWith(tail)) {
                    result = result.slice(0, at) + REDACTED;
                    break;
                }
            }
        }
    }
    return result;
}
/** A clipped field may end in fewer than eight private characters. Treat
 * ambiguous short suffixes conservatively only at this declared boundary. */
function redactClippedAgentText(value, protectedValues) {
    if (value.endsWith(REDACTED))
        return value;
    for (const secret of protectedValues) {
        if (!secret || secret === REDACTED)
            continue;
        for (let size = Math.min(7, secret.length - 1, value.length); size > 0; size--) {
            if (value.endsWith(secret.slice(0, size)))
                return value.slice(0, -size) + REDACTED;
        }
    }
    return value;
}
function redactCredentialPatterns(result) {
    return result
        .replace(/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----/g, REDACTED)
        .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16})\b/g, REDACTED)
        .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED)
        .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/-]{8,}/gi, '$1 [redacted]')
        .replace(/\b(api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|senha)\s*[:=]\s*["']?[^\s"'&,;<>]{3,}/gi, '$1=[redacted]');
}
function redactAgentText(value, protectedValues = []) {
    return redactCredentialPatterns(redactKnownValues(value, protectedValues))
        .replace(/https?:\/\/[^\s<>"']+/g, url => redactAgentUrl(url, protectedValues));
}
function redactAgentUrl(value, protectedValues = []) {
    try {
        const url = new URL(value);
        let changed = Boolean(url.username || url.password);
        url.username = '';
        url.password = '';
        if (protectedValues.some(secret => secret.length >= 4 && url.hostname.includes(secret))) {
            url.hostname = 'redacted.invalid';
            changed = true;
        }
        for (const part of ['pathname', 'hash']) {
            let decoded = url[part];
            try {
                decoded = decodeURIComponent(decoded);
            }
            catch { /* Preserve malformed percent encoding. */ }
            const after = redactCredentialPatterns(redactKnownValues(decoded, protectedValues));
            if (after !== decoded) {
                url[part] = after;
                changed = true;
            }
        }
        const safeParams = new URLSearchParams();
        let queryChanged = false;
        for (const [name, before] of url.searchParams) {
            const safeName = redactCredentialPatterns(redactKnownValues(name, protectedValues));
            const after = /^(?:code|key|api.?key|token|access.?token|refresh.?token|id.?token|authorization|auth|session|session.?id|password|secret|client.?secret|email|phone|cpf|ssn)$/i.test(name) ? REDACTED : redactCredentialPatterns(redactKnownValues(before, protectedValues));
            safeParams.append(safeName, after);
            queryChanged ||= safeName !== name || after !== before;
        }
        if (queryChanged) {
            url.search = safeParams.toString();
            changed = true;
        }
        return redactCredentialPatterns(changed ? url.toString() : value);
    }
    catch {
        return redactCredentialPatterns(redactKnownValues(value, protectedValues));
    }
}
function redactContextTree(value, secrets, key = '') {
    if (typeof value === 'string')
        return ['destination', 'form_action'].includes(key) ? redactAgentUrl(value, secrets) : redactAgentText(value, secrets);
    if (Array.isArray(value))
        return value.map(item => redactContextTree(item, secrets));
    if (value && typeof value === 'object')
        return Object.fromEntries(Object.entries(value).map(([name, item]) => {
            const safe = redactContextTree(item, secrets, name);
            return [name, name === 'text' && value.textPartial === true && typeof safe === 'string' ? redactClippedAgentText(safe, secrets) : safe];
        }));
    return value;
}
/** Apply the same private-field redaction to additional DOM/AX evidence.
 * The caller owns the raw fields only for this capture; no secret cache. */
function sanitizeAgentEvidence(value, fields) {
    const secrets = fields.filter(isSensitiveAgentField).map(field => field.value ?? '').filter(Boolean);
    const normalized = secrets.map(secret => secret.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return redactContextTree(value, [...new Set([...secrets, ...normalized])]);
}
/** Raw CDP values stay transient in the trusted host; only this result enters
 * agent context. The session HMAC preserves staleness checks after redaction. */
function sanitizeAgentObservation(page, additionalValues = []) {
    const privateSet = additionalValues.length ? (0, crypto_1.createHmac)('sha256', sessionKey).update(JSON.stringify([...new Set(additionalValues)].sort())).digest('hex') : '';
    const prior = sanitizedObservations.has(page) ? page.privacy : undefined;
    if (prior && (!additionalValues.length || observationPrivateSets.get(page) === privateSet))
        return Object.assign(page, { privacy: prior });
    const secrets = [...additionalValues, ...page.fields.filter(isSensitiveAgentField).map(field => field.value ?? '').filter(Boolean)];
    let redactedFieldCount = 0;
    let visiblePrivateValue = false;
    const fields = page.fields.map(field => {
        const raw = String(field.value ?? '');
        const value = isSensitiveAgentField(field) && raw ? REDACTED : redactAgentText(raw, secrets);
        const valueRedacted = value !== raw || value === REDACTED;
        const metadata = redactContextTree(field, secrets);
        const contextRedacted = valueRedacted || JSON.stringify(metadata) !== JSON.stringify(field);
        if (contextRedacted)
            redactedFieldCount++;
        if (contextRedacted && field.type !== 'hidden' && field.visible !== false)
            visiblePrivateValue = true;
        return { ...metadata, value, valueRedacted, contextRedacted };
    });
    const text = redactAgentText(page.text, secrets);
    const title = redactAgentText(page.title, secrets);
    const url = redactAgentUrl(page.url, secrets);
    const privacy = { redactedFieldCount, textRedacted: text !== page.text || title !== page.title, urlRedacted: url !== page.url };
    try {
        privacy.originRedacted = new URL(url).origin !== new URL(page.url).origin;
    }
    catch {
        privacy.originRedacted = url !== page.url;
    }
    privacy.imageBlocked = visiblePrivateValue || privacy.textRedacted || privacy.urlRedacted;
    if (prior) {
        privacy.redactedFieldCount = Math.max(privacy.redactedFieldCount, prior.redactedFieldCount);
        privacy.textRedacted ||= prior.textRedacted;
        privacy.urlRedacted ||= prior.urlRedacted;
        privacy.originRedacted ||= prior.originRedacted;
        privacy.imageBlocked ||= prior.imageBlocked;
    }
    if (redactedFieldCount || privacy.textRedacted || privacy.urlRedacted) {
        privacy.stateToken = (0, crypto_1.createHmac)('sha256', sessionKey).update(JSON.stringify([page.url, page.title, page.text, page.fields, prior?.stateToken])).digest('hex');
    }
    const sanitized = { ...page, fields, text, title, url, privacy };
    sanitizedObservations.add(sanitized);
    observationPrivateSets.set(sanitized, privateSet);
    return sanitized;
}
/** Raw PDF exports cannot use a minimized observation as proof that private
 * values are absent. Only a host-sanitized source with no privacy loss qualifies. */
function agentPdfSourceAllowed(page) {
    if (!page || typeof page !== 'object' || !sanitizedObservations.has(page))
        return false;
    const source = page;
    const privacy = source.privacy;
    return Boolean(privacy && privacy.redactedFieldCount === 0 && privacy.textRedacted === false && privacy.urlRedacted === false &&
        !privacy.originRedacted && !privacy.imageBlocked && !source.content?.structure?.limitations?.includes('protected_data_redacted'));
}
/** The same host provenance and no-redaction rule protects raw HTML/archive exports. */
function agentPageSourceAllowed(page) { return agentPdfSourceAllowed(page); }
/** A copied URL needs its own sanitized source identity; private body fields
 * are not exported, but any URL/origin redaction withholds the raw URL. */
function agentClipboardUrlAllowed(page) {
    if (!page || typeof page !== 'object' || !sanitizedObservations.has(page))
        return false;
    const source = page;
    if (!source.privacy || source.privacy.urlRedacted || source.privacy.originRedacted || Buffer.byteLength(source.url) > 8192 || /[\p{Cc}\uD800-\uDFFF]/u.test(source.url))
        return false;
    try {
        const url = new URL(source.url);
        return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password && url.hostname !== 'redacted.invalid';
    }
    catch {
        return false;
    }
}
function interactionWitness(context, id) {
    const sorted = context && typeof context === 'object' ? Object.fromEntries(Object.entries(context).filter(([key]) => key !== 'active').sort(([a], [b]) => a.localeCompare(b))) : null;
    return (0, crypto_1.createHmac)('sha256', sessionKey).update(JSON.stringify([id ?? null, sorted])).digest('hex');
}
function interactionContextMatches(mark, live) {
    return live !== undefined && (interactionWitnesses.get(mark) ?? interactionWitness(mark.interactionContext, mark.id)) === interactionWitness(live, mark.id);
}
function sanitizeAgentMarks(marks, additionalValues = []) {
    const secrets = [...additionalValues, ...marks.filter(isSensitiveAgentField).map(field => field.value ?? '').filter(Boolean)];
    return marks.map(mark => {
        const sanitized = redactContextTree(mark, secrets);
        const raw = mark.value ?? '';
        const value = isSensitiveAgentField(mark) && raw ? REDACTED : redactAgentText(raw, secrets);
        const contextRedacted = value !== raw || JSON.stringify(sanitized) !== JSON.stringify(mark);
        const result = { ...sanitized, ...(mark.value !== undefined ? { value } : {}), ...(value !== raw || value === REDACTED ? { valueRedacted: true } : {}), ...(contextRedacted ? { contextRedacted: true } : {}) };
        interactionWitnesses.set(result, interactionWitnesses.get(mark) ?? interactionWitness(mark.interactionContext, mark.id));
        return result;
    });
}
//# sourceMappingURL=agent_context_privacy.js.map