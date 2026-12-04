import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import type { NativeToolState } from './native_tool_observation';
import { writeVerifiedNativeFile, NativeFileDeliveryError } from './native_file_delivery';
import type { NativePageArtifactResource } from './native_page_privacy';

export type NativePageFormat = 'HTMLOnly' | 'HTMLComplete' | 'MHTML';
export type NativePageDelivery =
  | {status:'delivered';schemaVersion:1;format:NativePageFormat;bytes:number;sha256:string;assetFiles:number;assetBytes:number;bundleSha256:string}
  | {status:'context_changed';committed:boolean;assetsPublished:boolean};
export class NativePageDeliveryError extends Error {
  constructor(public readonly committed:boolean,public readonly assetsPublished:boolean){super('Native page export could not be verified');this.name='NativePageDeliveryError';}
}
interface FileRecord {name:string;bytes:number;sha256:string;prefix:Buffer;content?:Buffer}
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

const pageWitnesses=new WeakMap<object,{destination:string;assets?:string;receipt:Extract<NativePageDelivery,{status:'delivered'}>}>();
const manifest=(records:FileRecord[])=>records.map(({name,bytes,sha256})=>({name,bytes,sha256}));
function pageReaders(requireCurrent:()=>Promise<void>){
  const readFile=async(file:string,name:string,contentLimit=0):Promise<FileRecord>=>{
    await requireCurrent();let handle:Awaited<ReturnType<typeof fs.open>>|undefined,record:FileRecord|undefined,closeFailed=false;
    try{
      handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
      const before=await handle.stat({bigint:true});
      if(!before.isFile()||before.size>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('Invalid exported file');
      const hash=createHash('sha256'),chunk=Buffer.alloc(64*1024),prefix=Buffer.alloc(Number(before.size<65536n?before.size:65536n));
      const content=contentLimit>0&&before.size<=BigInt(contentLimit)?Buffer.alloc(Number(before.size)):undefined;let position=0;
      while(position<Number(before.size)){
        await requireCurrent();const read=await handle.read(chunk,0,Math.min(chunk.length,Number(before.size)-position),position);
        if(!read.bytesRead)throw new Error('Incomplete exported file');
        if(position<prefix.length)chunk.copy(prefix,position,0,Math.min(read.bytesRead,prefix.length-position));
        if(content)chunk.copy(content,position,0,read.bytesRead);
        hash.update(chunk.subarray(0,read.bytesRead));position+=read.bytesRead;
      }
      const after=await handle.stat({bigint:true}),named=await fs.lstat(file,{bigint:true});
      if(!named.isFile()||named.isSymbolicLink()||named.dev!==after.dev||named.ino!==after.ino||named.size!==after.size||named.mtimeNs!==after.mtimeNs||named.ctimeNs!==after.ctimeNs||after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs)throw new Error('Exported file changed');
      record={name,bytes:position,sha256:hash.digest('hex'),prefix,...(content?{content}:{})};
    }finally{if(handle)await handle.close().catch(()=>{closeFailed=true;});}
    if(closeFailed||!record)throw new Error('Export readback unavailable');return record;
  };
  const readAssets=async(root:string,inspectContent=false):Promise<FileRecord[]>=>{
    const records:FileRecord[]=[];
    let remaining=8*1024*1024;
    const walk=async(folder:string)=>{
      await requireCurrent();const stat=await fs.lstat(folder);if(!stat.isDirectory()||stat.isSymbolicLink())throw new Error('Invalid export resources');
      const entries=await fs.readdir(folder,{withFileTypes:true});entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
      for(const entry of entries){
        if(!entry.name||entry.name==='.'||entry.name==='..'||/[\\/\p{Cc}]/u.test(entry.name))throw new Error('Invalid resource name');
        const file=path.join(folder,entry.name);
        if(entry.isDirectory())await walk(file);else if(entry.isFile()){
          const record=await readFile(file,path.relative(root,file).split(path.sep).join('/'),inspectContent?Math.min(2*1024*1024,remaining):0);
          if(record.content)remaining-=record.content.length;
          records.push(record);
        }else throw new Error('Unsupported exported resource');
      }
    };
    await walk(root);return records;
  };
  return {readFile,readAssets};
}

/** Capture privately, publish unique related assets, then replace only the
 * selected HTML/archive file. Published resources are never removed on error. */
export async function saveVerifiedNativePage(destination:string,format:NativePageFormat,
  capture:(file:string,format:NativePageFormat)=>Promise<void>,isCurrent:()=>boolean|Promise<boolean>,assertBeforeEffect?:()=>void,
  validateArtifact?:(format:NativePageFormat,document:Buffer,resources:readonly NativePageArtifactResource[])=>boolean):Promise<NativePageDelivery>{
  if(typeof destination!=='string'||!path.isAbsolute(destination)||!['HTMLOnly','HTMLComplete','MHTML'].includes(format)||typeof capture!=='function')throw new NativePageDeliveryError(false,false);
  let staging:string|undefined,publishedResources:string|undefined,committed=false,assetsPublished=false,failed=false,result:NativePageDelivery|undefined;
  const retired=Symbol('native-page-retired');
  const current=async()=>{try{return await isCurrent()===true;}catch{return false;}};
  const requireCurrent=async()=>{if(!await current())throw retired;};
  const assertCurrent=()=>{try{assertBeforeEffect?.();}catch{throw retired;}};
  const {readFile,readAssets}=pageReaders(requireCurrent);
  try{
    await requireCurrent();const parent=path.dirname(destination),stem=`oyvyo-page-${randomUUID()}`,fileName=`${stem}.${format==='MHTML'?'mhtml':'html'}`,assetsName=`${stem}_files`;
    staging=await fs.mkdtemp(path.join(parent,'.oyvyo-page-'));await requireCurrent();
    const source=path.join(staging,fileName),sourceAssets=path.join(staging,assetsName),publishedAssets=path.join(parent,assetsName);
    assertCurrent();await capture(source,format);await requireCurrent();
    const entries=await fs.readdir(staging);if(entries.some(name=>name!==fileName&&(format!=='HTMLComplete'||name!==assetsName)))throw new Error('Unexpected export output');
    const root=await readFile(source,'document'),header=root.prefix.toString('utf8');
    const archive=/^MIME-Version:\s*1\.0\s*$/im.test(header)&&/^Content-Type:\s*multipart\/related[;\s]/im.test(header);
    // HTMLOnly is Chromium's original response, including valid fragments and
    // plain text parsed as HTML. It need not contain an html tag or a doctype.
    // The native format argument establishes provenance; sniffing is only a
    // limited guard against an archive/serialized-document mismatch.
    if(!root.bytes||(format==='MHTML'?!archive:archive||(format==='HTMLComplete'&&(!header.trimStart().startsWith('<')||!/<(?:!doctype\s+html|html[\s>])/i.test(header)))))throw new Error('Invalid page format');
    const resources=entries.includes(assetsName)?await readAssets(sourceAssets,Boolean(validateArtifact)):[],expectedAssets=digest(manifest(resources)),assetBytes=resources.reduce((sum,file)=>sum+file.bytes,0);
    if(!Number.isSafeInteger(assetBytes)||resources.length>0xffff_ffff)throw new Error('Resource metadata unavailable');
    if(validateArtifact&&(root.bytes>32*1024*1024||resources.some(resource=>!resource.content)))throw new Error('Exported page exceeds inspection capacity');
    // Read the captured root again; the publishing writer also verifies bytes.
    let body:Buffer;const captured=await fs.open(source,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
    try{const stat=await captured.stat();if(!stat.isFile()||stat.size!==root.bytes)throw new Error('Captured document changed');body=await captured.readFile();}finally{await captured.close();}
    await requireCurrent();if(body.length!==root.bytes||createHash('sha256').update(body).digest('hex')!==root.sha256)throw new Error('Captured document changed');
    if(validateArtifact&&!validateArtifact(format,body,resources))throw new Error('Exported page content could not be verified');
    if(entries.includes(assetsName)&&resources.length>0){
      await requireCurrent();const exists=await fs.lstat(publishedAssets).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});if(exists)throw new Error('Resource destination occupied');
      await fs.chmod(sourceAssets,0o700);await requireCurrent();assertCurrent();await fs.rename(sourceAssets,publishedAssets);assetsPublished=true;publishedResources=publishedAssets;
      if(digest(manifest(await readAssets(publishedAssets)))!==expectedAssets)throw new Error('Published resources changed');
    }
    const delivered=await writeVerifiedNativeFile(destination,body,current,assertCurrent);
    if(delivered.status!=='delivered'){committed=delivered.committed;throw retired;}
    committed=true;
    if(assetsPublished&&digest(manifest(await readAssets(publishedAssets)))!==expectedAssets)throw new Error('Resources changed after delivery');
    const finalRoot=await readFile(destination,'document');if(finalRoot.sha256!==root.sha256||finalRoot.bytes!==root.bytes)throw new Error('Delivered document changed');
    result={status:'delivered',schemaVersion:1,format,bytes:root.bytes,sha256:root.sha256,assetFiles:resources.length,assetBytes,bundleSha256:digest({document:{bytes:root.bytes,sha256:root.sha256},resources:manifest(resources)})};
  }catch(error){
    if(error instanceof NativeFileDeliveryError)committed=error.committed;
    if(error===retired)result={status:'context_changed',committed,assetsPublished};else failed=true;
  }finally{if(staging)await fs.rm(staging,{recursive:true,force:true}).catch(()=>{failed=true;});}
  if(failed||!result)throw new NativePageDeliveryError(committed,assetsPublished);
  if(!await current())return {status:'context_changed',committed,assetsPublished};
  if(result.status==='delivered')pageWitnesses.set(result,{destination,...(publishedResources?{assets:publishedResources}:{}),receipt:{...result}});
  return result;
}


/** The receipt's original host identity retains the private selected path and
 * related-resource location. Serialized/cloned/model receipts cannot retarget reads. */
export async function readVerifiedNativePage(receipt:NativePageDelivery,isCurrent:()=>boolean|Promise<boolean>):Promise<Extract<NativeToolState,{kind:'page_file'}>|undefined>{
  if(!receipt||typeof receipt!=='object')return undefined;
  const witness=pageWitnesses.get(receipt);if(!witness)return undefined;
  const expected=witness.receipt;
  const matches=()=>Object.keys(receipt).length===Object.keys(expected).length&&Object.entries(expected).every(([k,v])=>(receipt as unknown as Record<string,unknown>)[k]===v);
  const current=async()=>{try{return await isCurrent()===true;}catch{return false;}};
  const requireCurrent=async()=>{if(!await current())throw new Error('Page readback context retired');};
  const {readFile,readAssets}=pageReaders(requireCurrent);
  try{
    if(!matches())return undefined;
    for(let pass=0;pass<2;pass++){
      const document=await readFile(witness.destination,'document'),assets=witness.assets?await readAssets(witness.assets):[];
      const assetBytes=assets.reduce((sum,file)=>sum+file.bytes,0);
      if(document.bytes!==expected.bytes||document.sha256!==expected.sha256||assets.length!==expected.assetFiles||assetBytes!==expected.assetBytes||!Number.isSafeInteger(assetBytes)||
        digest({document:{bytes:document.bytes,sha256:document.sha256},resources:manifest(assets)})!==expected.bundleSha256)return undefined;
    }
    if(!matches()||!await current())return undefined;
    const format=({HTMLOnly:'html_only',HTMLComplete:'html_complete',MHTML:'mhtml'}as const)[expected.format];
    return {kind:'page_file',format,document_bytes:expected.bytes,document_sha256:expected.sha256,asset_files:expected.assetFiles,asset_bytes:expected.assetBytes,bundle_sha256:expected.bundleSha256};
  }catch{return undefined;}
}
