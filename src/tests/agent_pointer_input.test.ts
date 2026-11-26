import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginAgentPointerInput, consumeAgentPointerInput, hasAgentPointerInput } from '../core/agent_pointer_input';
afterEach(() => vi.useRealTimers());
const press = { type: 'mousePressed', x: 20, y: 30, button: 'left' };
const event = { type: 'mouseDown', x: 20, y: 30, button: 'left' };
describe('one native CDP pointer expectation', () => {
  it('consumes only once and does not grant another event the same provenance', () => {
    const c = {}, release = beginAgentPointerInput(c, 'Input.dispatchMouseEvent', press);
    expect(consumeAgentPointerInput(c, event)).toBe(true);
    expect(consumeAgentPointerInput(c, event)).toBe(false);
    expect(hasAgentPointerInput(c)).toBe(true); release(); expect(hasAgentPointerInput(c)).toBe(false);
  });
  it.each([{ x: 21 }, { y: 31 }, { type: 'contextMenu' }, { button: 'right' }])('does not consume a mismatched event %j', changed => {
    const c = {}, release = beginAgentPointerInput(c, 'Input.dispatchMouseEvent', press);
    expect(consumeAgentPointerInput(c, { ...event, ...changed })).toBe(false);
    expect(consumeAgentPointerInput({}, event)).toBe(false);
    expect(consumeAgentPointerInput(c, event)).toBe(true); release();
  });
  it('expires without a retained timer and stale cleanup cannot retire a replacement', () => {
    vi.useFakeTimers(); const c = {}, first = beginAgentPointerInput(c, 'Input.dispatchMouseEvent', press);
    vi.advanceTimersByTime(1001); expect(consumeAgentPointerInput(c, event)).toBe(false);
    const second = beginAgentPointerInput(c, 'Input.dispatchMouseEvent', press); first();
    expect(consumeAgentPointerInput(c, event)).toBe(true); second(); expect(vi.getTimerCount()).toBe(0);
  });
  it('rejects overlapping pointer sends before confusing their expectations', () => {
    const c = {}, done = beginAgentPointerInput(c, 'Input.dispatchMouseEvent', press);
    expect(() => beginAgentPointerInput(c, 'Input.dispatchMouseEvent', press)).toThrow('Concurrent'); done();
    beginAgentPointerInput(c, 'Input.dispatchMouseEvent', press)();
  });
  it.each(['Input.dispatchKeyEvent', 'Runtime.evaluate'])('does not tag %s as pointer input', method => {
    const c = {}; beginAgentPointerInput(c, method, press)(); expect(hasAgentPointerInput(c)).toBe(false);
  });
  it.each([undefined, { ...press, x: NaN }, { ...press, y: Infinity }, { ...press, type: 'invalid' }])('does not create a permissive expectation for invalid/non-intercepted input %j', input => {
    const c = {}; beginAgentPointerInput(c, 'Input.dispatchMouseEvent', input)(); expect(hasAgentPointerInput(c)).toBe(false);
  });
  it('preserves exact fractional coordinates and distinct wheel type', () => {
    const c = {}, done = beginAgentPointerInput(c, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: 20.2, y: 29.8 });
    expect(consumeAgentPointerInput(c, event)).toBe(false);
    expect(consumeAgentPointerInput(c, { type: 'mouseWheel', x: 20, y: 30 })).toBe(false);
    expect(consumeAgentPointerInput(c, { type: 'mouseWheel', x: 20.2, y: 29.8 })).toBe(true); done();
  });
});

it('owns a single exact release without granting a human mouse-up the same expectation',()=>{
 const c={},done=beginAgentPointerInput(c,'Input.dispatchMouseEvent',{...press,type:'mouseReleased'});
 expect(consumeAgentPointerInput(c,{...event,type:'mouseUp',button:'right'})).toBe(false);
 expect(consumeAgentPointerInput(c,{...event,type:'mouseUp'})).toBe(true);
 expect(consumeAgentPointerInput(c,{...event,type:'mouseUp'})).toBe(false);done();
});

it('expires a staged pointer marker on elapsed time even when wall time moves backward', () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  const contents = {}, done = beginAgentPointerInput(contents, 'Input.dispatchMouseEvent', press);
  vi.advanceTimersByTime(1001); vi.setSystemTime(Date.now() - 60_000);
  expect(consumeAgentPointerInput(contents, event)).toBe(false);
  expect(hasAgentPointerInput(contents)).toBe(false); done();
});
it('does not expire a fresh pointer marker when wall time moves forward', () => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  const contents = {}, done = beginAgentPointerInput(contents, 'Input.dispatchMouseEvent', press);
  vi.setSystemTime(Date.now() + 60_000); vi.advanceTimersByTime(100);
  expect(consumeAgentPointerInput(contents, event)).toBe(true); done();
});
