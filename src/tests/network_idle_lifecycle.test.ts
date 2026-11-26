import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { BrowserManager } from '../core/browser_manager';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
function fixture() {
  const client = Object.assign(new EventEmitter(), { Network: { enable: vi.fn(async () => {}) } });
  const manager = new BrowserManager();
  (manager as any).client = client;
  vi.spyOn(manager, 'ensureConnection').mockResolvedValue(client as never);
  return { client, manager };
}
it('subscribes to the actual CDP client and removes every listener on abort', async () => {
  vi.useFakeTimers();const {client,manager}=fixture(),controller=new AbortController();
  let result: boolean | undefined;
  const waiting=manager.waitForNetworkIdle({idleTimeMs:10,timeoutMs:100,signal:controller.signal}).then(value=>{result=value;});
  await vi.advanceTimersByTimeAsync(0);
  expect(client.listenerCount('Network.requestWillBeSent')).toBe(1);
  client.emit('Network.requestWillBeSent',{requestId:'public-request'});
  await vi.advanceTimersByTimeAsync(20);expect(result).toBeUndefined();
  controller.abort();await vi.advanceTimersByTimeAsync(0);expect(result).toBe(false);
  expect(client.eventNames()).toEqual([]);expect(vi.getTimerCount()).toBe(0);
  await waiting;
});
it('does not connect or enable a network domain for a signal already aborted', async () => {
  const {client,manager}=fixture(),controller=new AbortController();controller.abort();
  expect(await manager.waitForNetworkIdle({timeoutMs:100,signal:controller.signal})).toBe(false);
  expect(manager.ensureConnection).not.toHaveBeenCalled();expect(client.Network.enable).not.toHaveBeenCalled();
});
it('counts redirect request IDs once and ignores unrelated completion events', async () => {
  vi.useFakeTimers();const {client,manager}=fixture();let result:boolean|undefined;
  const waiting=manager.waitForNetworkIdle({idleTimeMs:10,timeoutMs:100}).then(value=>{result=value;});
  await vi.advanceTimersByTimeAsync(0);
  client.emit('Network.requestWillBeSent',{requestId:'redirected'});
  client.emit('Network.requestWillBeSent',{requestId:'redirected',redirectResponse:{status:302}});
  client.emit('Network.loadingFinished',{requestId:'unrelated'});
  await vi.advanceTimersByTimeAsync(20);expect(result).toBeUndefined();
  client.emit('Network.loadingFinished',{requestId:'redirected'});
  await vi.advanceTimersByTimeAsync(10);expect(await waiting).toBeUndefined();expect(result).toBe(true);
  expect(client.eventNames()).toEqual([]);expect(vi.getTimerCount()).toBe(0);
});
it('cleans subscriptions immediately but holds admission until a cancelled enable receipt settles', async () => {
  vi.useFakeTimers();const {client,manager}=fixture(),controller=new AbortController();let enable!:()=>void;
  client.Network.enable.mockImplementationOnce(()=>new Promise<void>(resolve=>{enable=resolve;}));
  const waiting=manager.waitForNetworkIdle({timeoutMs:100,signal:controller.signal});
  await vi.advanceTimersByTimeAsync(0);expect(client.listenerCount('Network.requestWillBeSent')).toBe(1);
  controller.abort();expect(await waiting).toBe(false);
  expect(client.eventNames()).toEqual([]);expect(vi.getTimerCount()).toBe(0);
  expect(await manager.waitForNetworkIdle({timeoutMs:100})).toBe(false);
  expect(client.Network.enable).toHaveBeenCalledOnce();
  enable();await vi.advanceTimersByTimeAsync(0);
  const fresh=manager.waitForNetworkIdle({idleTimeMs:10,timeoutMs:100});
  await vi.advanceTimersByTimeAsync(10);expect(await fresh).toBe(true);
  expect(client.eventNames()).toEqual([]);
});
it.each(['disconnect','Page.frameNavigated','Page.frameDetached'])('releases only its subscriptions on %s', async event => {
  vi.useFakeTimers();const {client,manager}=fixture(),other=vi.fn();client.on('Network.requestWillBeSent',other);
  const waiting=manager.waitForNetworkIdle({idleTimeMs:10,timeoutMs:100});await vi.advanceTimersByTimeAsync(0);
  client.emit(event,{});expect(await waiting).toBe(false);
  expect(client.listeners('Network.requestWillBeSent')).toEqual([other]);expect(vi.getTimerCount()).toBe(0);
});
it('cleans a failed Network.enable without declaring silence', async () => {
  const {client,manager}=fixture();client.Network.enable.mockRejectedValue(new Error('controlled domain unavailable'));
  expect(await manager.waitForNetworkIdle({timeoutMs:100})).toBe(false);expect(client.eventNames()).toEqual([]);
});
it.each([{timeoutMs:0},{timeoutMs:Infinity},{idleTimeMs:0},{idleTimeMs:1.5}])('rejects invalid network limits before connecting: %j', async options => {
  const {manager}=fixture();expect(await manager.waitForNetworkIdle(options)).toBe(false);expect(manager.ensureConnection).not.toHaveBeenCalled();
});
it('rejects a scope revision changed during native enable and removes subscriptions', async () => {
  const {client,manager}=fixture();client.Network.enable.mockImplementation(async()=>{(manager as any).agentScopeRevision++;});
  expect(await manager.waitForNetworkIdle({timeoutMs:100})).toBe(false);expect(client.eventNames()).toEqual([]);
});
it('declines a network sample that exceeds its pending-request budget without retaining listeners', async () => {
  vi.useFakeTimers();const {client,manager}=fixture();
  const waiting=manager.waitForNetworkIdle({idleTimeMs:10,timeoutMs:100});await vi.advanceTimersByTimeAsync(0);
  for(let i=0;i<=4096;i++)client.emit('Network.requestWillBeSent',{requestId:String(i)});
  expect(await waiting).toBe(false);expect(client.eventNames()).toEqual([]);expect(vi.getTimerCount()).toBe(0);
});
