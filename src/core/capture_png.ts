import {crc32} from 'node:zlib';
import {createHash} from 'node:crypto';
export interface CapturePngLimits {maxBytes?:number;maxWidth?:number;maxHeight?:number}
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
/** Inspect the canonical PNG IHDR, not decoded pixels. Bounds must describe the
 * delivered frame, which can be smaller than the original page viewport. No
 * inflation is needed here; native capture/decoder tests establish pixel output. */
export function inspectCapturePng(data:unknown,maxBytes?:number):{bytes:number;width:number;height:number}|undefined{
 if(typeof data!=='string'||!data||maxBytes!==undefined&&(!Number.isSafeInteger(maxBytes)||maxBytes<1||data.length>Math.ceil(maxBytes/3)*4)||data.length%4!==0)return undefined;
 // Avoid regex captures and full-frame decode/re-encode: both may retain or
 // duplicate sensitive pixels. Validate canonical padding and pad bits here.
 let padding=0,lastValue=0;
 for(let i=0;i<data.length;i++){
  const c=data.charCodeAt(i);
  if(c===61){if(i<data.length-2||++padding>2)return undefined;continue;}
  if(padding)return undefined;
  const value=c>=65&&c<=90?c-65:c>=97&&c<=122?c-71:c>=48&&c<=57?c+4:c===43?62:c===47?63:-1;
  if(value<0)return undefined;
  lastValue=value;
 }
 if(padding===2&&(lastValue&15)!==0||padding===1&&(lastValue&3)!==0)return undefined;
 const bytes=data.length/4*3-padding;
 if(bytes<33||maxBytes!==undefined&&bytes>maxBytes)return undefined;
 const png=Buffer.from(data.slice(0,44),'base64');
 try{
  if(png.length<33||!png.subarray(0,8).equals(signature)||png.readUInt32BE(8)!==13||png.subarray(12,16).toString('ascii')!=='IHDR'||crc32(png.subarray(12,29))!==png.readUInt32BE(29))return undefined;
  const width=png.readUInt32BE(16),height=png.readUInt32BE(20),depth=png[24],color=png[25];
  const depths:Record<number,readonly number[]>={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
  if(width<1||height<1||width>0x7fffffff||height>0x7fffffff||!depths[color]?.includes(depth)||png[26]!==0||png[27]!==0||png[28]>1)return undefined;
  return {bytes,width,height};
 }finally{png.fill(0);}
}
/** Validate and fingerprint a transient frame while ensuring the decoded pixel
 * copy is overwritten immediately after hashing. The Base64 source remains
 * owned by the caller only for the duration required by the request lifecycle. */
export function inspectAndFingerprintCapturePng(data:unknown,limits?:CapturePngLimits):{bytes:number;width:number;height:number;fingerprint:string}|undefined{
 if([limits?.maxWidth,limits?.maxHeight].some(value=>value!==undefined&&(!Number.isSafeInteger(value)||value<1)))return undefined;
 const frame=inspectCapturePng(data,limits?.maxBytes);
 if(!frame||limits?.maxWidth!==undefined&&frame.width>limits.maxWidth||limits?.maxHeight!==undefined&&frame.height>limits.maxHeight)return undefined;
 const pixels=Buffer.from(data as string,'base64');
 try{
  return {...frame,fingerprint:createHash('sha256').update(pixels).digest('hex')};
 }finally{pixels.fill(0);}
}
export function capturePngFitsLimits(data:unknown,limits?:CapturePngLimits):data is string{
 if([limits?.maxWidth,limits?.maxHeight].some(n=>n!==undefined&&(!Number.isSafeInteger(n)||n<1)))return false;
 const frame=inspectCapturePng(data,limits?.maxBytes);
 return Boolean(frame&&(!limits?.maxWidth||frame.width<=limits.maxWidth)&&(!limits?.maxHeight||frame.height<=limits.maxHeight));
}
