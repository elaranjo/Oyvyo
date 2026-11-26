import {expect,it,vi} from 'vitest';
import {copyVerifiedNativeUrl,readVerifiedNativeClipboard,isCopyableNativeUrl} from '../tools/native_clipboard_delivery';
const url='https://public.test/article?q=browser';
function clipboard(){let value='PRIVATE PREVIOUS CLIPBOARD';return {writeText:vi.fn(async(text:string)=>{value=text;}),readText:vi.fn(async()=>value),replace:(text:string)=>{value=text;}};}
it('writes the exact public URL and freshly reads it without returning URL, hashes or previous clipboard',async()=>{
 const clip=clipboard(),receipt=await copyVerifiedNativeUrl(url,clip,()=>true);expect(receipt).toEqual({status:'copied'});
 expect(clip.writeText).toHaveBeenCalledExactlyOnceWith(url);expect(clip.readText).toHaveBeenCalledTimes(2);
 expect(await readVerifiedNativeClipboard(receipt,()=>true)).toEqual({kind:'clipboard_url',matches:true});
 clip.replace('DIFFERENT PRIVATE CONTENT');const observed=await readVerifiedNativeClipboard(receipt,()=>true);expect(observed).toEqual({kind:'clipboard_url',matches:false});expect(JSON.stringify(observed)).not.toContain('PRIVATE');
 clip.replace(url);expect(await readVerifiedNativeClipboard(receipt,()=>true)).toEqual({kind:'clipboard_url',matches:true});
});
it.each(['','file:///private/data','data:text/html,private','https://user:password@public.test','https://public.test/?token=secret','https://public.test/#access_token=private','https://redacted.invalid','https://public.test/\nprivate','https://public.test/'+ 'x'.repeat(8192)])('refuses unsupported or known-redacted URL before touching clipboard: %s',async value=>{
 const clip=clipboard();expect(isCopyableNativeUrl(value)).toBe(false);expect(await copyVerifiedNativeUrl(value,clip,()=>true)).toEqual({status:'unconfirmed',written:false});expect(clip.writeText).not.toHaveBeenCalled();expect(clip.readText).not.toHaveBeenCalled();
});
it.each(['before','write','read','second-read'])('does not confirm when source retires at %s',async phase=>{
 const clip=clipboard();let live=phase!=='before';const write=clip.writeText.getMockImplementation()!,read=clip.readText.getMockImplementation()!;
 clip.writeText.mockImplementation(async text=>{await write(text);if(phase==='write')live=false;});let reads=0;
 clip.readText.mockImplementation(async()=>{const v=await read();reads++;if(phase==='read'||phase==='second-read'&&reads===2)live=false;return v;});
 expect(await copyVerifiedNativeUrl(url,clip,()=>live)).toEqual({status:'unconfirmed',written:phase!=='before'});
});
it.each(['write','read','current'])('contains %s failure without raw error or prior content',async phase=>{
 const clip=clipboard();if(phase==='write')clip.writeText.mockRejectedValue(new Error('PRIVATE'));if(phase==='read')clip.readText.mockRejectedValue(new Error('PRIVATE'));
 const receipt=await copyVerifiedNativeUrl(url,clip,()=>{if(phase==='current')throw new Error('PRIVATE');return true;});expect(receipt).toEqual({status:'unconfirmed',written:phase!=='current'});expect(JSON.stringify(receipt)).not.toContain('PRIVATE');
});
it('waits for the actual asynchronous write and refuses confirmation after invalidation',async()=>{
 const clip=clipboard();let release!:()=>void,live=true,returned=false;
 clip.writeText.mockImplementation(async text=>{await new Promise<void>(resolve=>{release=resolve;});clip.replace(text);});
 const pending=copyVerifiedNativeUrl(url,clip,()=>live).then(x=>{returned=true;return x;});await vi.waitFor(()=>expect(release).toBeTypeOf('function'));live=false;expect(returned).toBe(false);release();expect(await pending).toEqual({status:'unconfirmed',written:true});
});
it('rejects cloned, serialized and mutated receipts and failed writes as read authority',async()=>{
 const clip=clipboard(),receipt=await copyVerifiedNativeUrl(url,clip,()=>true);
 for(const clone of [{...receipt},JSON.parse(JSON.stringify(receipt)),{status:'unconfirmed',written:true}]as any[])expect(await readVerifiedNativeClipboard(clone,()=>true)).toBeUndefined();
 Object.assign(receipt,{url});expect(await readVerifiedNativeClipboard(receipt,()=>true)).toBeUndefined();
});
it('rechecks source after an asynchronous fresh read before accepting its matching value',async()=>{
 const clip=clipboard(),receipt=await copyVerifiedNativeUrl(url,clip,()=>true);let live=true;
 clip.readText.mockImplementation(async()=>{await Promise.resolve();live=false;return url;});expect(await readVerifiedNativeClipboard(receipt,()=>live)).toBeUndefined();
});
it('does not use a single matching read when the next read has been replaced',async()=>{
 const clip=clipboard(),receipt=await copyVerifiedNativeUrl(url,clip,()=>true);clip.readText.mockResolvedValueOnce(url).mockResolvedValueOnce('PRIVATE REPLACEMENT');expect(await readVerifiedNativeClipboard(receipt,()=>true)).toEqual({kind:'clipboard_url',matches:false});
});

it('preserves deliberate manual copying while keeping public policy as the task default',async()=>{
 const value='https://user:password@public.test/?token=secret';const clip=clipboard();expect(await copyVerifiedNativeUrl(value,clip,()=>true)).toEqual({status:'unconfirmed',written:false});
 expect(await copyVerifiedNativeUrl(value,clip,()=>true,'manual')).toEqual({status:'copied'});expect(clip.writeText).toHaveBeenCalledExactlyOnceWith(value);
});

it.each(['cancel', 'generation', 'throw'] as const)('checks the final synchronous boundary after an asynchronous scope check: %s', async reason => {
  const clip = clipboard(), controller = new AbortController(); let generation = 1;
  const current = () => { queueMicrotask(() => { if (reason === 'cancel') controller.abort(); if (reason === 'generation') generation++; }); return true; };
  const finalCheck = vi.fn(() => { if (reason === 'throw' || controller.signal.aborted || generation !== 1) throw new Error('PRIVATE RETIRED SOURCE'); });
  const receipt = await copyVerifiedNativeUrl(url, clip, current, 'public', finalCheck);
  expect(receipt).toEqual({ status: 'unconfirmed', written: false });
  expect(finalCheck).toHaveBeenCalledOnce(); expect(clip.writeText).not.toHaveBeenCalled(); expect(clip.readText).not.toHaveBeenCalled();
  expect(JSON.stringify(receipt)).not.toContain('PRIVATE');
});
it('checks the final boundary once immediately before writing the exact URL', async () => {
  const clip = clipboard(), order: string[] = [], write = clip.writeText.getMockImplementation()!;
  clip.writeText.mockImplementation(async text => { order.push('write'); await write(text); });
  const result = await copyVerifiedNativeUrl(url, clip, () => true, 'public', () => { order.push('guard'); });
  expect(result).toEqual({ status: 'copied' }); expect(order).toEqual(['guard', 'write']);
});
