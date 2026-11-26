import {expect,it} from 'vitest';
import {crc32} from 'node:zlib';
import {capturePngFitsLimits,inspectCapturePng} from '../core/capture_png';
import {capturePngFixture} from './fixtures/capture_png_fixture';
const frame=capturePngFixture('public',320,180),bytes=Buffer.from(frame,'base64').length;
function changed(mutate:(png:Buffer)=>void,crc=true){const png=Buffer.from(frame,'base64');mutate(png);if(crc)png.writeUInt32BE(crc32(png.subarray(12,29)),29);return png.toString('base64');}
it('inspects delivered PNG dimensions and exact bytes, independent of any viewport',()=>{
 expect(inspectCapturePng(frame)).toEqual({bytes,width:320,height:180});expect(capturePngFitsLimits(frame,{maxBytes:bytes,maxWidth:320,maxHeight:180})).toBe(true);
});
it.each(['bytes','width','height'])('rejects an encoded frame one unit above %s limit',kind=>{
 expect(capturePngFitsLimits(frame,{maxBytes:kind==='bytes'?bytes-1:bytes,maxWidth:kind==='width'?319:320,maxHeight:kind==='height'?179:180})).toBe(false);
});
it.each(['short','signature','length','chunk','crc','zero-width','zero-height','wide','tall','depth','color','compression','filter','interlace'])('does not admit malformed %s metadata as bounded screenshot evidence',kind=>{
 const data=changed(png=>{
  if(kind==='signature')png[0]=0;if(kind==='length')png.writeUInt32BE(12,8);if(kind==='chunk')png.write('IDAT',12);if(kind==='crc')png[29]^=1;
  if(kind==='zero-width')png.writeUInt32BE(0,16);if(kind==='zero-height')png.writeUInt32BE(0,20);if(kind==='wide')png.writeUInt32BE(0x80000000,16);if(kind==='tall')png.writeUInt32BE(0x80000000,20);
  if(kind==='depth')png[24]=3;if(kind==='color')png[25]=7;if(kind==='compression')png[26]=1;if(kind==='filter')png[27]=1;if(kind==='interlace')png[28]=2;
 },kind!=='crc');
 expect(inspectCapturePng(kind==='short'?Buffer.from(data,'base64').subarray(0,32).toString('base64'):data)).toBeUndefined();
});
it.each([undefined,null,{},42,'','arbitrary-caption',frame+'\n',frame.slice(0,-1)])('rejects noncanonical or missing capture %s',value=>{expect(inspectCapturePng(value)).toBeUndefined();});
it.each([0,-1,NaN,Infinity,1.5])('rejects invalid capture bounds %s before accepting a frame',value=>{
 expect(inspectCapturePng(frame,value)).toBeUndefined();expect(capturePngFitsLimits(frame,{maxWidth:value})).toBe(false);expect(capturePngFitsLimits(frame,{maxHeight:value})).toBe(false);
});
it('checks the base64 length budget before allocating the decoded frame',()=>{
 expect(inspectCapturePng('A'.repeat(4*1024*1024),64)).toBeUndefined();
});
