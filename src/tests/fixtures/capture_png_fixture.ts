import {crc32,deflateSync} from 'node:zlib';
/** Synthetic pixels/metadata, not a native-capture or model-quality fixture. */
export function capturePngFixture(label='fixture',width=1,height=1,minBytes=0):string{
 const chunk=(kind:string,data:Buffer)=>{const type=Buffer.from(kind),body=Buffer.concat([type,data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length,0);body.copy(out,4);out.writeUInt32BE(crc32(body),out.length-4);return out;};
 const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc((width*4+1)*height);for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=y*(width*4+1)+1+x*4;pixels[at]=(label.charCodeAt(0)||0)%256;pixels[at+1]=(label.charCodeAt(label.length-1)||0)%256;pixels[at+3]=255;}
 const prefix=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels))]);
 const text=Buffer.from('Fixture\0'+label),pad=Buffer.alloc(Math.max(text.length,minBytes-prefix.length-24),65);text.copy(pad);
 return Buffer.concat([prefix,chunk('tEXt',pad),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
