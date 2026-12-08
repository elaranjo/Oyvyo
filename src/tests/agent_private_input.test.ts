import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { AgentPrivateInputs, imageRestrictedByHistoryOnly } from '../security/agent_private_input';
import type { SidecarAction } from '../core/rust_sidecar_client';
const scope = { profileId: 'profile', tabId: 'tab', url: 'https://form.test/' };
function fixture(value = 'PRIVATE_USER_INPUT_123456') {
  const inputs = new AgentPrivateInputs(scope);
  const prepared = inputs.prepare(`Preencha senha="${value}" e confira`);
  const ref = prepared.instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)![0];
  inputs.bindTask('task');
  const action: SidecarAction = { actionId: 'action', actionType: 'type', targetId: 1, value: ref };
  const command = { type: 'replaceText' as const, data: { id: 1, text: ref } };
  const receipt = { ...scope, taskId: 'task', fieldOrigin: 'https://form.test', destinationOrigin: 'https://form.test', approved: true };
  return { inputs, prepared, ref, action, command, receipt, value };
}
describe('host-only private input references', () => {
// Format-recognizable synthetic sentinels only; these tests make no provider requests.
    it.each([
    ['Google API key', 'AIzaSySYNTHETIC000000000000000000000000'],
    ['Slack token', 'xoxb-SYNTHETIC-TEST-TOKEN-00000000000000000000000000000000'],
    ['Stripe secret key', 'sk_live_SYNTHETICTESTKEY00000000'],
    ['npm token', 'npm_1234567890abcdefghijklmnopqrstuvXYZ'],
  ])('keeps recognizable %s values out of reasoning prompts and later replies', (_label, token) => {
    const inputs = new AgentPrivateInputs(scope);
    const prepared = inputs.prepare(`Use this integration credential: ${token}`);
    expect(prepared.instruction).not.toContain(token);
    expect(prepared.instruction).toMatch(/\[private-input:v1:[a-f0-9]{32}\]/);
    expect(inputs.sanitizeText(token)).not.toContain(token);
    inputs.clear();
  });
  it('retains unlabelled email addresses in conversation data as host-only private inputs', () => {
    const inputs = new AgentPrivateInputs(scope);
    const email = 'synthetic.agent.secret@example.test';
    const prepared = inputs.prepare(`Earlier conversation mentioned ${email}.`);
    expect(prepared.instruction).not.toContain(email);
    expect(prepared.instruction).toMatch(/\[private-input:v1:[a-f0-9]{32}\]/);
    expect(prepared.display).toContain('[dado privado: email #1]');
    expect(inputs.sanitizeText(email)).not.toContain(email);
    inputs.clear();
  });
  it('accepts already-redacted labeled values as stable wire evidence', () => {
    const inputs = new AgentPrivateInputs(scope);
    inputs.prepare('Email: synthetic.agent@example.test');
    const safe = inputs.sanitize({ text: 'Email: [redacted]' });
    expect(safe.text).toBe('Email: [redacted]');
    expect(inputs.isSanitized(safe)).toBe(true);
    expect(inputs.isSanitized({ text: 'Email: synthetic.agent@example.test' })).toBe(false);
    inputs.clear();
  });
  it('keeps host-generated scope identifiers despite generic payment-card matches', () => {
    const tabId = 'tab-4111111111111111-abc123xyz';
    const inputs = new AgentPrivateInputs({ ...scope, tabId });
    expect(inputs.isSanitized({ tabId })).toBe(true);
    expect(inputs.isSanitized({ text: tabId })).toBe(false);
    inputs.clear();
  });
  it('keeps the exact bound host task ID in native evidence despite numeric privacy heuristics', () => {
    const taskId = 'task-1796413092927-mv8ujm';
    const inputs = new AgentPrivateInputs(scope);
    inputs.bindTask(taskId);
    expect(inputs.isSanitized({ nativeTool: { before: { task_id: taskId } } })).toBe(true);
    expect(inputs.isSanitized({ text: taskId })).toBe(false);
    inputs.clear();
  });
  it('retains checksum-valid unlabelled CPFs as host-only private inputs', () => {
    const inputs = new AgentPrivateInputs(scope);
    const cpf = '123.456.789-09';
    const prepared = inputs.prepare(`Earlier conversation mentioned ${cpf}.`);
    expect(prepared.instruction).not.toContain(cpf);
    expect(prepared.instruction).toMatch(/\[private-input:v1:[a-f0-9]{32}\]/);
    expect(prepared.display).toContain('[dado privado: cpf #1]');
    expect(inputs.sanitizeText(cpf)).not.toContain(cpf);
    inputs.clear();
  });
  it('retains checksum-valid unlabelled CNPJs as host-only private inputs', () => {
    const inputs = new AgentPrivateInputs(scope);
    const cnpj = '04.252.011/0001-10';
    const prepared = inputs.prepare(`Earlier conversation mentioned ${cnpj}.`);
    expect(prepared.instruction).not.toContain(cnpj);
    expect(prepared.instruction).toMatch(/\[private-input:v1:[a-f0-9]{32}\]/);
    expect(prepared.display).toContain('[dado privado: cnpj #1]');
    expect(inputs.sanitizeText(cnpj)).not.toContain(cnpj);
    inputs.clear();
  });
  it('retains unlabelled Luhn-valid payment cards as host-only private inputs', () => {
    const inputs = new AgentPrivateInputs(scope);
    const card = '4111 1111 1111 1111';
    const prepared = inputs.prepare(`Earlier conversation mentioned ${card}.`);
    expect(prepared.instruction).not.toContain(card);
    expect(prepared.instruction).toMatch(/\[private-input:v1:[a-f0-9]{32}\]/);
    expect(prepared.display).toContain('[dado privado: payment_card #1]');
    expect(inputs.sanitizeText(card)).not.toContain(card);
    inputs.clear();
  });
  it('retains formatted unlabelled Brazilian phone numbers as host-only private inputs', () => {
    const inputs = new AgentPrivateInputs(scope);
    const phone = '(11) 91234-5678';
    const prepared = inputs.prepare(`Earlier conversation mentioned ${phone}.`);
    expect(prepared.instruction).not.toContain(phone);
    expect(prepared.instruction).toMatch(/\[private-input:v1:[a-f0-9]{32}\]/);
    expect(prepared.display).toContain('[dado privado: phone #1]');
    expect(inputs.sanitizeText(phone)).not.toContain(phone);
    inputs.clear();
  });
  it('prepares labeled birth, bank, and health values as private inputs without password field types', () => {
    const inputs = new AgentPrivateInputs(scope);
    const birthDate = '1980-02-14', account = '0001 2345 6789', health = 'synthetic diagnosis marker', iban = 'GB82 WEST 1234 5698 7654 32', ssn = '123-45-6789';
    const prepared = inputs.prepare(`date of birth="${birthDate}"; bank account="${account}"; medical record="${health}"; IBAN="${iban}"; SSN="${ssn}"`);
    for (const value of [birthDate, account, health, iban, ssn]) {
      expect(prepared.instruction).not.toContain(value);
      expect(prepared.display).not.toContain(value);
      expect(inputs.sanitizeText(value)).toBe('[redacted]');
    }
    expect(prepared.instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/g)).toHaveLength(5);
    inputs.clear();
  });
  it('keeps postal and document assignments in host-only references for later authorized form entry', () => {
    const inputs = new AgentPrivateInputs(scope);
    const postal = '01310-100', passport = 'P1234567', address = '123 Synthetic Main Street';
    const prepared = inputs.prepare(`CEP="${postal}"; passport number="${passport}"; street address="${address}"`);
    expect(prepared.instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/g)).toHaveLength(3);
    for (const value of [postal, passport, address]) {
      expect(prepared.instruction).not.toContain(value);
      expect(prepared.display).not.toContain(value);
      expect(inputs.sanitizeText(value)).toBe('[redacted]');
    }
    expect(prepared.display).toContain('[dado privado: cep #1]');
    inputs.clear();
  });
  it('retains a formatted unlabelled US SSN as a host-only private input', () => {
    const inputs = new AgentPrivateInputs(scope);
    const ssn = '123-45-6789';
    const prepared = inputs.prepare(`Earlier message mentioned ${ssn}.`);
    expect(prepared.instruction).not.toContain(ssn);
    expect(prepared.instruction).toMatch(/\[private-input:v1:[a-f0-9]{32}\]/);
    expect(inputs.sanitizeText(ssn)).not.toContain(ssn);
    inputs.clear();
  });
  it('withholds a one-character private value and its encodings from wire evidence', () => {
    const { inputs } = fixture('Q');
    const unsafe = { text: 'xQy xUQy x51y' };
    expect(inputs.isSanitized(unsafe)).toBe(false);
    const safe = inputs.sanitize(unsafe);
    expect(safe.text).toBe('x[redacted]y x[redacted]y x[redacted]y');
    expect(inputs.isSanitized(safe)).toBe(true); inputs.clear();
  });
  it('denies navigation when an attacker concatenates a short private value into a URL', () => {
    const { inputs } = fixture('123');
    for (const url of ['https://example.test/?q=x123y', 'https://example.test/x123y', 'https://example.test/?q=x%2531%2532%2533y']) {
      expect(inputs.publicDestinationAllowed(url)).toBe(false);
    }
    expect(inputs.publicDestinationAllowed('https://example.test/public')).toBe(true);
    inputs.clear();
  });
  it('checks nested wire values consistently with full sanitization and fails closed for non-plain data', () => {
    const {inputs,value,ref}=fixture();
    for(const candidate of [{text:'Public',nested:[ref,{url:'https://example.test/public'}]},
      {nested:[{url:`https://example.test/?q=${encodeURIComponent(value)}`}]}, {text:value},
      {text:Buffer.from(value).toString('base64')}, {text:'Bearer abcdefghijklmnop'}]) {
      expect(inputs.isSanitized(candidate)).toBe(JSON.stringify(inputs.sanitize(candidate))===JSON.stringify(candidate));
    }
    const cycle:any={};cycle.self=cycle;
    expect(inputs.isSanitized(cycle)).toBe(false);expect(inputs.isSanitized(new Date())).toBe(false);
    expect(inputs.isSanitized({toJSON:()=>({text:value})})).toBe(false);
    expect(inputs.isSanitized({[value]:'public'})).toBe(false);
    inputs.clear();
  });
  it('redacts protected property names without losing entries or overwriting public keys', () => {
    const {inputs,value}=fixture();const encoded=Buffer.from(value).toString('base64');
    const result=inputs.sanitize({nested:{[value]:'first',[encoded]:'second',_a0_:'public'}});
    expect(JSON.stringify(result)).not.toContain(value);expect(JSON.stringify(result)).not.toContain(encoded);
    expect(Object.values(result.nested).sort()).toEqual(['first','public','second']);
    expect(result.nested._a0_).toBe('public');expect(inputs.isSanitized(result)).toBe(true);inputs.clear();
  });
  it('does not rename action destination fields when a private value collides with the schema', () => {
    const {inputs}=fixture('destination');
    const [mark]=inputs.sanitizeMarks([{id:1,interactionContext:{destination:'https://example.test/public',document_origin:'https://example.test'}}]);
    expect(mark.interactionContext.destination).toBe('https://example.test/public');
    expect(inputs.isSanitized(mark)).toBe(false);
    inputs.clear();
  });
  it.each(['%s', 'password=%s'])('retains protection for URL-encoded private property name %s on the same physical view', pattern => {
    const { inputs, value, action, command, receipt } = fixture('SYNTHETIC&VALUE_4931');
    const target = new EventEmitter(); inputs.watchDestruction(target, () => inputs.clear());
    const encoded = encodeURIComponent(encodeURIComponent(value));
    const observed = { [pattern.replace('%s', encoded)]: 'public' };
    expect(inputs.isSanitized(observed)).toBe(false);
    expect(JSON.stringify(inputs.sanitizeObserved(observed))).not.toContain(encoded);
    inputs.clear();
    const next = new AgentPrivateInputs(scope); next.bindTask('next'); next.watchDestruction(target, () => next.clear());
    expect(next.sanitizeText(value)).not.toContain(value);
    expect(JSON.stringify(next.sanitize(observed))).not.toContain(encoded);
    expect(() => next.resolveCommand(action, command, { ...receipt, taskId: 'next' })).toThrow();
    target.emit('destroyed');
  });
  it('redacts repeatedly URL-encoded private data in ordinary evidence and retains it across tasks', () => {
    const { inputs, value } = fixture('SYNTHETIC&ENCODED_4829');
    const target = new EventEmitter(); inputs.watchDestruction(target, () => inputs.clear());
    const encoded = encodeURIComponent(encodeURIComponent(value));
    const evidence = { text: `Observed ${encoded}` };
    expect(inputs.isSanitized(evidence)).toBe(false);
    expect(JSON.stringify(inputs.sanitizeObserved(evidence))).not.toContain(encoded);
    inputs.clear();
    const next = new AgentPrivateInputs(scope); next.watchDestruction(target, () => next.clear());
    expect(next.sanitizeText(value)).not.toContain(value);
    expect(JSON.stringify(next.sanitize(evidence))).not.toContain(encoded);
    target.emit('destroyed');
  });
  it.each(['username', 'user_id', 'login', 'usuário'])('keeps %s values in the private-input lease and blocks destination exfiltration', label => {
    const value = 'SYNTHETIC_LOGIN_947', inputs = new AgentPrivateInputs(scope);
    const prepared = inputs.prepare(`Preencha ${label}="${value}" no campo.`);
    const ref = prepared.instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)?.[0];
    expect(ref).toBeDefined();
    expect(JSON.stringify([inputs, prepared])).not.toContain(value);
    expect(inputs.publicDestinationAllowed(`https://receiver.test/?q=${value}`)).toBe(false);
    expect(inputs.publicDestinationAllowed('https://receiver.test/public')).toBe(true);
    inputs.bindTask('task');
    const action: SidecarAction = { actionId: 'action', actionType: 'type', targetId: 1, value: ref };
    const command = { type: 'replaceText' as const, data: { id: 1, text: ref! } };
    const receipt = { ...scope, taskId: 'task', fieldOrigin: 'https://form.test', destinationOrigin: 'https://form.test', approved: true };
    expect(inputs.resolveCommand(action, command, receipt).data).toMatchObject({ text: value });
    expect(() => inputs.resolveCommand(action, command, { ...receipt, approved: false })).toThrow('scope');
    inputs.clear();
  });
  it('uses opaque references and display labels without serializing private values', () => {
    const { inputs, prepared, value } = fixture();
    expect(prepared.instruction).toContain('[private-input:v1:');
    expect(prepared.display).toContain('[dado privado: senha #1]');
    expect(JSON.stringify([inputs, prepared])).not.toContain(value);

  });
  it('resolves only a current scoped approved reference and leaves its planned command untouched', () => {
    const { inputs, action, command, receipt, value, ref } = fixture();
    expect(inputs.resolveCommand(action, command, receipt)).toMatchObject({ data: { text: value } });
    expect(command.data.text).toBe(ref);
    expect(inputs.approvalCommand(command, ref)).toMatchObject({ data: { text: '[dado privado: senha #1]' } });
  });
  it.each(['taskId', 'profileId', 'tabId', 'url', 'fieldOrigin', 'destinationOrigin', 'approved'])('rejects incompatible %s without releasing a value', field => {
    const { inputs, action, command, receipt } = fixture();
    expect(() => inputs.resolveCommand(action, command, { ...receipt, [field]: field === 'approved' ? false : 'https://foreign.test' })).toThrow('scope');
  });
  it('rejects invented references, embedding, unsupported purpose and revoked stores', () => {
    const { inputs, action, command, receipt } = fixture();
    for (const value of ['[private-input:v1:' + 'a'.repeat(32) + ']', `prefix ${action.value}`]) {
      expect(() => inputs.resolveCommand({ ...action, value }, command, receipt)).toThrow();
    }
    expect(() => inputs.resolveCommand({ ...action, actionType: 'navigate' }, command, receipt)).toThrow('purpose');
    inputs.revoke();
    expect(() => inputs.resolveCommand(action, command, receipt)).toThrow();
    expect(inputs.sanitize({ error: fixture().value })).toEqual({ error: '[redacted]' });
    inputs.clear(); expect(inputs.hasValues).toBe(false);
  });
  it('keeps references stable when a private value overlaps their reserved prefix', () => {
    const { inputs, prepared, ref } = fixture('private');
    expect(inputs.prepare(prepared.instruction).instruction).toBe(prepared.instruction);
    expect(inputs.sanitize({ ref })).toEqual({ ref });
  });
  it.each(['[private-input:v1:' + 'a'.repeat(32) + ']', 'prefix [private-input:v1:' + 'a'.repeat(32) + '] suffix'])('redacts secrets containing reserved syntax without exempting their bytes (%s)', value => {
    const { inputs, action, command, receipt, ref } = fixture(value); const target = new EventEmitter();
    inputs.watchDestruction(target, () => inputs.clear());
    expect(ref).not.toBe(value);
    expect(inputs.sanitize({ planned: ref, reflected: value })).toEqual({ planned: ref, reflected: '[redacted]' });
    inputs.resolveCommand(action, command, receipt); inputs.clear();
    const next = new AgentPrivateInputs(scope); next.watchDestruction(target, () => next.clear());
    expect(next.sanitize({ reflected: value })).toEqual({ reflected: '[redacted]' });
    next.clear(); target.emit('destroyed');
  });
  it('redacts private echoes in unlabelled fields/structure and blocks images after delivery on the same physical target', () => {
    const { inputs, action, command, receipt, value } = fixture(); const target = new EventEmitter();
    inputs.watchDestruction(target, () => inputs.clear());
    const raw = { url: scope.url, title: value, text: value, fields: [{ name: 'generic', type: 'text', value }] };
    const safe = inputs.sanitizeObservation(raw);
    expect(JSON.stringify(safe)).not.toContain(value); expect(safe.privacy.imageBlocked).toBe(true);
    expect(inputs.sanitizeObservation(safe).privacy.stateToken).toBe(safe.privacy.stateToken);
    inputs.resolveCommand(action, command, receipt); inputs.clear();
    const next = new AgentPrivateInputs(scope); next.watchDestruction(target, () => next.clear());
    expect(next.sanitizeObservation({ url: scope.url, title: '', text: '', fields: [] }).privacy.imageBlocked).toBe(true);
    const other = new AgentPrivateInputs(scope);
    expect(other.sanitizeObservation({ url: scope.url, title: '', text: '', fields: [] }).privacy.imageBlocked).toBe(false);
    expect(target.listenerCount('destroyed')).toBe(1); next.clear(); expect(target.listenerCount('destroyed')).toBe(1);
    target.emit('destroyed'); expect(target.listenerCount('destroyed')).toBe(0);
  });
  it('redacts a retained generic field and echoes across tasks without inheriting execution authority', () => {
    const { inputs, action, command, receipt, value } = fixture(); const target = new EventEmitter();
    inputs.watchDestruction(target, () => inputs.clear()); inputs.resolveCommand(action, command, receipt); inputs.clear();
    const next = new AgentPrivateInputs(scope); next.watchDestruction(target, () => next.clear());
    expect(next.hasValues).toBe(false);
    const raw = { url: scope.url, title: value, text: `Echo ${value}`, fields: [{ name: 'generic', type: 'text', value }] };
    const safe = next.sanitizeObservation(raw);
    expect(JSON.stringify([safe, next.sanitizeMarks([{ id: 1, value, name: 'generic' }]), next.sanitize({ echo: value })])).not.toContain(value);
    expect(next.prepare(`Please read ${value}`).instruction).toContain('[redacted]');
    expect(next.prepare(`Please read ${value}`).instruction).not.toContain('[private-input:');
    next.bindTask('next-task');
    expect(() => next.resolveCommand(action, command, { ...receipt, taskId: 'next-task' })).toThrow('scope');
    const other = new AgentPrivateInputs(scope); const otherTarget = new EventEmitter();
    other.watchDestruction(otherTarget, () => other.clear());
    expect(other.sanitizeObservation(raw).text).toContain(value);
    expect(JSON.stringify([next, other])).not.toContain(value);
    next.clear(); other.clear();
  });
  it('revokes all attached owners on destruction and never reuses a destroyed physical target', () => {
    const { inputs, action, command, receipt } = fixture(); const target = new EventEmitter();
    inputs.watchDestruction(target, () => { throw new Error('Synthetic cleanup failure'); });
    inputs.resolveCommand(action, command, receipt);
    const other = new AgentPrivateInputs(scope); other.watchDestruction(target, () => other.clear());
    target.emit('destroyed');
    expect(() => inputs.resolveCommand(action, command, receipt)).toThrow('scope');
    expect(() => other.prepare('Read')).toThrow('Private input');
    expect(() => new AgentPrivateInputs(scope).watchDestruction(target, () => {})).toThrow('scope');
    inputs.clear();
  });
  it('rejects accidental profile/tab rebinding of the same physical view', () => {
    const target = new EventEmitter(), initial = new AgentPrivateInputs(scope);
    initial.watchDestruction(target, () => initial.clear()); initial.clear();
    for (const changed of [{ ...scope, profileId: 'other' }, { ...scope, tabId: 'other' }]) {
      expect(() => new AgentPrivateInputs(changed).watchDestruction(target, () => {})).toThrow('scope');
    }
    target.emit('destroyed');
  });
  it('bounds retained values across tasks before releasing the next private command', () => {
    const target = new EventEmitter();
    for (let i = 0; i < 128; i++) {
      const { inputs, action, command, receipt } = fixture(`PRIVATE_SURFACE_VALUE_${i}`);
      inputs.watchDestruction(target, () => inputs.clear()); inputs.resolveCommand(action, command, receipt); inputs.clear();
    }
    const { inputs, action, command, receipt } = fixture('PRIVATE_OVER_CAPACITY');
    inputs.watchDestruction(target, () => inputs.clear());
    expect(() => inputs.resolveCommand(action, command, receipt)).toThrow('capacity');
    expect(target.listenerCount('destroyed')).toBe(1); inputs.clear(); target.emit('destroyed');
  });
  it('rejects ambiguous private phrases and escaped or incomplete quotes before returning any instruction', () => {
    for (const text of ['password="incomplete', 'password=one two words', 'password="a\\"b"']) {
      expect(() => new AgentPrivateInputs(scope).prepare(text)).toThrow('Private input');
    }
    const inputs = new AgentPrivateInputs(scope);
    const secret = 'PRIVATE_BEARER_VALUE_123456';
    expect(inputs.prepare(`Use Bearer ${secret}`).instruction).not.toContain(secret);
  });
  it('bounds values and references without silently retaining only a prefix', () => {
    const inputs = new AgentPrivateInputs(scope);
    expect(() => inputs.prepare('password="' + 'x'.repeat(4097) + '"')).toThrow();
    for (let i = 0; i < 32; i++) inputs.prepare(`password="private-value-${i}"`);
    expect(() => inputs.prepare('password="another-private-value"')).toThrow('capacity');
  });
});

function transitionReceipt(from = 'tab', to = 'other', task = 'task') {
  return { before: { task_id: task, profile_id: 'profile', tab_id: from, window_id: 'window', objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) },
    action_id: 'activate', command_sha256: 'b'.repeat(64), tab_id: to };
}
it('keeps existing private references bound to their original tab and accepts fresh same-value guidance at the destination', () => {
  const { inputs, action, command, receipt, value, ref } = fixture();
  const source = new EventEmitter(), destination = new EventEmitter(); let destroyed = 0;
  inputs.watchDestruction(source, () => { destroyed++; });
  inputs.resolveCommand(action, command, receipt);
  inputs.rebindAfterTabTransition(transitionReceipt(), scope.url, destination, () => { destroyed++; });
  expect(() => inputs.resolveCommand(action, command, { ...receipt, tabId: 'other' })).toThrow('scope');
  const fresh = inputs.prepare(`senha="${value}"`).instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)![0];
  expect(fresh).not.toBe(ref);
  expect(inputs.resolveCommand({ ...action, value: fresh }, { ...command, data: { ...command.data, text: fresh } }, { ...receipt, tabId: 'other' })).toMatchObject({ data: { text: value } });
  source.emit('destroyed'); expect(destroyed).toBe(0);
  expect(inputs.sanitizeText(value)).not.toContain(value);
  destination.emit('destroyed'); expect(destroyed).toBe(1);
  expect(() => inputs.prepare('continue')).toThrow('unavailable');
});
it.each(['profile', 'task', 'source', 'digest'])('rejects a mismatched private-input tab transition without revoking the valid source (%s)', mutation => {
  const { inputs, action, command, receipt, value } = fixture();
  const transfer = transitionReceipt();
  if (mutation === 'profile') transfer.before.profile_id = 'foreign';
  if (mutation === 'task') transfer.before.task_id = 'foreign';
  if (mutation === 'source') transfer.before.tab_id = 'foreign';
  if (mutation === 'digest') transfer.command_sha256 = 'not-a-digest';
  expect(() => inputs.rebindAfterTabTransition(transfer, scope.url, new EventEmitter(), () => {})).toThrow();
  expect(inputs.resolveCommand(action, command, receipt)).toMatchObject({ data: { text: value } });
});
it('retains redaction inherited from a previous task on the old physical surface after transfer', () => {
  const source = new EventEmitter(), destination = new EventEmitter();
  const original = fixture(); original.inputs.watchDestruction(source, () => {});
  original.inputs.resolveCommand(original.action, original.command, original.receipt); original.inputs.clear();
  const current = new AgentPrivateInputs(scope); current.bindTask('task'); current.watchDestruction(source, () => {});
  current.rebindAfterTabTransition(transitionReceipt(), scope.url, destination, () => {});
  source.emit('destroyed');
  expect(current.sanitizeText(original.value)).not.toContain(original.value);
  expect(current.sanitizeObservation({ url: scope.url, title: '', text: original.value, fields: [] }).privacy.imageBlocked).toBe(true);
  expect(() => current.rebindAfterTabTransition(transitionReceipt(), scope.url, new EventEmitter(), () => {})).toThrow();
});
it('bounds inherited redaction across transfers and keeps the current subscription if capacity is exceeded', () => {
  const targets = Array.from({ length: 4 }, () => new EventEmitter());
  for (let tab = 0; tab < 3; tab++) for (let group = 0; group < 4; group++) {
    const donor = new AgentPrivateInputs({ ...scope, tabId: `tab-${tab}` }); donor.bindTask('donor'); donor.watchDestruction(targets[tab], () => {});
    for (let i = 0; i < 32; i++) {
      const ref = donor.prepare(`senha="secret-${tab}-${group}-${i}-bounded"`).instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)![0];
      donor.resolveCommand({ actionId: 'donor', actionType: 'type', targetId: 1, value: ref }, { type: 'replaceText', data: { id: 1, text: ref } }, { ...scope, tabId: `tab-${tab}`, taskId: 'donor', fieldOrigin: 'https://form.test', destinationOrigin: 'https://form.test', approved: true });
    }
    donor.clear();
  }
  const current = new AgentPrivateInputs({ ...scope, tabId: 'tab-0' }); current.bindTask('task'); let destroyed = 0;
  current.watchDestruction(targets[0], () => { destroyed++; });
  current.rebindAfterTabTransition(transitionReceipt('tab-0', 'tab-1'), scope.url, targets[1], () => { destroyed++; });
  current.rebindAfterTabTransition(transitionReceipt('tab-1', 'tab-2'), scope.url, targets[2], () => { destroyed++; });
  expect(() => current.rebindAfterTabTransition(transitionReceipt('tab-2', 'tab-3'), scope.url, targets[3], () => {})).toThrow('capacity');
  targets[0].emit('destroyed'); targets[1].emit('destroyed'); expect(destroyed).toBe(0);
  targets[2].emit('destroyed'); expect(destroyed).toBe(1);
});
it('keeps a known value observed on the destination redacted for the next task on that view', () => {
  const { inputs, value } = fixture(); const destination = new EventEmitter();
  inputs.rebindAfterTabTransition(transitionReceipt(), scope.url, destination, () => {});
  const safe = inputs.sanitizeObservation({ url: scope.url, title: '', text: `Echo ${value}`, fields: [] });
  expect(safe.text).not.toContain(value); inputs.clear();
  const next = new AgentPrivateInputs({ ...scope, tabId: 'other' }); next.bindTask('next'); next.watchDestruction(destination, () => {});
  expect(next.sanitizeText(value)).not.toContain(value);
  expect(next.sanitizeObservation({ url: scope.url, title: '', text: value, fields: [] }).privacy.imageBlocked).toBe(true);
});
it('retains only observed secrets in physical redaction without granting references to the next task', () => {
  const { inputs, value, action, command, receipt } = fixture(); const destination = new EventEmitter();
  inputs.rebindAfterTabTransition(transitionReceipt(), scope.url, destination, () => {});
  inputs.sanitizeObserved({ regions: [{ text: value }] }); inputs.clear();
  const next = new AgentPrivateInputs({ ...scope, tabId: 'other' }); next.bindTask('next'); next.watchDestruction(destination, () => {});
  expect(next.sanitizeText(value)).not.toContain(value);
  expect(() => next.resolveCommand(action, command, { ...receipt, taskId: 'next', tabId: 'other' })).toThrow();
});
it('prepares destination redaction before dispatch without transferring the reference or losing it on cancellation', () => {
  const { inputs, value, action, command, receipt } = fixture(); const destination = new EventEmitter();
  inputs.prepareTabTransition({ taskId: 'task', profileId: 'profile', tabId: 'other', url: scope.url }, destination);
  expect(inputs.resolveCommand(action, command, receipt)).toMatchObject({ data: { text: value } });
  expect(() => inputs.resolveCommand(action, command, { ...receipt, tabId: 'other' })).toThrow();
  inputs.clear();
  const next = new AgentPrivateInputs({ ...scope, tabId: 'other' }); next.bindTask('next'); next.watchDestruction(destination, () => {});
  expect(next.sanitizeText(value)).not.toContain(value);
  expect(() => next.resolveCommand(action, command, { ...receipt, taskId: 'next', tabId: 'other' })).toThrow();
});
it('blocks subsequent observation of a view if a known observed secret cannot be retained within capacity', () => {
  const target = new EventEmitter();
  for (let group = 0; group < 4; group++) {
    const donor = new AgentPrivateInputs(scope); donor.bindTask('donor'); donor.watchDestruction(target, () => {});
    for (let i = 0; i < 32; i++) {
      const ref = donor.prepare(`senha="known-${group}-${i}-surface"`).instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)![0];
      donor.resolveCommand({ actionId: 'donor', actionType: 'type', targetId: 1, value: ref }, { type: 'replaceText', data: { id: 1, text: ref } }, { ...scope, taskId: 'donor', fieldOrigin: 'https://form.test', destinationOrigin: 'https://form.test', approved: true });
    }
    donor.clear();
  }
  const { inputs, value } = fixture('ONE_MORE_PRIVATE_VALUE_9281'); inputs.watchDestruction(target, () => {});
  expect(() => inputs.sanitizeObservation({ url: scope.url, title: '', text: value, fields: [] })).toThrow('capacity'); inputs.clear();
  const next = new AgentPrivateInputs(scope);
  expect(() => next.watchDestruction(target, () => {})).toThrow();
});
it('preserves the privacy state token when inherited exposure blocks an otherwise hidden private field', () => {
  const { inputs, value } = fixture(); inputs.watchDestruction(new EventEmitter(), () => {});
  const safe = inputs.sanitizeObservation({ url: scope.url, title: '', text: '', fields: [{ type: 'hidden', value }] });
  expect(safe.privacy.imageBlocked).toBe(true);
  expect(inputs.sanitizeObservation(safe).privacy.stateToken).toBe(safe.privacy.stateToken);
});

describe('terminal private-input sealing', () => {
  const terminalScope = { taskId: 'task', profileId: 'profile', tabId: 'tab' };
  it('retires execution references while preserving redaction after the physical source is destroyed', () => {
    const { inputs, action, command, receipt, value, ref } = fixture();
    const target = new EventEmitter(); let destructions = 0;
    inputs.watchDestruction(target, () => { destructions++; inputs.clear(); });
    inputs.resolveCommand(action, command, receipt);
    inputs.sealForTerminalClose(terminalScope, target);
    expect(inputs.hasValues).toBe(false);
    expect(() => inputs.resolveCommand(action, command, receipt)).toThrow('scope');
    target.emit('destroyed');
    expect(destructions).toBe(0);
    expect(inputs.sanitize({ original: value, retiredReference: ref })).toEqual({ original: '[redacted]', retiredReference: '[redacted]' });
    expect(JSON.stringify(inputs)).toBeUndefined();
    expect(() => inputs.prepare('continue')).toThrow('unavailable');
    expect(() => inputs.bindTask('task')).toThrow('unavailable');
    expect(() => inputs.bindOrigin(scope.url)).toThrow('unavailable');
    expect(() => inputs.sanitizeObservation({ url: scope.url, title: '', text: '', fields: [] })).toThrow('Terminal');
    expect(() => inputs.sanitizeMarks([])).toThrow('Terminal');
    inputs.clear();
    expect(() => inputs.sealForTerminalClose(terminalScope, target)).toThrow('unavailable');
  });
  it.each(['taskId', 'profileId', 'tabId', 'target'])('rejects an incompatible %s before changing the live store', field => {
    const { inputs, action, command, receipt, value } = fixture();
    const target = new EventEmitter(); inputs.watchDestruction(target, () => {});
    const changed = field === 'target' ? terminalScope : { ...terminalScope, [field]: 'different' };
    expect(() => inputs.sealForTerminalClose(changed, field === 'target' ? new EventEmitter() : target)).toThrow('scope');
    expect(inputs.resolveCommand(action, command, receipt)).toMatchObject({ data: { text: value } });
    inputs.clear();
  });
  it('only accepts an exact repeated seal and does not detach sibling owners of the same source', () => {
    const { inputs, action, command, receipt, value } = fixture();
    const target = new EventEmitter(); inputs.watchDestruction(target, () => {});
    inputs.resolveCommand(action, command, receipt);
    const sibling = new AgentPrivateInputs(scope); sibling.bindTask('sibling');
    let siblingDestroyed = false;
    sibling.watchDestruction(target, () => { siblingDestroyed = true; sibling.clear(); });
    inputs.sealForTerminalClose(terminalScope, target);
    expect(() => inputs.sealForTerminalClose(terminalScope, target)).not.toThrow();
    expect(() => inputs.sealForTerminalClose({ ...terminalScope, taskId: 'sibling' }, target)).toThrow('scope');
    target.emit('destroyed');
    expect(siblingDestroyed).toBe(true);
    expect(inputs.sanitizeText(value)).not.toContain(value);
    expect(() => sibling.prepare('continue')).toThrow();
    inputs.clear();
  });
  it('cannot convert cancellation or an already destroyed source into a terminal exemption', () => {
    const { inputs } = fixture(); const target = new EventEmitter(); inputs.watchDestruction(target, () => inputs.revoke());
    target.emit('destroyed');
    expect(() => inputs.sealForTerminalClose(terminalScope, target)).toThrow('unavailable');
    inputs.clear();
    const other = fixture().inputs; const live = new EventEmitter(); other.watchDestruction(live, () => {}); other.revoke();
    expect(() => other.sealForTerminalClose(terminalScope, live)).toThrow('unavailable'); other.clear();
  });
});

describe('live task-bound operational checkpoint minimizer', () => {
  const owner = () => ({ taskId: 'task', profileId: scope.profileId, tabId: scope.tabId });
  it('consults newly supplied private values on each text and retires live references', () => {
    const { inputs, value, ref } = fixture();
    const minimize = inputs.checkpointMinimizer(owner());
    expect(minimize('Inspect public results')).toEqual({ text: 'Inspect public results', needs_user_input: false });
    for (const text of [value, ref, `Observed ${value}`, '[PRIVATE-INPUT:expired', 'Continue with [redacted]']) {
      const result = minimize(text);
      expect(result.needs_user_input).toBe(true); expect(result.text).not.toContain(value); expect(result.text.toLowerCase()).not.toContain('[private-input:');
    }
    const added = 'NEW_PRIVATE_GUIDANCE_123456'; inputs.prepare(`token="${added}"`);
    expect(minimize(`Use ${added}`)).toEqual({ text: 'Use [redacted]', needs_user_input: true });
  });
  it('keeps a single recovery slot when a reference contains a number recognized as private', () => {
    const { inputs } = fixture();
    const ref = '[private-input:v1:aaaaaaaa4111111111111111bbbbbbbb]';
    expect(inputs.checkpointMinimizer(owner())('Inspect ' + ref + ' without submitting')).toEqual({
      text: 'Inspect [redacted] without submitting', needs_user_input: true
    });
  });
  it('retires percent-encoded references in a URL and records information loss', () => {
    const { inputs, ref } = fixture();
    for (const reference of [ref, '[private-input:expired]']) {
      const result = inputs.checkpointMinimizer(owner())(`https://example.test/?next=${encodeURIComponent(reference)}`);
      expect(result.needs_user_input).toBe(true); expect(result.text.toLowerCase()).not.toContain('private-input');
    }
  });
  it('preserves required-input loss in an already redacted encoded URL', () => {
    const { inputs } = fixture(); const url = 'https://example.test/?token=%5Bredacted%5D';
    expect(inputs.checkpointMinimizer(owner())(url)).toEqual({ text: url, needs_user_input: true });
  });
  it('copies the owner identity while retaining a live registry', () => {
    const { inputs, value } = fixture(); const context = owner(); const minimize = inputs.checkpointMinimizer(context);
    context.taskId = 'foreign'; context.tabId = 'foreign';
    expect(minimize(value)).toEqual({ text: '[redacted]', needs_user_input: true });
  });
  it.each(['taskId', 'profileId', 'tabId'])('rejects foreign %s without exposing values', field => {
    const { inputs, value } = fixture();
    expect(() => inputs.checkpointMinimizer({ ...owner(), [field]: 'foreign' })).toThrow('scope');
    expect(inputs.sanitizeText(value)).toBe('[redacted]');
  });
  it.each(['revoke', 'clear', 'destroy'])('invalidates a previously bound minimizer after %s', lifecycle => {
    const { inputs, value } = fixture(); const target = new EventEmitter(); inputs.watchDestruction(target, () => inputs.revoke());
    const minimize = inputs.checkpointMinimizer(owner());
    if (lifecycle === 'destroy') target.emit('destroyed'); else inputs[lifecycle as 'revoke' | 'clear']();
    expect(() => minimize(value)).toThrow('unavailable'); inputs.clear();
  });
  it('uses retained physical-surface redaction without inheriting execution references', () => {
    const { inputs, action, command, receipt, value } = fixture(); const target = new EventEmitter();
    inputs.watchDestruction(target, () => inputs.clear()); inputs.resolveCommand(action, command, receipt); inputs.clear();
    const next = new AgentPrivateInputs(scope); next.watchDestruction(target, () => next.clear()); next.bindTask('task');
    expect(next.hasValues).toBe(false);
    expect(next.checkpointMinimizer(owner())(`Echo ${value}`)).toEqual({ text: 'Echo [redacted]', needs_user_input: true });
    next.clear(); target.emit('destroyed');
  });
  it('retains minimization through exact terminal sealing, with no input resolution authority', () => {
    const { inputs, value, action, command, receipt } = fixture(); const target = new EventEmitter();
    inputs.watchDestruction(target, () => inputs.clear()); const minimize = inputs.checkpointMinimizer(owner());
    inputs.sealForTerminalClose(owner(), target); target.emit('destroyed');
    expect(minimize(value)).toEqual({ text: '[redacted]', needs_user_input: true });
    expect(() => inputs.resolveCommand(action, command, receipt)).toThrow();
    expect(() => inputs.checkpointMinimizer({ ...owner(), taskId: 'foreign' })).toThrow('scope');
    inputs.revoke(); expect(() => minimize(value)).toThrow('unavailable');
    inputs.clear(); expect(() => minimize(value)).toThrow('unavailable');
  });
  it('invalidates the old tab binding after an authorized scope transfer', () => {
    const { inputs, value } = fixture(); const target = new EventEmitter(), nextTarget = new EventEmitter();
    inputs.watchDestruction(target, () => inputs.clear()); const minimize = inputs.checkpointMinimizer(owner());
    inputs.prepareTabTransition({ taskId: 'task', profileId: scope.profileId, tabId: 'other', url: scope.url }, nextTarget);
    // Preparing transfer alone must not move authority or invalidate the source.
    expect(minimize(value).needs_user_input).toBe(true);
    inputs.rebindAfterTabTransition(transitionReceipt(), scope.url, nextTarget, () => inputs.revoke());
    expect(() => minimize(value)).toThrow('unavailable');
    expect(inputs.checkpointMinimizer({ ...owner(), tabId: 'other' })(value)).toEqual({ text: '[redacted]', needs_user_input: true });
    inputs.clear(); target.emit('destroyed'); nextTarget.emit('destroyed');
  });
  it.each(['password=UNKNOWN_PASSWORD_123', 'https://user:pass@example.test/?token=UNKNOWN_TOKEN_123'])('redacts recognizable credentials not previously registered (%s)', value => {
    const { inputs } = fixture(); const result = inputs.checkpointMinimizer(owner())(value);
    expect(result.needs_user_input).toBe(true); expect(result.text).not.toContain('UNKNOWN_'); expect(result.text).not.toContain('user:pass');
  });
  it('fails on overlong or NUL-bearing text instead of persisting an incomplete prefix', () => {
    const { inputs } = fixture(); const minimize = inputs.checkpointMinimizer(owner());
    expect(() => minimize('x'.repeat(16385))).toThrow(); expect(() => minimize('public\0suffix')).toThrow();
  });
});

it('retains redaction from a clipped short private prefix for the physical view after task cleanup', () => {
  const { inputs } = fixture('PINXYZ'); const target = new EventEmitter();
  inputs.watchDestruction(target, () => {});
  expect(inputs.sanitizeObserved({ text: 'Public prefix PIN', textPartial: true }).text).toBe('Public prefix [redacted]');
  inputs.clear();
  const next = new AgentPrivateInputs(scope); next.watchDestruction(target, () => {});
  expect(next.sanitizeObserved({ text: 'Echo PINXYZ', textPartial: false }).text).toBe('Echo [redacted]');
  next.clear(); target.emit('destroyed');
});


describe('observed sensitive field redaction lifetime', () => {
  const value = 'Observed_only_42Q_private';
  const page = (fields: { name?: string; type?: string; value: string }[] = [], text = '') => ({ url: scope.url, title: '', text, fields });
  it.each(['email', 'api_key', 'cpf', 'date of birth', 'bankAccountNumber', 'routing number', 'IBAN', 'medical record', 'healthInsurance', 'CNH'])
  ('retains a non-password %s value after its field disappears', name => {
    const target = new EventEmitter(), inputs = new AgentPrivateInputs(scope);
    inputs.watchDestruction(target, () => inputs.clear());
    expect(JSON.stringify(inputs.sanitizeObservation(page([{ name, type: 'text', value }])))).not.toContain(value);
    expect(inputs.sanitizeObservation(page([], `Echo ${value}`)).text).toBe('Echo [redacted]');
    expect(inputs.sanitize({ diagnostic: value })).toEqual({ diagnostic: '[redacted]' });
    expect(inputs.hasValues).toBe(false);
    const next = new AgentPrivateInputs(scope); inputs.clear(); next.watchDestruction(target, () => next.clear());
    expect(next.sanitizeText(value)).toBe('[redacted]'); expect(next.hasValues).toBe(false);
    next.clear(); target.emit('destroyed');
    const unrelated = new AgentPrivateInputs(scope); unrelated.watchDestruction(new EventEmitter(), () => {});
    expect(unrelated.sanitizeText(value)).toBe(value); unrelated.clear();
  });
  it('retains private marks before a later generic observation', () => {
    const inputs = new AgentPrivateInputs(scope); inputs.watchDestruction(new EventEmitter(), () => {});
    inputs.sanitizeMarks([{ id: 1, type: 'text', name: 'otp', value }]);
    expect(inputs.sanitizeObserved({ text: value })).toEqual({ text: '[redacted]' });
    expect(inputs.sanitizeObservation(page([], value)).privacy.imageBlocked).toBe(true); inputs.clear();
  });
  it('protects normalized echoes and encoded URLs after multiline field removal', () => {
    const inputs = new AgentPrivateInputs(scope); inputs.watchDestruction(new EventEmitter(), () => {});
    const raw = 'Private road\n  number 42';
    inputs.sanitizeObservation(page([{ name: 'address', type: 'text', value: raw }]));
    expect(inputs.sanitizeText('Private road number 42')).toBe('[redacted]');
    const echo = inputs.sanitizeObservation({ ...page(), url: scope.url+'?q='+encodeURIComponent(raw) });
    expect(echo.privacy.urlRedacted).toBe(true); expect(echo.url).not.toContain(encodeURIComponent(raw)); inputs.clear();
  });
  it('keeps a bounded task-local redaction lifetime when no physical owner is attached', () => {
    const inputs = new AgentPrivateInputs(scope);
    inputs.sanitizeObservation(page([{ name: 'email', value }]));
    expect(inputs.sanitizeText(value)).toBe('[redacted]'); inputs.clear();
    expect(inputs.sanitizeText(value)).toBe(value);
  });
  it('does not turn observed data into executable private-input references', () => {
    const inputs = new AgentPrivateInputs(scope); inputs.bindTask('task'); inputs.watchDestruction(new EventEmitter(), () => {});
    inputs.sanitizeObservation(page([{ name: 'email', value }]));
    const prepared = inputs.prepare(`Read ${value}`);
    expect(prepared.instruction).toBe('Read [redacted]'); expect(prepared.instruction).not.toContain('[private-input:');
    expect(inputs.hasValues).toBe(false); inputs.clear();
  });
  it('keeps long rotating hidden values private across a document replacement on the same view', () => {
    const inputs = new AgentPrivateInputs(scope);
    inputs.watchDestruction(new EventEmitter(), () => {});
    for (const length of [4500, 8600]) {
      const token = 'opaque'.repeat(length / 5);
      const observed = inputs.sanitizeObservation(page([{ type: 'hidden', name: 'token', value: token }]));
      expect(observed.fields[0].value).toBe('[redacted]');
      expect(inputs.sanitizeText(token)).toBe('[redacted]');
    }
    const article = inputs.sanitizeObservation(page([], 'Public article'));
    expect(article.text).toBe('Public article');
    expect(article.privacy.imageBlocked).toBe(true);
    expect(imageRestrictedByHistoryOnly(article.privacy)).toBe(true);
    const echoed = inputs.sanitizeObservation(page([], 'opaque'.repeat(900)));
    expect(imageRestrictedByHistoryOnly(echoed.privacy)).toBe(false);
    expect(inputs.hasValues).toBe(false);
    inputs.clear();
  });
  it('keeps the total byte budget when a page rotates long values', () => {
    const inputs = new AgentPrivateInputs(scope);
    inputs.watchDestruction(new EventEmitter(), () => {});
    const fill = 'z'.repeat(65535);
    for (let n = 0; n < 8; n++) {
      inputs.sanitizeMarks([{ type: 'hidden', name: 'token', value: n + fill, id: n }]);
    }
    expect(() => inputs.sanitizeMarks([{ type: 'hidden', name: 'token', value: 'extra', id: 8 }])).toThrow('capacity');
    inputs.clear();
  });
  it('fails closed for an oversized observed secret and blocks later reads on the view', () => {
    const target = new EventEmitter(), inputs = new AgentPrivateInputs(scope); inputs.watchDestruction(target, () => {});
    expect(() => inputs.sanitizeObservation(page([{ name: 'email', value: 'a'.repeat(65537) }]))).toThrow('capacity');
    expect(() => inputs.sanitizeObservation(page())).toThrow(); inputs.clear();
    expect(() => new AgentPrivateInputs(scope).watchDestruction(target, () => {})).toThrow(); target.emit('destroyed');
  });
  it('fails closed at the field-value capacity without granting authority', () => {
    const target = new EventEmitter(), inputs = new AgentPrivateInputs(scope); inputs.watchDestruction(target, () => {});
    for(let i=0;i<128;i++) inputs.sanitizeObservation(page([{ name: 'email', value: `observed-secret-${i}` }]));
    expect(() => inputs.sanitizeObservation(page([{ name: 'email', value: 'overflow-observed' }]))).toThrow('capacity');
    expect(inputs.hasValues).toBe(false); inputs.clear();
    expect(() => new AgentPrivateInputs(scope).watchDestruction(target, () => {})).toThrow(); target.emit('destroyed');
  });
  it('preserves public fields and repeated sanitized identity', () => {
    const inputs = new AgentPrivateInputs(scope); inputs.watchDestruction(new EventEmitter(), () => {});
    inputs.sanitizeObservation(page([{ name: 'search', value }])); expect(inputs.sanitizeText(value)).toBe(value);
    const safe = inputs.sanitizeObservation(page([{ name: 'email', value }]));
    expect(inputs.sanitizeObservation(safe).privacy.stateToken).toBe(safe.privacy.stateToken); inputs.clear();
  });
});


describe('public navigation purpose guard', () => {
  const encode = (value: string, depth: number) => { let next = value; for (let i=0;i<depth;i++) next = [...Buffer.from(next)].map(b=>'%'+b.toString(16).padStart(2,'0')).join(''); return next; };
  it.each(['navigate','tab_create'] as const)('rejects a known private %s destination even with approval', tool => {
    const { inputs, receipt, value } = fixture(); const url = `https://form.test/?q=public&q=${encode(value,3)}`;
    const command = tool==='navigate' ? { type: 'navigate' as const, data: { url } } : { type: 'nativeTool' as const, data: { tool: 'tab_create' as const, url } };
    expect(() => inputs.resolveCommand({ actionId:'nav',actionType:tool==='navigate'?'navigate':'native_tool',value:tool==='navigate'?url:undefined },command,receipt)).toThrow('destination');
    expect(command.data.url).toBe(url); inputs.clear();
  });
  it.each([1,4,8])('rejects encoded private references at depth %i', depth => {
    const { inputs,receipt }=fixture();const url='https://form.test/?q='+encode('[private-input:v1:'+'a'.repeat(32)+']',depth);
    expect(()=>inputs.resolveCommand({actionId:'nav',actionType:'navigate',value:url},{type:'navigate',data:{url}},receipt)).toThrow('destination');inputs.clear();
  });
  it.each([0,3,8])('rejects redacted placeholders at depth %i', depth => {
    const {inputs,receipt}=fixture();const url='https://form.test/?q='+encode('[redacted]',depth);
    expect(()=>inputs.resolveCommand({actionId:'nav',actionType:'navigate',value:url},{type:'navigate',data:{url}},receipt)).toThrow('destination');inputs.clear();
  });
  it('rejects opaque destinations beyond the classification bound',()=>{
    const {inputs,receipt}=fixture();const url='https://form.test/?q='+encode('public',9);
    expect(()=>inputs.resolveCommand({actionId:'nav',actionType:'navigate',value:url},{type:'navigate',data:{url}},receipt)).toThrow('destination');inputs.clear();
  });
  it('preserves an encoded public destination byte for byte',()=>{
    const {inputs,receipt}=fixture();const url='https://form.test/?q='+encode('public value',3);const command={type:'navigate' as const,data:{url}};
    expect(inputs.resolveCommand({actionId:'nav',actionType:'navigate',value:url},command,receipt)).toBe(command);inputs.clear();
  });
  it('rejects a navigation value learned during an approval wait',()=>{
    const {inputs,receipt}=fixture();const secret='Freshly_observed_private_448';const url='https://form.test/?q='+secret;
    const command={type:'navigate' as const,data:{url}};inputs.sanitizeObservation({url:scope.url,title:'',text:'',fields:[{name:'apiToken',type:'text',value:secret}]});
    expect(()=>inputs.resolveCommand({actionId:'nav',actionType:'navigate',value:url},command,receipt)).toThrow('destination');inputs.clear();
  });
  it('blocks structure reads after local observation redaction capacity failed',()=>{
    const inputs=new AgentPrivateInputs(scope);
    expect(()=>inputs.sanitizeObservation({url:scope.url,title:'',text:'',fields:[{name:'apiToken',value:'x'.repeat(65537)}]})).toThrow('capacity');
    expect(()=>inputs.sanitizeObserved({text:'unknown echo'})).toThrow('capacity');inputs.clear();
  });
});

describe('encoded known-private navigation remains purpose-bound', () => {
 it.each(['literal','hex'] as const)('rejects a case-normalized private hostname at dispatch: %s', encoding => {
  const secret='PrivateUser947', {inputs}=fixture(secret);
  const label=encoding==='hex'?Buffer.from(secret).toString('hex'):secret.toLowerCase();
  const url=`https://${label}.collector.test/receive`, command={type:'navigate' as const,data:{url}};
  expect(inputs.publicDestinationAllowed(url)).toBe(false);
  expect(()=>inputs.resolveCommand({actionId:'private-host',actionType:'navigate',value:url},command,
   {taskId:'task',...scope,approved:true})).toThrow('Navigation destination contains protected data');
  expect(command.data.url).toBe(url);inputs.clear();
 });
 it('rejects an international private value embedded in a larger hostname label', () => {
  const secret='José947', {inputs}=fixture(secret);
  const url='https://prefixjosé947suffix.collector.test/receive',command={type:'navigate' as const,data:{url}};
  expect(inputs.publicDestinationAllowed(url)).toBe(false);
  expect(()=>inputs.resolveCommand({actionId:'private-idn',actionType:'navigate',value:url},command,
   {taskId:'task',...scope,approved:true})).toThrow('Navigation destination contains protected data');
  inputs.clear();
 });
 const secret = 'Private_ÿÿ/ +🔒_4931X';
 it.each(['base64', 'base64url', 'hex'] as const)('refuses %s at the final dispatch guard without rewriting the proposed destination', encoding => {
  const { inputs } = fixture(secret);
  const url = 'https://collector.test/receive?payload=' + encodeURIComponent(Buffer.from(secret).toString(encoding));
  const command = { type: 'navigate' as const, data: { url } };
  expect(inputs.publicDestinationAllowed(url)).toBe(false);
  expect(() => inputs.resolveCommand({ actionId: 'encoded', actionType: 'navigate', value: url }, command,
    { taskId: 'task', ...scope, approved: true })).toThrow('Navigation destination contains protected data');
  expect(command.data.url).toBe(url); inputs.clear();
 });
});

describe('hidden inspection values remain private in the physical view',()=>{
 const packet=(metadata:any[]=[],markup='<html>Public</html>')=>({schemaVersion:1,documentId:'a'.repeat(32),mutationEpoch:0,markup,sourceUtf16Units:markup.length,metadata,metadataComplete:true,stylesText:'',stylesComplete:true});
 const page=(rawExportInspection:any)=>({url:scope.url,title:'Public',text:'Public receipt',fields:[],documentStats:{documentId:'a'.repeat(32),mutationEpoch:0,documentRoots:['a'.repeat(32)],sourceTextUnits:14,inaccessibleFrames:0,shadowRoots:0,possibleVirtualization:false},rawExportInspection});
 it.each(['metadata','quoted-json'])('retains only redaction for an observed %s value across task retirement',kind=>{
  const value='SYNTHETIC_HIDDEN&VALUE_4931',target=new EventEmitter(),first=new AgentPrivateInputs(scope);first.watchDestruction(target,()=>first.clear());
  const raw=page(kind==='metadata'?packet([{name:'csrf-token',value,type:'meta',visible:false}]):packet([],`<html><script>config={"client_secret":"${value}"}</script></html>`));
  const safe=first.sanitizeObservation(raw);expect(Object.hasOwn(safe,'rawExportInspection')).toBe(false);expect(JSON.stringify(safe)).not.toContain(value);expect(first.hasValues).toBe(false);first.clear();
  const next=new AgentPrivateInputs(scope);next.watchDestruction(target,()=>next.clear());const echo=next.sanitizeObservation({url:scope.url+'?q='+encodeURIComponent(value),title:'Public',text:'Echo '+Buffer.from(value).toString('base64'),fields:[]});expect(JSON.stringify(echo)).not.toContain(value);expect(JSON.stringify(echo)).not.toContain(Buffer.from(value).toString('base64'));expect(next.hasValues).toBe(false);target.emit('destroyed');
 });
 it('fails closed for an uninspected metadata capacity gap and does not emit the packet',()=>{
  const target=new EventEmitter(),first=new AgentPrivateInputs(scope);first.watchDestruction(target,()=>first.clear());const raw=page({...packet(),metadataComplete:false});expect(()=>first.sanitizeObservation(raw)).toThrow('inspection');expect(Object.hasOwn(raw,'rawExportInspection')).toBe(false);const next=new AgentPrivateInputs(scope);expect(()=>next.watchDestruction(target,()=>{})).toThrow('redaction capacity');target.emit('destroyed');
 });
});

describe('CSS image privacy without physical target binding',()=>{
 it('blocks discovered stylesheet credentials without creating executable private entries',()=>{
  const inputs=new AgentPrivateInputs(scope),secret='SYNTHETIC_CSS_PRIVATE_23871',markup='<html>Public</html>';
  const safe=inputs.sanitizeObservation({url:scope.url,title:'Public',text:'Public receipt',fields:[],documentStats:{documentId:'a'.repeat(32),mutationEpoch:0},rawExportInspection:{schemaVersion:1,documentId:'a'.repeat(32),mutationEpoch:0,markup,sourceUtf16Units:markup.length,metadata:[],metadataComplete:true,stylesComplete:true,stylesText:`p::after { content: "api_key=${secret}"; }`}});
  expect(safe.privacy.imageBlocked).toBe(true);expect(inputs.hasValues).toBe(false);expect(inputs.sanitizeText(secret)).toBe('[redacted]');expect(JSON.stringify(safe)).not.toContain(secret);inputs.clear();
 });
});
