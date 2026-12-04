import { it, expect } from 'vitest';
import vm from 'node:vm';
import { sanitizeAgentObservation, agentPdfSourceAllowed } from '../security/agent_context_privacy';
import { TASK_OBSERVATION } from '../core/browser_task_runtime';

// Only DOM access is a fixture; execute the exact production source string.
const field = (value = '', placeholder = '') => ({ id: '', name: '', value, placeholder, tagName: 'TEXTAREA',
  textContent: '', getAttribute: (name: string) => name === 'placeholder' ? placeholder : null,
  hasAttribute: () => false, getClientRects: () => [] });
function read(fields: ReturnType<typeof field>[], childFields: ReturnType<typeof field>[] = [], metadata: { name: string; content: string }[] = []) {
  const root = (items: ReturnType<typeof field>[], children: any[] = []) => ({
    querySelectorAll: (selector: string) => selector.startsWith('input,') ? items : selector === '*' ? children : selector === 'meta' ? metadata.map(meta => ({ getAttribute: (key: string) => meta[key as keyof typeof meta] })) : [] });
  const child = root(childFields), host = { shadowRoot: child, getClientRects: () => [], matches: () => false };
  const document = { ...root(fields, childFields.length ? [host] : []), body: { innerText: 'Public receipt' }, title: 'Public',
    documentElement: { outerHTML: '<html>Public receipt</html>', scrollHeight: 800 } };
  return vm.runInNewContext(TASK_OBSERVATION, { document, location: { href: 'https://public.test/' }, innerWidth: 900, innerHeight: 700, scrollY: 0,
    getComputedStyle: () => ({ visibility: 'visible', display: 'block' }), crypto: { getRandomValues: (v: Uint32Array) => v.fill(7) },
    MutationObserver: class { observe() {} takeRecords() { return []; } } });
}
it('accepts 4096 empty fields without claiming a selected subset is the source', () => {
  expect(read(Array.from({ length: 4096 }, () => field())).fields).toHaveLength(4096);
});
it('refuses field 4097 instead of returning a partial inspection', () => {
  expect(() => read(Array.from({ length: 4097 }, () => field()))).toThrow('Agent field inspection capacity unavailable');
});
it('accepts one field at 65536 UTF16 units including metadata', () => {
  expect(read([field('a'.repeat(65528))]).fields[0].value).toHaveLength(65528);
});
it('refuses a field above 65536 UTF16 units', () => {
  expect(() => read([field('a'.repeat(65529))])).toThrow('Agent field inspection capacity unavailable');
});
it('accepts the aggregate boundary of 131072 UTF16 units', () => {
  expect(read([field('a'.repeat(65528)), field('a'.repeat(65528))]).fields).toHaveLength(2);
});
it('refuses an aggregate over 131072 UTF16 units', () => {
  expect(() => read([field('a'.repeat(65528)), field('a'.repeat(65528)), field('a')])).toThrow('Agent field inspection capacity unavailable');
});
it('counts field metadata rather than only its value', () => {
  expect(() => read([field('', 'a'.repeat(32765))])).toThrow('Agent field inspection capacity unavailable');
});
it('shares the aggregate budget with a child root', () => {
  expect(() => read([field('a'.repeat(65528))], [field('a'.repeat(65528)), field('a')])).toThrow('Agent field inspection capacity unavailable');
});

it('keeps a readable observation when public metadata exceeds export coverage and still protects later sensitive values', () => {
  const data = read([], [], [...Array.from({ length: 129 }, () => ({ name: 'description', content: 'a'.repeat(4200) })),
    { name: 'csrf-token', content: 'secret-value-1234' }]);
  expect(data.rawExportInspection.metadataComplete).toBe(false);
  data.title = 'Example secret-value-1234';
  const safe = sanitizeAgentObservation(data);
  expect(safe.title).toBe('Example [redacted]');
  expect(agentPdfSourceAllowed(safe)).toBe(false);
});
it('withholds the observation if the missing metadata itself is sensitive', () => {
  const data = read([], [], [{ name: 'access-token', content: 'a'.repeat(4200) }]);
  expect(() => sanitizeAgentObservation(data)).toThrow('capacity');
});
