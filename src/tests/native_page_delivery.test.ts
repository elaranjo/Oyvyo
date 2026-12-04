import {expect,it,vi} from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {saveVerifiedNativePage,readVerifiedNativePage,NativePageDeliveryError,type NativePageFormat} from '../tools/native_page_delivery';
import {isAgentNativePageArtifactSafe} from '../tools/native_page_privacy';
async function fixture(run:(root:string,destination:string)=>Promise<void>){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'oyvyo-page-test-'));
 try{await run(root,path.join(root,'selected.html'));}finally{await fs.rm(root,{recursive:true,force:true});}
}
const html=Buffer.from('<!DOCTYPE html><html><body>Public receipt 37</body></html>');
const mhtml=Buffer.from('From: <Saved by Blink>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="public"\r\n\r\n--public\r\nContent-Type: text/html\r\n\r\n<html>Public receipt 37</html>\r\n--public--\r\n');
const hash=(body:Buffer)=>createHash('sha256').update(body).digest('hex');
const assetsFor=(file:string)=>path.join(path.dirname(file),path.basename(file,path.extname(file))+'_files');
it.each(['HTMLOnly','MHTML']as NativePageFormat[])('delivers and independently reads actual %s bytes at the exact selected path',format=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let captured='';const data=format==='MHTML'?mhtml:html;
 const result=await saveVerifiedNativePage(dest,format,async(file,received)=>{captured=file;expect(received).toBe(format);expect(file).not.toBe(dest);if(process.platform!=='win32')expect((await fs.stat(path.dirname(file))).mode&0o077).toBe(0);await fs.writeFile(file,data);},()=>true);
 expect(result).toMatchObject({status:'delivered',schemaVersion:1,format,bytes:data.length,sha256:hash(data),assetFiles:0,assetBytes:0});expect(JSON.stringify(result)).not.toContain(root);
 expect(await fs.readFile(dest)).toEqual(data);expect(await fs.readdir(root)).toEqual(['selected.html']);await expect(fs.stat(captured)).rejects.toMatchObject({code:'ENOENT'});
}));
it('publishes a complete HTML bundle with unique related resources and preserves existing unrelated resources',()=>fixture(async(root,dest)=>{
 const prior=path.join(root,'selected_files');await fs.mkdir(prior);await fs.writeFile(path.join(prior,'preserve.txt'),'PRESERVE');let htmlBody:Buffer|undefined,folder='';
 const result=await saveVerifiedNativePage(dest,'HTMLComplete',async file=>{
  folder=path.basename(assetsFor(file));await fs.mkdir(path.join(assetsFor(file),'nested'),{recursive:true});
  await fs.writeFile(path.join(assetsFor(file),'style.css'),'body{color:green}');await fs.writeFile(path.join(assetsFor(file),'nested','image.png'),Buffer.from([1,2,3]));
  htmlBody=Buffer.from(`<!doctype html><html><link rel="stylesheet" href="${folder}/style.css"><img src="${folder}/nested/image.png"><p>Public receipt 37</p></html>`);await fs.writeFile(file,htmlBody);
 },()=>true);
 expect(result).toMatchObject({status:'delivered',format:'HTMLComplete',assetFiles:2,assetBytes:20});expect(await fs.readFile(dest)).toEqual(htmlBody);expect(await fs.readFile(path.join(root,folder,'style.css'),'utf8')).toBe('body{color:green}');expect(await fs.readFile(path.join(root,folder,'nested','image.png'))).toEqual(Buffer.from([1,2,3]));
 expect(await fs.readFile(path.join(prior,'preserve.txt'),'utf8')).toBe('PRESERVE');expect((await fs.readdir(root)).sort()).toEqual([folder,'selected.html','selected_files'].sort());
 if(process.platform!=='win32')expect((await fs.stat(path.join(root,folder))).mode&0o077).toBe(0);
}));
it('allows complete HTML with no resources without fabricating a directory',()=>fixture(async(root,dest)=>{
 expect(await saveVerifiedNativePage(dest,'HTMLComplete',file=>fs.writeFile(file,html),()=>true)).toMatchObject({status:'delivered',assetFiles:0,assetBytes:0});expect(await fs.readdir(root)).toEqual(['selected.html']);
}));
it('withholds agent page delivery when captured HTML or a related resource contains credential material',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let folder='';
 await expect(saveVerifiedNativePage(dest,'HTMLComplete',async file=>{
  folder=path.basename(assetsFor(file));await fs.mkdir(assetsFor(file));
  await fs.writeFile(path.join(assetsFor(file),'style.css'),'.x{--access_token:synthetic-export-secret}');
  await fs.writeFile(file,Buffer.from('<!doctype html><html><link rel=\"stylesheet\" href=\"'+folder+'/style.css\"><p>Public receipt</p></html>'));
 },()=>true,undefined,isAgentNativePageArtifactSafe)).rejects.toMatchObject({name:'NativePageDeliveryError',committed:false,assetsPublished:false});
 expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.html']);
}));
it.each(['initial','capture'])('does not replace an existing document if context retires at %s',phase=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let captured=false,valid=phase!=='initial';
 const result=await saveVerifiedNativePage(dest,'HTMLOnly',async file=>{captured=true;await fs.writeFile(file,html);valid=false;},()=>valid);
 expect(result).toEqual({status:'context_changed',committed:false,assetsPublished:false});expect(captured).toBe(phase==='capture');expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.html']);
}));
it('retains published resources if context retires before the selected HTML commit',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let folder='';
 const result=await saveVerifiedNativePage(dest,'HTMLComplete',async file=>{folder=path.basename(assetsFor(file));await fs.mkdir(assetsFor(file));await fs.writeFile(path.join(assetsFor(file),'public.txt'),'PUBLIC');await fs.writeFile(file,html);},async()=>!folder||!(await fs.readdir(root)).includes(folder));
 expect(result).toEqual({status:'context_changed',committed:false,assetsPublished:true});expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readFile(path.join(root,folder,'public.txt'),'utf8')).toBe('PUBLIC');expect((await fs.readdir(root)).sort()).toEqual([folder,'selected.html'].sort());
}));
it('does not roll back a committed document when context retires after rename',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');const result=await saveVerifiedNativePage(dest,'HTMLOnly',file=>fs.writeFile(file,html),async()=>!(await fs.readFile(dest)).equals(html));
 expect(result).toEqual({status:'context_changed',committed:true,assetsPublished:false});expect(await fs.readFile(dest)).toEqual(html);expect(await fs.readdir(root)).toEqual(['selected.html']);
}));
it.each(['missing','empty','wrong-format','extra-output','resource-directory','capture-error'])('rejects %s without announcing delivery or changing the selected file',kind=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');
 await expect(saveVerifiedNativePage(dest,'HTMLOnly',async file=>{
  if(kind==='capture-error')throw new Error('/private/captured');if(kind==='missing')return;
  await fs.writeFile(file,kind==='empty'?Buffer.alloc(0):kind==='wrong-format'?mhtml:html);
  if(kind==='extra-output')await fs.writeFile(path.join(path.dirname(file),'unexpected.txt'),'UNKNOWN');
  if(kind==='resource-directory')await fs.mkdir(assetsFor(file));
 },()=>true)).rejects.toMatchObject({name:'NativePageDeliveryError',committed:false,assetsPublished:false,message:'Native page export could not be verified'});
 expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.html']);
}));
it.skipIf(process.platform==='win32')('rejects a symbolic resource instead of exporting a linked file',()=>fixture(async(root,dest)=>{
 const other=path.join(root,'preserve.txt');await fs.writeFile(other,'PRESERVE');
 await expect(saveVerifiedNativePage(dest,'HTMLComplete',async file=>{await fs.mkdir(assetsFor(file));await fs.symlink(other,path.join(assetsFor(file),'link.txt'));await fs.writeFile(file,html);},()=>true)).rejects.toBeInstanceOf(NativePageDeliveryError);
 expect(await fs.readFile(other,'utf8')).toBe('PRESERVE');expect(await fs.readdir(root)).toEqual(['preserve.txt']);
}));
it('detects resource mutation after the root commit and preserves both files as uncertain',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let folder='',mutated=false;
 await expect(saveVerifiedNativePage(dest,'HTMLComplete',async file=>{folder=path.basename(assetsFor(file));await fs.mkdir(assetsFor(file));await fs.writeFile(path.join(assetsFor(file),'asset.txt'),'EXPECTED');await fs.writeFile(file,html);},async()=>{
  if(!mutated&&(await fs.readFile(dest)).equals(html)){mutated=true;await fs.writeFile(path.join(root,folder,'asset.txt'),'REPLACED');}return true;
 })).rejects.toMatchObject({committed:true,assetsPublished:true});
 expect(mutated).toBe(true);expect(await fs.readFile(dest)).toEqual(html);expect(await fs.readFile(path.join(root,folder,'asset.txt'),'utf8')).toBe('REPLACED');
}));
it('rejects unsupported format and relative path before native capture',()=>fixture(async(root,dest)=>{
 let captures=0;const capture=async()=>{captures++;};
 await expect(saveVerifiedNativePage(dest,'PDF' as NativePageFormat,capture,()=>true)).rejects.toBeInstanceOf(NativePageDeliveryError);
 await expect(saveVerifiedNativePage('relative.html','HTMLOnly',capture,()=>true)).rejects.toBeInstanceOf(NativePageDeliveryError);expect(captures).toBe(0);expect(await fs.readdir(root)).toEqual([]);
}));

it('does not publish a captured resource directory that contains no files',()=>fixture(async(root,dest)=>{
 const result=await saveVerifiedNativePage(dest,'HTMLComplete',async file=>{await fs.mkdir(path.join(assetsFor(file),'empty'),{recursive:true});await fs.writeFile(file,html);},()=>true);
 expect(result).toMatchObject({status:'delivered',assetFiles:0,assetBytes:0});expect(await fs.readdir(root)).toEqual(['selected.html']);
}));


async function capturedPage(destination:string,format:NativePageFormat='HTMLComplete'){
 return saveVerifiedNativePage(destination,format,async file=>{
  if(format==='HTMLComplete'){await fs.mkdir(assetsFor(file));await fs.writeFile(path.join(assetsFor(file),'style.css'),'PUBLIC CSS');}
  await fs.writeFile(file,format==='MHTML'?mhtml:html);
 },()=>true);
}
it.each(['HTMLOnly','HTMLComplete','MHTML']as NativePageFormat[])('freshly reads an owned %s document and resources without exposing locations',format=>fixture(async(root,dest)=>{
 const receipt=await capturedPage(dest,format);if(receipt.status!=='delivered')throw new Error('Missing delivery');
 const before=(await fs.readdir(root)).sort(),state=await readVerifiedNativePage(receipt,()=>true);
 expect(state).toEqual({kind:'page_file',format:({HTMLOnly:'html_only',HTMLComplete:'html_complete',MHTML:'mhtml'}as const)[format],document_bytes:receipt.bytes,document_sha256:receipt.sha256,asset_files:receipt.assetFiles,asset_bytes:receipt.assetBytes,bundle_sha256:receipt.bundleSha256});
 expect(JSON.stringify(state)).not.toContain(root);expect(JSON.stringify(state)).not.toContain('style.css');expect((await fs.readdir(root)).sort()).toEqual(before);
}));
it('refuses copied, serialized or forged receipts before any location can be read',()=>fixture(async(_root,dest)=>{
 const receipt=await capturedPage(dest);let called=false;
 for(const copy of [{...receipt},JSON.parse(JSON.stringify(receipt)),{status:'delivered',schemaVersion:1,format:'HTMLOnly',bytes:html.length,sha256:hash(html),assetFiles:0,assetBytes:0,bundleSha256:'a'.repeat(64)}]){
  expect(await readVerifiedNativePage(copy as any,()=>{called=true;return true;})).toBeUndefined();
 }
 expect(called).toBe(false);
}));
it.each(['extra','format','bytes','hash','asset-count','asset-bytes','bundle'])('rejects mutated %s receipt metadata without accepting a new location or result',kind=>fixture(async(_root,dest)=>{
 const receipt:any=await capturedPage(dest);
 if(kind==='extra')receipt.filePath=dest;if(kind==='format')receipt.format='MHTML';if(kind==='bytes')receipt.bytes++;if(kind==='hash')receipt.sha256='f'.repeat(64);if(kind==='asset-count')receipt.assetFiles++;if(kind==='asset-bytes')receipt.assetBytes++;if(kind==='bundle')receipt.bundleSha256='f'.repeat(64);
 expect(await readVerifiedNativePage(receipt,()=>true)).toBeUndefined();expect(await fs.readFile(dest)).toEqual(html);
}));
it.each(['document','missing-document','resource','added-resource','missing-resource','removed-directory'])('does not replay the original receipt after %s changes',kind=>fixture(async(root,dest)=>{
 const receipt=await capturedPage(dest);const folder=(await fs.readdir(root)).find(name=>name.startsWith('oyvyo-page-'))!,asset=path.join(root,folder,'style.css');
 if(kind==='document'){const body=Buffer.from(html);body[20]^=1;await fs.writeFile(dest,body);}
 if(kind==='missing-document')await fs.unlink(dest);if(kind==='resource')await fs.writeFile(asset,'DIFFERENT!');
 if(kind==='added-resource')await fs.writeFile(path.join(root,folder,'new.txt'),'NEW');if(kind==='missing-resource')await fs.unlink(asset);if(kind==='removed-directory')await fs.rm(path.join(root,folder),{recursive:true});
 const before=(await fs.readdir(root)).sort();expect(await readVerifiedNativePage(receipt,()=>true)).toBeUndefined();expect((await fs.readdir(root)).sort()).toEqual(before);
}));
it.skipIf(process.platform==='win32')('rejects a replaced resource directory symlink without reading or deleting the linked bundle',()=>fixture(async(root,dest)=>{
 const receipt=await capturedPage(dest);const folder=(await fs.readdir(root)).find(name=>name.startsWith('oyvyo-page-'))!,other=path.join(root,'other');
 await fs.rename(path.join(root,folder),other);await fs.symlink(other,path.join(root,folder));
 expect(await readVerifiedNativePage(receipt,()=>true)).toBeUndefined();expect(await fs.readFile(path.join(other,'style.css'),'utf8')).toBe('PUBLIC CSS');expect((await fs.lstat(path.join(root,folder))).isSymbolicLink()).toBe(true);
}));
it('drops a readback if receipt metadata changes during an awaited source check',()=>fixture(async(_root,dest)=>{
 const receipt:any=await capturedPage(dest);let changed=false;
 expect(await readVerifiedNativePage(receipt,()=>{if(!changed){changed=true;receipt.assetFiles++;}return true;})).toBeUndefined();expect(await fs.readFile(dest)).toEqual(html);
}));
it('withholds reader output on source retirement or error without deleting the export',()=>fixture(async(_root,dest)=>{
 const receipt=await capturedPage(dest);expect(await readVerifiedNativePage(receipt,()=>false)).toBeUndefined();expect(await readVerifiedNativePage(receipt,()=>{throw new Error('Private source');})).toBeUndefined();expect(await fs.readFile(dest)).toEqual(html);
}));

// Chromium HTMLOnly preserves the response instead of serializing a document.
it.each(['<title>Fragment</title><p>Public receipt</p>','Public plain HTML response','<!-- public comment -->\n<p>Public receipt</p>'])('preserves valid original HTMLOnly response without requiring document wrapper: %s',body=>fixture(async(_root,dest)=>{
 const bytes=Buffer.from(body);const receipt=await saveVerifiedNativePage(dest,'HTMLOnly',file=>fs.writeFile(file,bytes),()=>true);
 expect(receipt).toMatchObject({status:'delivered',bytes:bytes.length,sha256:hash(bytes)});
 expect(await fs.readFile(dest)).toEqual(bytes);
 expect(await readVerifiedNativePage(receipt,()=>true)).toMatchObject({kind:'page_file',format:'html_only',document_bytes:bytes.length,document_sha256:hash(bytes)});
}));

it('does not begin native page capture after scope retires in the final preparation microtask',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let live=true,captured=false;
 const current=async()=>{const snapshot=live;if((await fs.readdir(root)).some(n=>n.startsWith('.oyvyo-page-')))queueMicrotask(()=>{live=false;});return snapshot;};
 const result=await saveVerifiedNativePage(dest,'HTMLOnly',async(file:string)=>{captured=true;await fs.writeFile(file,html);},current,()=>{if(!live)throw Error('PRIVATE RETIRED SOURCE');});
 expect(result).toEqual({status:'context_changed',committed:false,assetsPublished:false});expect(captured).toBe(false);expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.html']);
}));
it('does not publish captured resources after retirement in the final chmod/check microtask',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let ready=false,live=true;const chmod=fs.chmod.bind(fs);const spy=vi.spyOn(fs,'chmod').mockImplementation((async(...args:any[])=>{await(chmod as any)(...args);ready=true;})as any);
 try{
  const current=async()=>{const snapshot=live;if(ready)queueMicrotask(()=>{live=false;});return snapshot;};
  const result=await saveVerifiedNativePage(dest,'HTMLComplete',async(file:string)=>{await fs.mkdir(assetsFor(file));await fs.writeFile(path.join(assetsFor(file),'public.txt'),'PUBLIC');await fs.writeFile(file,html);},current,()=>{if(!live)throw Error('PRIVATE RETIRED SOURCE');});
  expect(result).toEqual({status:'context_changed',committed:false,assetsPublished:false});expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readdir(root)).toEqual(['selected.html']);
 }finally{spy.mockRestore();}
}));
it('keeps published resources but refuses the document commit when its final guard retires',()=>fixture(async(root,dest)=>{
 await fs.writeFile(dest,'ORIGINAL');let folder='';
 const result=await saveVerifiedNativePage(dest,'HTMLComplete',async(file:string)=>{folder=path.basename(assetsFor(file));await fs.mkdir(assetsFor(file));await fs.writeFile(path.join(assetsFor(file),'public.txt'),'PUBLIC');await fs.writeFile(file,html);},()=>true,()=>{if(folder&&fsSync.existsSync(path.join(root,folder)))throw Error('PRIVATE RETIRED SOURCE');});
 expect(result).toEqual({status:'context_changed',committed:false,assetsPublished:true});expect(await fs.readFile(dest,'utf8')).toBe('ORIGINAL');expect(await fs.readFile(path.join(root,folder,'public.txt'),'utf8')).toBe('PUBLIC');expect((await fs.readdir(root)).sort()).toEqual([folder,'selected.html'].sort());
}));
