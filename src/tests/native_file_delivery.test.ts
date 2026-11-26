import { expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writeVerifiedNativeFile, readVerifiedNativeFile, NativeFileDeliveryError } from '../tools/native_file_delivery';
async function fixture(run:(root:string,destination:string)=>Promise<void>) {
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'oyvyo-export-test-'));
 try {await run(root,path.join(root,'selected.pdf'));}finally{await fs.rm(root,{recursive:true,force:true});}
}
const payload=Buffer.from('%PDF-1.7\n'+ 'Public export content. '.repeat(7000));
it('confirms actual bytes through the selected file and leaves no staging artifacts',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');const result=await writeVerifiedNativeFile(dest,payload,()=>true);
 expect(result).toEqual({status:'delivered',schemaVersion:1,bytes:payload.length,sha256:createHash('sha256').update(payload).digest('hex')});
 expect(await fs.readFile(dest)).toEqual(payload);expect(await fs.readdir(root)).toEqual(['selected.pdf']);
 if(process.platform!=='win32')expect((await fs.stat(dest)).mode&0o077).toBe(0);
}));
it.each(['false','throws'])('does not touch the selected destination if initial scope %s',mode=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');const result=await writeVerifiedNativeFile(dest,payload,()=>{if(mode==='throws')throw new Error('Invalid scope');return false;});
 expect(result).toEqual({status:'context_changed',committed:false});expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.pdf']);
}));
it('cleans a real staged file when scope retires before commit and preserves the existing file',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let stagedBytesSeen=false;
 const result=await writeVerifiedNativeFile(dest,payload,async()=>{
  for(const name of await fs.readdir(root))if(name.startsWith('.oyvyo-export-')){
   const stat=await fs.stat(path.join(root,name,'payload')).catch(()=>undefined);if(stat?.size){stagedBytesSeen=true;return false;}
  }return true;
 });
 expect(stagedBytesSeen).toBe(true);expect(result).toEqual({status:'context_changed',committed:false});expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.pdf']);
}));
it('reports the committed file when context retires after rename without deleting it',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');const result=await writeVerifiedNativeFile(dest,payload,async()=>!(await fs.readFile(dest)).equals(payload));
 expect(result).toEqual({status:'context_changed',committed:true});expect(await fs.readFile(dest)).toEqual(payload);expect(await fs.readdir(root)).toEqual(['selected.pdf']);
}));
it.skipIf(process.platform==='win32')('replaces a selected symlink without following it to another file',()=>fixture(async(root,dest)=>{
 const other=path.join(root,'other.pdf');await fs.writeFile(other,'PRESERVE');await fs.symlink(other,dest);
 expect((await writeVerifiedNativeFile(dest,payload,()=>true)).status).toBe('delivered');expect(await fs.readFile(other,'utf8')).toBe('PRESERVE');expect((await fs.lstat(dest)).isSymbolicLink()).toBe(false);
}));
it('never reports delivery for a different same-sized file replaced after commit',()=>fixture(async(root,dest)=>{
 const expected=Buffer.from('EXPECTED'),different=Buffer.from('REPLACED');await fs.writeFile(dest,'ORIGINAL');let replaced=false;
 await expect(writeVerifiedNativeFile(dest,expected,async()=>{
  if(!replaced&&(await fs.readFile(dest)).equals(expected)){replaced=true;await fs.unlink(dest);await fs.writeFile(dest,different);}return true;
 })).rejects.toMatchObject({name:'NativeFileDeliveryError',committed:true});
 expect(replaced).toBe(true);expect(await fs.readFile(dest)).toEqual(different);expect(await fs.readdir(root)).toEqual(['selected.pdf']);
}));
it('does not replace the destination if the caller mutates data during an awaited scope check',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');const data=Buffer.from('EXPECTED');
 await expect(writeVerifiedNativeFile(dest,data,()=>{data.fill('x');return true;})).rejects.toMatchObject({committed:false});
 expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.pdf']);
}));
it('keeps filesystem failure generic and does not create a missing destination hierarchy',()=>fixture(async(root)=>{
 try {await writeVerifiedNativeFile(path.join(root,'missing','file.pdf'),payload,()=>true);throw new Error('Unexpected delivery');}
 catch(error){expect(error).toBeInstanceOf(NativeFileDeliveryError);expect(error).toMatchObject({committed:false,message:'Native export could not be verified'});expect((error as Error).message).not.toContain(root);}
 expect(await fs.readdir(root)).toEqual([]);
}));
it('rejects relative destinations and empty data before touching the filesystem',()=>fixture(async(root,dest)=>{
 await expect(writeVerifiedNativeFile('relative.pdf',payload,()=>true)).rejects.toBeInstanceOf(NativeFileDeliveryError);
 await expect(writeVerifiedNativeFile(dest,Buffer.alloc(0),()=>true)).rejects.toBeInstanceOf(NativeFileDeliveryError);expect(await fs.readdir(root)).toEqual([]);
}));
it('retires before opening a payload if context changed while the private directory was created',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let retiredBeforePayload=false;
 const result=await writeVerifiedNativeFile(dest,payload,async()=>{
  const staging=(await fs.readdir(root)).find(name=>name.startsWith('.oyvyo-export-'));
  if(staging){expect(await fs.readdir(path.join(root,staging))).toEqual([]);retiredBeforePayload=true;return false;}return true;
 });
 expect(retiredBeforePayload).toBe(true);expect(result).toEqual({status:'context_changed',committed:false});expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.pdf']);
}));


it('independently reads the delivered file again and detects later replacement, not a cached receipt',()=>fixture(async(root,dest)=>{
 const receipt=await writeVerifiedNativeFile(dest,payload,()=>true);if(receipt.status!=='delivered')throw new Error('Missing delivery');
 expect(await readVerifiedNativeFile(dest,receipt,()=>true)).toEqual({kind:'pdf_file',bytes:payload.length,sha256:receipt.sha256});
 const changed=Buffer.from(payload);changed[10]^=1;await fs.writeFile(dest,changed);
 expect(await readVerifiedNativeFile(dest,receipt,()=>true)).toBeUndefined();expect(await fs.readFile(dest)).toEqual(changed);
 expect(await fs.readdir(root)).toEqual(['selected.pdf']);
}));
it.each(['missing','directory','changed-size','invalid-header','context','context-error'])('withholds fresh readback for %s and leaves current filesystem untouched',kind=>fixture(async(root,dest)=>{
 const receipt=await writeVerifiedNativeFile(dest,payload,()=>true);if(receipt.status!=='delivered')throw new Error('Missing delivery');
 if(kind==='missing')await fs.unlink(dest);
 if(kind==='directory'){await fs.unlink(dest);await fs.mkdir(dest);}
 if(kind==='changed-size')await fs.appendFile(dest,'changed');
 if(kind==='invalid-header'){const data=Buffer.from(payload);data.fill('x',0,5);await fs.writeFile(dest,data);receipt.sha256=createHash('sha256').update(data).digest('hex');}
 const before=await fs.readdir(root);expect(await readVerifiedNativeFile(dest,receipt,()=>{if(kind==='context-error')throw new Error('Private');return kind!=='context';})).toBeUndefined();expect(await fs.readdir(root)).toEqual(before);
}));
it('cancels fresh readback between real read chunks without deleting the delivered file',()=>fixture(async(root,dest)=>{
 const receipt=await writeVerifiedNativeFile(dest,payload,()=>true);if(receipt.status!=='delivered')throw new Error('Missing delivery');let checks=0;
 expect(await readVerifiedNativeFile(dest,receipt,()=>++checks<3)).toBeUndefined();expect(checks).toBe(3);expect(await fs.readFile(dest)).toEqual(payload);
}));
it.each(['empty-hash','zero','overflow','extra-key','wrong-version'])('rejects malformed receipt %s before reading',kind=>fixture(async(root,dest)=>{
 const receipt:any={status:'delivered',schemaVersion:1,bytes:payload.length,sha256:'a'.repeat(64)};
 if(kind==='empty-hash')receipt.sha256='';if(kind==='zero')receipt.bytes=0;if(kind==='overflow')receipt.bytes=Number.MAX_SAFE_INTEGER+1;if(kind==='extra-key')receipt.file_path=dest;if(kind==='wrong-version')receipt.schemaVersion=2;
 expect(await readVerifiedNativeFile(dest,receipt,()=>{throw new Error('Must not check scope');})).toBeUndefined();expect(await fs.readdir(root)).toEqual([]);
}));

it.skipIf(process.platform==='win32')('does not follow a replacement symlink on fresh readback',()=>fixture(async(root,dest)=>{
 const receipt=await writeVerifiedNativeFile(dest,payload,()=>true);if(receipt.status!=='delivered')throw new Error('Missing delivery');
 const target=path.join(root,'target.pdf');await fs.rename(dest,target);await fs.symlink(target,dest);
 expect(await readVerifiedNativeFile(dest,receipt,()=>true)).toBeUndefined();expect(await fs.readFile(target)).toEqual(payload);expect((await fs.lstat(dest)).isSymbolicLink()).toBe(true);
}));
it.skipIf(process.platform==='win32')('rejects a replacement FIFO without waiting for a writer or modifying it',()=>fixture(async(_root,dest)=>{
 const receipt=await writeVerifiedNativeFile(dest,payload,()=>true);if(receipt.status!=='delivered')throw new Error('Missing delivery');
 await fs.unlink(dest);execFileSync('/usr/bin/mkfifo',[dest]);
 let deadline:ReturnType<typeof setTimeout>|undefined;
 try {
  const result=await Promise.race([readVerifiedNativeFile(dest,receipt,()=>true).then(value=>({timely:true,value})),new Promise<{timely:false}>(resolve=>{deadline=setTimeout(()=>resolve({timely:false}),1000);})]);
  expect(result).toEqual({timely:true,value:undefined});expect((await fs.lstat(dest)).isFIFO()).toBe(true);
 }finally{
  if(deadline)clearTimeout(deadline);
  const writer=await fs.open(dest,constants.O_WRONLY|constants.O_NONBLOCK).catch(()=>undefined);await writer?.close();
 }
}));


it.skipIf(process.platform==='win32')('rejects a FIFO substituted after commit without waiting for a writer or deleting the destination',()=>fixture(async(root,dest)=>{
 let replaced=false;
 await expect(writeVerifiedNativeFile(dest,payload,async()=>{
  const stat=await fs.lstat(dest).catch(()=>undefined);
  if(!replaced&&stat?.isFile()&&stat.size===payload.length){
   replaced=true;await fs.unlink(dest);execFileSync('/usr/bin/mkfifo',[dest]);
  }
  return true;
 })).rejects.toMatchObject({name:'NativeFileDeliveryError',committed:true,message:'Native export could not be verified'});
 expect(replaced).toBe(true);expect((await fs.lstat(dest)).isFIFO()).toBe(true);expect(await fs.readdir(root)).toEqual(['selected.pdf']);
}));

it.each(['cancel','generation','throw'])('refuses the final async-check/rename gap without replacing selected bytes: %s',reason=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let closed=false,generation=1;const controller=new AbortController();const open=fs.open.bind(fs);
 const opening=vi.spyOn(fs,'open').mockImplementation((async(...args:any[])=>{
  const handle=await (open as any)(...args);
  if(args[1]==='wx+'){const close=handle.close.bind(handle);handle.close=async()=>{await close();closed=true;};}return handle;
 })as any);
 const rename=vi.spyOn(fs,'rename');const guard=vi.fn(()=>{if(reason==='throw'||controller.signal.aborted||generation!==1)throw new Error('PRIVATE RETIRED SOURCE');});
 try{
  const current=async()=>{const snapshot=!controller.signal.aborted&&generation===1;if(closed)queueMicrotask(()=>{if(reason==='cancel')controller.abort();if(reason==='generation')generation++;});return snapshot;};
  const result=await writeVerifiedNativeFile(dest,payload,current,guard);
  expect(result).toEqual({status:'context_changed',committed:false});expect(guard).toHaveBeenCalledOnce();expect(rename).not.toHaveBeenCalled();expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.pdf']);
 }finally{opening.mockRestore();rename.mockRestore();}
}));
it('the final guard is adjacent to rename and cannot turn a dispatched write into a rollback',()=>fixture(async(_root,dest)=>{
 const order:string[]=[];const rename=fs.rename.bind(fs);const spy=vi.spyOn(fs,'rename').mockImplementation(async(...args)=>{order.push('rename');await rename(...args);});
 try{const result=await writeVerifiedNativeFile(dest,payload,()=>true,()=>{order.push('guard');});expect(result.status).toBe('delivered');expect(order).toEqual(['guard','rename']);expect(await fs.readFile(dest)).toEqual(payload);}finally{spy.mockRestore();}
}));
