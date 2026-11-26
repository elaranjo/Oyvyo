import { describe, expect, it } from 'vitest';
import { beginAgentInputFence, createAgentInputGuard, isAgentInputFenceCurrent } from '../core/agent_input_fence';
const keyDown = { type:'rawKeyDown', key:'Enter', code:'Enter', windowsVirtualKeyCode:13 };
const press = { type:'mousePressed', button:'left', x:20.25, y:30.75 };
describe('current action input fence', () => {
  it('does not let a new transport or nested scope reset an interrupted outer action', () => {
    const c = {}; let current=true; const outer=beginAgentInputFence(c,()=>current), guard=createAgentInputGuard(c);
    guard.before('Input.insertText',{text:'public'});current=false;
    const inner=beginAgentInputFence(c,()=>true);
    expect(()=>guard.before('Input.insertText',{text:'public'})).toThrow('interrupted');
    expect(()=>createAgentInputGuard(c).before('Input.dispatchMouseEvent',press)).toThrow('interrupted');
    inner();expect(isAgentInputFenceCurrent(c)).toBe(false);outer();outer();expect(isAgentInputFenceCurrent(c)).toBe(true);
  });
  it.each(['Input.insertText','Input.dispatchMouseEvent','Input.dispatchKeyEvent','Input.imeSetComposition'])('blocks new %s after invalidation', method => {
    const c = {}, end=beginAgentInputFence(c,()=>false);
    expect(()=>createAgentInputGuard(c).before(method,{...press,...keyDown})).toThrow('interrupted');end();
  });
  it('permits one exact owned key release, never an unowned/duplicated release or another key down', () => {
    const c = {};let current=true;const end=beginAgentInputFence(c,()=>current),g=createAgentInputGuard(c);
    g.before('Input.dispatchKeyEvent',keyDown);g.confirmed('Input.dispatchKeyEvent',keyDown);current=false;
    expect(()=>g.before('Input.dispatchKeyEvent',{...keyDown,key:'Escape',type:'keyUp'})).toThrow('interrupted');
    g.before('Input.dispatchKeyEvent',{...keyDown,type:'keyUp'});
    expect(()=>g.before('Input.dispatchKeyEvent',{...keyDown,type:'keyUp'})).toThrow('interrupted');
    expect(()=>g.before('Input.dispatchKeyEvent',keyDown)).toThrow('interrupted');end();
  });
  it('releases a confirmed button only at the owned point and consumes cleanup before an uncertain ACK', () => {
    const c = {};let current=true;const end=beginAgentInputFence(c,()=>current),g=createAgentInputGuard(c);
    g.before('Input.dispatchMouseEvent',press);g.confirmed('Input.dispatchMouseEvent',press);current=false;
    expect(()=>g.before('Input.dispatchMouseEvent',{...press,type:'mouseReleased',x:21})).toThrow('interrupted');
    g.before('Input.dispatchMouseEvent',{...press,type:'mouseReleased'});
    expect(()=>g.before('Input.dispatchMouseEvent',{...press,type:'mouseReleased'})).toThrow('interrupted');end();
  });
  it('does not invent cleanup ownership for an unconfirmed down or another WebContents', () => {
    const c = {},g=createAgentInputGuard(c);g.before('Input.dispatchMouseEvent',press);
    const end=beginAgentInputFence(c,()=>false), other=beginAgentInputFence({},()=>false);
    expect(()=>g.before('Input.dispatchMouseEvent',{...press,type:'mouseReleased'})).toThrow('interrupted');
    end();other();
  });
  it('revokes a captured action when retired, including owned cleanup, and a new scope cannot revive it', () => {
    const c = {}, end = beginAgentInputFence(c,()=>true), g = createAgentInputGuard(c);
    g.before('Input.dispatchMouseEvent',press);g.confirmed('Input.dispatchMouseEvent',press);end();
    const next=beginAgentInputFence(c,()=>true);
    expect(()=>g.before('Input.dispatchMouseEvent',press)).toThrow('interrupted');
    expect(()=>g.before('Input.dispatchMouseEvent',{...press,type:'mouseReleased'})).toThrow('interrupted');next();
  });
  it('requires a new captured input session for a new action, without a direct-input fallback', () => {
    const c = {}, old = createAgentInputGuard(c), direct = createAgentInputGuard(c,false), end=beginAgentInputFence(c,()=>true);
    expect(()=>old.before('Input.insertText',{text:'public'})).toThrow('interrupted');
    expect(()=>direct.before('Input.insertText',{text:'public'})).toThrow('interrupted');
    expect(()=>createAgentInputGuard(c).before('Input.insertText',{text:'public'})).not.toThrow();end();
  });
  it('treats a failing current-scope callback as interrupted and keeps other contents independent', () => {
    const c = {},end=beginAgentInputFence(c,()=>{throw new Error('Owner gone')});
    expect(isAgentInputFenceCurrent(c)).toBe(false);expect(isAgentInputFenceCurrent({})).toBe(true);end();
  });
});
