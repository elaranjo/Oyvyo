import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatPanel } from '../ui/ChatPanel';
import { I18nProvider } from '../ui/i18n';
import { observeAgentStatus, parseInteractionWaitProgress, reduceInteractionWait } from '../ui/interaction_wait';
const waiting={type:'interactionWait' as const,waiting:true,reason:'native_input_active' as const,taskId:'task-public',objectiveRevision:2,generation:4};
describe('interaction wait event projection',()=>{
 it('clears only matching current waits and rejects stale revisions/generations',()=>{
  const state=reduceInteractionWait(null,{busy:true,progress:waiting});expect(state).toEqual(waiting);
  for(const patch of [{taskId:'another-task'},{objectiveRevision:1},{generation:3}])expect(reduceInteractionWait(state,{busy:true,progress:{...waiting,...patch,waiting:false}})).toBe(state);
  expect(reduceInteractionWait(state,{busy:true,progress:{...waiting,waiting:false}})).toBeNull();
 });
 it('clears waiting on terminal busy=false even with a contradictory waiting payload',()=>{
  expect(reduceInteractionWait(waiting,{busy:false,progress:waiting})).toBeNull();
  expect(reduceInteractionWait(null,{progress:waiting})).toBeNull();
 });
 it.each([null,[],{...waiting,reason:Object.create(null)},{...waiting,reason:'raw page text'}, {...waiting,waiting:'false'}, {...waiting,taskId:''},{...waiting,objectiveRevision:Infinity},{...waiting,generation:1.2}])('rejects malformed or uncorrelated payload %j',payload=>{
  expect(parseInteractionWaitProgress(payload)).toBeUndefined();expect(reduceInteractionWait(waiting,{busy:true,progress:payload})).toBe(waiting);
 });
 it('projects only the declared correlation fields, never raw message or extra context',()=>{
  expect(parseInteractionWaitProgress({...waiting,message:'PRIVATE_TEST',page:'PRIVATE_TEST'})).toEqual(waiting);
 });
});
describe('visible interaction wait',()=>{
 beforeEach(()=>vi.stubGlobal('window',{electronBrowser:{isMac:true}}));
 afterEach(()=>vi.unstubAllGlobals());
 it.each([['en','task_tab_inactive','Waiting for the task tab'],['en','native_input_active','Waiting for your interaction'],['pt-BR','task_tab_inactive','Aguardando a aba da tarefa'],['pt-BR','native_input_active','Aguardando sua interação']] as const)('renders %s/%s without stale execution/thinking and preserves cancel', (locale,reason,label)=>{
  const html=renderToStaticMarkup(React.createElement(I18nProvider,{locale,children:React.createElement(ChatPanel,{messages:[],onSendMessage:()=>{},onAbortAgent:()=>{},connectionStatus:'open',agentBusy:true,interactionWaitReason:reason,lastAction:'PRIVATE_OLD_ACTION',lastThinking:'PRIVATE_OLD_THOUGHT',thinkingOpen:true,onToggleThinking:()=>{}})}));
  expect(html).toContain(label);expect(html).toContain('role="status"');expect(html).toContain('aria-live="polite"');
  expect(html).not.toContain('PRIVATE_OLD_ACTION');expect(html).not.toContain('PRIVATE_OLD_THOUGHT');expect(html).toContain(locale==='en'?'Stop':'Parar');
 });
});

describe('agent status hydration ordering', () => {
 it('subscribes before reading and hydrates a quiet subscription', async () => {
  const receive = vi.fn(), unsubscribe = vi.fn(), order: string[] = [];
  const dispose = observeAgentStatus({ subscribe: () => { order.push('subscribe'); return unsubscribe; },
    read: async () => { order.push('read'); return { busy:true, progress:waiting }; } }, receive);
  await vi.waitFor(() => expect(receive).toHaveBeenCalledWith({ busy:true, progress:waiting }));
  expect(order).toEqual(['subscribe','read']); dispose(); expect(unsubscribe).toHaveBeenCalledOnce();
 });
 it.each(['completion','resume'])('ignores a stale waiting snapshot after live %s', async mode => {
  let publish!: (event: unknown) => void, resolve!: (event: unknown) => void;
  const read = vi.fn(() => new Promise(resolveSnapshot => { resolve = resolveSnapshot; })), receive = vi.fn();
  const dispose = observeAgentStatus({ subscribe: callback => { publish = callback; return () => {}; }, read }, receive);
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  const live = mode === 'completion' ? {busy:false} : {busy:true,progress:{...waiting,waiting:false}};
  publish(live); resolve({busy:true,progress:waiting}); await Promise.resolve(); await Promise.resolve();
  expect(receive.mock.calls).toEqual([[live]]); dispose();
 });
 it('retires both late snapshots and callbacks when the effect is replaced', async () => {
  let publish!: (event: unknown) => void, resolve!: (event: unknown) => void;
  const read = vi.fn(() => new Promise(resolveSnapshot => { resolve = resolveSnapshot; })), receive = vi.fn(), unsubscribe = vi.fn();
  const dispose = observeAgentStatus({subscribe: callback => {publish=callback;return unsubscribe;},read},receive);
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce()); dispose();
  publish({busy:true,progress:waiting}); resolve({busy:true,progress:waiting}); await Promise.resolve(); await Promise.resolve();
  expect(receive).not.toHaveBeenCalled(); expect(unsubscribe).toHaveBeenCalledOnce();
 });
 it('keeps live events working when the snapshot query fails', async () => {
  let publish!: (event: unknown) => void;
  const receive=vi.fn();
  const dispose=observeAgentStatus({subscribe: callback=>{publish=callback;return ()=>{};},read:async()=>{throw new Error('IPC unavailable');}},receive);
  await Promise.resolve();await Promise.resolve();publish({busy:false});expect(receive).toHaveBeenCalledWith({busy:false});dispose();
 });
});
