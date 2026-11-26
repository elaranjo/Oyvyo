import { describe, expect, it } from 'vitest';
import vectors from './fixtures/terminal_window_close.v1.json';
import { confirmsTerminalWindowClose, isTerminalWindowCloseEvidence, terminalWindowCloseDigest, type TerminalWindowCloseEvidence } from '../tools/terminal_window_close';
import { isNativeToolObservation } from '../tools/native_tool_observation';

describe('terminal window native evidence', () => {
  it('matches closed Rust vectors and cannot be passed off as a page native readback', () => {
    for (const vector of vectors.valid) {
      expect(isTerminalWindowCloseEvidence(vector.packet)).toBe(true);
      expect(terminalWindowCloseDigest(vector.packet as TerminalWindowCloseEvidence)).toBe(vector.sha256);
      expect(isNativeToolObservation(vector.packet)).toBe(false);
    }
  });
  it('does not confirm a request, destroyed tab alone, registry removal or a replacement', () => {
    const prepared = vectors.valid[0].packet as TerminalWindowCloseEvidence;
    for (const vector of vectors.valid) {
      const packet = vector.packet as TerminalWindowCloseEvidence;
      expect(confirmsTerminalWindowClose(prepared, packet)).toBe(packet.state.kind === 'window_close_observed' && packet.state.window_destroyed);
    }
  });
  it.each(['scope', 'action', 'digest', 'extra', 'page', 'secret', 'window-with-tab', 'live-original', 'duplicate', 'foreign-active', 'overflow', 'surrogate'])('rejects false or uncorrelated %s closure', mutation => {
    const prepared = vectors.valid[0].packet as TerminalWindowCloseEvidence;
    const after: any = structuredClone(vectors.valid[3].packet);
    if (mutation === 'scope') after.before.window_id = 'other-window';
    if (mutation === 'action') after.action_id = 'other-action';
    if (mutation === 'digest') after.command_sha256 = 'f'.repeat(64);
    if (mutation === 'extra') after.approved = true;
    if (mutation === 'page') after.url = 'https://private.invalid';
    if (mutation === 'secret') after.state.page_text = 'private';
    if (mutation === 'window-with-tab') after.state.tab_ids = ['replacement'];
    if (mutation === 'live-original') after.state.closing_tab_destroyed = false;
    if (mutation === 'duplicate') { after.state.window_destroyed = false; after.state.tab_ids = ['replacement','replacement']; }
    if (mutation === 'foreign-active') after.state.active_tab_id = 'foreign';
    if (mutation === 'overflow') { after.state.window_destroyed = false; after.state.tab_ids = Array.from({ length: 129 }, (_, i) => `tab-${i}`); }
    if (mutation === 'surrogate') after.action_id = '\ud800';
    expect(confirmsTerminalWindowClose(prepared, after)).toBe(false);
    if (!['scope','action','digest'].includes(mutation)) expect(isTerminalWindowCloseEvidence(after)).toBe(false);
  });
});
