import { nativeReadbackSummary } from '../core/verification_evidence';
import { describe, expect, it } from 'vitest';
import vectors from './fixtures/native_tool_observation.v1.json';
import { isNativeToolObservation, nativeToolObservationDigest } from '../tools/native_tool_observation';

describe('native readback wire contract', () => {
  it('matches every Rust vector including integer zoom, request zero and Unicode identities', () => {
    for (const { packet, sha256 } of vectors.valid) {
      expect(isNativeToolObservation(packet)).toBe(true);
      if (!isNativeToolObservation(packet)) throw new Error('Invalid shared vector');
      expect(nativeToolObservationDigest(packet)).toBe(sha256);
    }
  });
  it.each(['extra', 'query', 'coordinate', 'overflow', 'nan', 'default', 'surrogate', 'ordinal', 'unknown-reason', 'hash'])('rejects unsupported %s evidence without granting dispatch or delivery', mutation => {
    const packet: any = structuredClone(vectors.valid[0].packet);
    if (mutation === 'extra') packet.approved = true;
    if (mutation === 'query') packet.state = { kind: 'find_result', request_id: 0, matches: 2, active_match_ordinal: 1, final_update: true, query: 'private' };
    if (mutation === 'coordinate') packet.state = { kind: 'zoom', factor: 1, default_factor: 1, x: 10 };
    if (mutation === 'overflow') packet.state = { kind: 'find_result', request_id: 0x1_0000_0000, matches: 2, active_match_ordinal: 1, final_update: true };
    if (mutation === 'nan') packet.state.factor = NaN;
    if (mutation === 'default') packet.state.default_factor = 0;
    if (mutation === 'surrogate') packet.action_id = '\ud800';
    if (mutation === 'ordinal') packet.state = { kind: 'find_result', request_id: 0, matches: 0, active_match_ordinal: 1, final_update: true };
    if (mutation === 'unknown-reason') packet.state = { kind: 'unavailable', reason: 'model_says_done' };
    if (mutation === 'hash') packet.command_sha256 = 'B'.repeat(64);
    expect(isNativeToolObservation(packet)).toBe(false);
    expect(() => nativeToolObservationDigest(packet)).toThrow('Invalid native tool observation');
  });
});


describe('native tab inventory is a closed state packet', () => {
  it.each(['duplicate', 'foreign-active', 'overflow', 'invalid-id', 'labels', 'url'])('rejects %s tab metadata', mutation => {
    const packet: any = structuredClone(vectors.valid.find(vector => vector.packet.state.kind === 'tabs')!.packet);
    if (mutation === 'duplicate') packet.state.tab_ids.push('native-tab');
    if (mutation === 'foreign-active') packet.state.active_tab_id = 'foreign';
    if (mutation === 'overflow') packet.state.tab_ids = Array.from({ length: 129 }, (_, i) => `tab-${i}`);
    if (mutation === 'invalid-id') packet.state.tab_ids = [''];
    if (mutation === 'labels') packet.state.titles = ['Private page'];
    if (mutation === 'url') packet.state.url = 'https://private.test';
    expect(isNativeToolObservation(packet)).toBe(false);
  });
});


it('keeps complete tab evidence while limiting the model projection for a large window', () => {
  const packet: any = structuredClone(vectors.valid.find(vector => vector.packet.state.kind === 'tabs')!.packet);
  packet.state.tab_ids = ['native-tab', ...Array.from({ length: 127 }, (_, index) => `${String(index).padStart(3, '0')}${'x'.repeat(125)}`)];
  const original = nativeToolObservationDigest(packet), target = packet.state.tab_ids.at(-1);
  const summary = nativeReadbackSummary(packet, target);
  expect(summary).toMatchObject({ kind: 'tabs', tab_count: 128, expected_tab_id: target, expected_tab_present: true, task_tab_present: true });
  expect(JSON.stringify(packet).length).toBeGreaterThan(16_000);
  expect(JSON.stringify(summary).length).toBeLessThan(512);
  expect(nativeToolObservationDigest(packet)).toBe(original);
});


describe('creation requires exactly one new tab and a complete prior inventory', () => {
  it.each(['reused-id', 'missing-source', 'missing-prior', 'duplicate-prior', 'extra-created', 'not-active', 'extra-key', 'overflow', 'invalid-id', 'no-created'])('rejects %s creation evidence', mutation => {
    const packet: any = structuredClone(vectors.valid.find(vector => vector.packet.state.kind === 'tab_creation')!.packet);
    if (mutation === 'reused-id') packet.state.previous_tab_ids.push(packet.state.created_tab_id);
    if (mutation === 'missing-source') packet.state.previous_tab_ids = ['foreign'];
    if (mutation === 'missing-prior') packet.state.tab_ids = [packet.state.created_tab_id];
    if (mutation === 'duplicate-prior') packet.state.previous_tab_ids.push(packet.before.tab_id);
    if (mutation === 'extra-created') packet.state.tab_ids.push('another-new-tab');
    if (mutation === 'not-active') packet.state.active_tab_id = packet.before.tab_id;
    if (mutation === 'extra-key') packet.state.url = 'https://private.invalid';
    if (mutation === 'overflow') { packet.state.previous_tab_ids = [packet.before.tab_id, ...Array.from({ length: 127 }, (_, i) => `old-${i}`)]; packet.state.tab_ids = [...packet.state.previous_tab_ids, packet.state.created_tab_id]; }
    if (mutation === 'invalid-id') packet.state.created_tab_id = '';
    if (mutation === 'no-created') delete packet.state.created_tab_id;
    expect(isNativeToolObservation(packet)).toBe(false);
  });
  it('projects the created identity and counts without sending the full inventories to reasoning', () => {
    const packet: any = structuredClone(vectors.valid.find(vector => vector.packet.state.kind === 'tab_creation')!.packet);
    packet.state.previous_tab_ids = [packet.before.tab_id, ...Array.from({ length: 126 }, (_, i) => `${i}${'x'.repeat(120)}`)];
    packet.state.tab_ids = [...packet.state.previous_tab_ids, packet.state.created_tab_id];
    expect(isNativeToolObservation(packet)).toBe(true);
    const summary = nativeReadbackSummary(packet, packet.state.created_tab_id);
    expect(summary).toMatchObject({ kind: 'tab_creation', tab_count: 128, previous_tab_count: 127, created_tab_id: 'created-tab', expected_tab_present: true });
    expect(JSON.stringify(summary).length).toBeLessThan(512);
    expect(summary).not.toHaveProperty('previous_tab_ids');
  });
});


describe('self-close handover is a preparation witness, not a closure receipt', () => {
  it.each(['missing-source', 'same-tab', 'foreign-active', 'wrong-closing', 'extra-key', 'duplicate', 'overflow'])('rejects %s handover', mutation => {
    const packet: any = structuredClone(vectors.valid.find(vector => vector.packet.state.kind === 'tab_close_handover')!.packet);
    if (mutation === 'missing-source') packet.state.tab_ids = ['survivor-tab'];
    if (mutation === 'same-tab') packet.state.active_tab_id = packet.before.tab_id;
    if (mutation === 'foreign-active') packet.state.active_tab_id = 'foreign';
    if (mutation === 'wrong-closing') packet.state.closing_tab_id = 'survivor-tab';
    if (mutation === 'extra-key') packet.state.closed = true;
    if (mutation === 'duplicate') packet.state.tab_ids.push(packet.before.tab_id);
    if (mutation === 'overflow') packet.state.tab_ids.push(...Array.from({ length: 127 }, (_, i) => `other-${i}`));
    expect(isNativeToolObservation(packet)).toBe(false);
  });
  it('projects that the original tab is still present and closing is not confirmed', () => {
    const packet: any = structuredClone(vectors.valid.find(vector => vector.packet.state.kind === 'tab_close_handover')!.packet);
    expect(isNativeToolObservation(packet)).toBe(true);
    expect(nativeReadbackSummary(packet)).toEqual({ kind: 'tab_close_handover', active_tab_id: 'survivor-tab', closing_tab_id: packet.before.tab_id, tab_count: 2, closing_tab_present: true, close_confirmed: false });
    expect(nativeReadbackSummary(packet)).not.toHaveProperty('tab_ids');
  });
});


it.each([true, false])('self-close observation preserves whether the original tab still exists (closed=%s)', closed => {
  const packet: any = structuredClone(vectors.valid.find(vector => vector.packet.state.kind === 'tab_close_handover')!.packet);
  packet.state.kind = 'tab_self_close'; if (closed) packet.state.tab_ids = [packet.state.active_tab_id];
  expect(isNativeToolObservation(packet)).toBe(true);
  expect(nativeReadbackSummary(packet)).toMatchObject({ kind: 'tab_self_close', closing_tab_present: !closed });
  packet.state.kind = 'tab_close_handover'; expect(isNativeToolObservation(packet)).toBe(!closed);
});


describe('PDF file evidence is closed, bounded and minimized for reasoning',()=>{
 const base=()=>structuredClone(vectors.valid.find(v=>v.packet.state.kind==='pdf_file')!.packet) as any;
 it.each(['path','text','authority','zero','too-short','negative','fraction','overflow','upper-hash','short-hash','unknown-format'])('rejects %s in PDF evidence',mutation=>{
  const packet=base();
  if(mutation==='path')packet.state.file_path='/private/selected.pdf';
  if(mutation==='text')packet.state.text='Private content';
  if(mutation==='authority')packet.state.authorized=true;
  if(mutation==='zero')packet.state.bytes=0;
  if(mutation==='too-short')packet.state.bytes=1;
  if(mutation==='negative')packet.state.bytes=-1;
  if(mutation==='fraction')packet.state.bytes=1.5;
  if(mutation==='overflow')packet.state.bytes=Number.MAX_SAFE_INTEGER+1;
  if(mutation==='upper-hash')packet.state.sha256='A'.repeat(64);
  if(mutation==='short-hash')packet.state.sha256='a';
  if(mutation==='unknown-format')packet.state.kind='html_file';
  expect(isNativeToolObservation(packet)).toBe(false);
 });
 it('keeps content digest in authority evidence while omitting it from the model projection',()=>{
  const packet=base();expect(isNativeToolObservation(packet)).toBe(true);
  expect(nativeReadbackSummary(packet)).toEqual({kind:'pdf_file',bytes:18946,delivered:true});
  expect(nativeReadbackSummary(packet)).not.toHaveProperty('sha256');
  const old=nativeToolObservationDigest(packet);packet.state.sha256='d'.repeat(64);expect(nativeToolObservationDigest(packet)).not.toBe(old);
 });
});


describe('page-file native wire and minimized model projection',()=>{
 const base=()=>structuredClone(vectors.valid.find(v=>v.packet.state.kind==='page_file'&&v.packet.state.format==='html_complete')!.packet) as any;
 it.each(['path','text','authority','format','zero','overflow','fraction','document-hash','bundle-hash','negative-assets','asset-overflow','asset-byte-overflow','zero-count-with-bytes','html-only-assets','mhtml-assets'])('rejects %s page-file evidence',kind=>{
  const packet=base(),s=packet.state;
  if(kind==='path')s.file_path='/private/page.html';if(kind==='text')s.text='Private';if(kind==='authority')s.approved=true;if(kind==='format')s.format='pdf';
  if(kind==='zero')s.document_bytes=0;if(kind==='overflow')s.document_bytes=Number.MAX_SAFE_INTEGER+1;if(kind==='fraction')s.document_bytes=1.5;
  if(kind==='document-hash')s.document_sha256='A'.repeat(64);if(kind==='bundle-hash')s.bundle_sha256='short';if(kind==='negative-assets')s.asset_files=-1;
  if(kind==='asset-overflow')s.asset_files=0x1_0000_0000;if(kind==='asset-byte-overflow')s.asset_bytes=Number.MAX_SAFE_INTEGER+1;
  if(kind==='zero-count-with-bytes')s.asset_files=0;if(kind==='html-only-assets')s.format='html_only';if(kind==='mhtml-assets')s.format='mhtml';
  expect(isNativeToolObservation(packet)).toBe(false);
 });
 it('omits document and bundle hashes from reasoning while keeping them in the authority digest',()=>{
  const packet=base(),before=nativeToolObservationDigest(packet);
  expect(nativeReadbackSummary(packet)).toEqual({kind:'page_file',format:'html_complete',document_bytes:424,asset_files:2,asset_bytes:102,delivered:true});
  expect(JSON.stringify(nativeReadbackSummary(packet))).not.toContain('sha256');packet.state.bundle_sha256='e'.repeat(64);expect(nativeToolObservationDigest(packet)).not.toBe(before);
 });
});


it.each([true,false])('preserves closed clipboard equality state %s without content or digest',matches=>{
 const packet:any={...structuredClone(vectors.valid[0].packet),state:{kind:'clipboard_url',matches}};expect(isNativeToolObservation(packet)).toBe(true);
 for(const extra of [{text:'PRIVATE'},{url:'https://private.test'},{sha256:'a'.repeat(64)}])expect(isNativeToolObservation({...packet,state:{...packet.state,...extra}})).toBe(false);
 expect(isNativeToolObservation({...packet,state:{kind:'clipboard_url',matches:'true'}})).toBe(false);
});
