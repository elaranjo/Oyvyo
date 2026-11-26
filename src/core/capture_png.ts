import {crc32} from 'node:zlib';
export interface CapturePngLimits {maxBytes?:number;maxWidth?:number;maxHeight?:number}
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
/** Inspect the canonical PNG IHDR, not decoded pixels. Bounds must describe the
 * delivered frame, which can be smaller than the original page viewport. No
 * inflation is needed here; native capture/decoder tests establish pixel output. */
export function inspectCapturePng(data:unknown,maxBytes?:number):{bytes:number;width:number;height:number}|undefined{
 if(typeof data!=='string'||!data||maxBytes!==undefined&&(!Number.isSafeInteger(maxBytes)||maxBytes<1||data.length>Math.ceil(maxBytes/3)*4)||data.length%4!==0||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data))return undefined;
 const png=Buffer.from(data,'base64');
 if(png.length<33||maxBytes!==undefined&&png.length>maxBytes||png.toString('base64')!==data||!png.subarray(0,8).equals(signature)||png.readUInt32BE(8)!==13||png.subarray(12,16).toString('ascii')!=='IHDR'||crc32(png.subarray(12,29))!==png.readUInt32BE(29))return undefined;
 const width=png.readUInt32BE(16),height=png.readUInt32BE(20),depth=png[24],color=png[25];
 const depths:Record<number,readonly number[]>={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
 if(width<1||height<1||width>0x7fffffff||height>0x7fffffff||!depths[color]?.includes(depth)||png[26]!==0||png[27]!==0||png[28]>1)return undefined;
 return {bytes:png.length,width,height};
}
export function capturePngFitsLimits(data:unknown,limits?:CapturePngLimits):data is string{
 if([limits?.maxWidth,limits?.maxHeight].some(n=>n!==undefined&&(!Number.isSafeInteger(n)||n<1)))return false;
 const frame=inspectCapturePng(data,limits?.maxBytes);
 return Boolean(frame&&(!limits?.maxWidth||frame.width<=limits.maxWidth)&&(!limits?.maxHeight||frame.height<=limits.maxHeight));
}
