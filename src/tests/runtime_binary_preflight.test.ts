import {afterEach,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const {inspectRuntimeBinary,assertRuntimeArchitecture,assertMicrosoftRuntimeClosure}=createRequire(path.resolve('package.json'))('./src/scripts/runtime_binary_preflight.cjs');
const roots:string[]=[];
function root(){const p=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-abi-test-'));roots.push(p);return p;}
function file(bytes:Buffer,name='runtime.bin',dir=root()){const p=path.join(dir,name);fs.writeFileSync(p,bytes);return p;}
afterEach(()=>{for(const p of roots.splice(0))fs.rmSync(p,{recursive:true,force:true});});
function pe(imports:string[]=[],machine=0x8664){
 const b=Buffer.alloc(4096);b.write('MZ');b.writeUInt32LE(128,60);b.write('PE\0\0',128,'ascii');b.writeUInt16LE(machine,132);b.writeUInt16LE(1,134);b.writeUInt16LE(240,148);const opt=152;b.writeUInt16LE(0x20b,opt);b.writeUInt32LE(512,opt+60);b.writeUInt32LE(16,opt+108);const section=opt+240;b.write('.rdata',section);b.writeUInt32LE(3584,section+8);b.writeUInt32LE(0x1000,section+12);b.writeUInt32LE(3584,section+16);b.writeUInt32LE(512,section+20);
 if(imports.length){b.writeUInt32LE(0x1000,opt+120);b.writeUInt32LE((imports.length+1)*20,opt+124);let offset=1024;imports.forEach((name,i)=>{b.writeUInt32LE(offset-512+0x1000,512+i*20+12);b.writeUInt32LE(0x1100,512+i*20+16);b.write(name+'\0',offset,'ascii');offset+=name.length+1;});}return b;
}
it.each(['darwin','linux','win32'])('recognizes a matching 64-bit target without executing it: %s',platform=>{
 const bytes=platform==='win32'?pe():Buffer.alloc(64);
 if(platform==='darwin'){bytes.writeUInt32LE(0xfeedfacf,0);bytes.writeUInt32LE(0x0100000c,4);}else if(platform==='linux'){bytes.set([0x7f,0x45,0x4c,0x46,2,1,1]);bytes.writeUInt16LE(62,18);}
 expect(assertRuntimeArchitecture(file(bytes),platform,platform==='darwin'?'arm64':'x64')).toMatchObject({bits:64});
});
it.each(['unknown','truncated','wrong-machine','wrong-format','pe32','invalid-offset','invalid-section','unmapped-import','unterminated-name','traversal-name'])('refuses malformed or wrong-target data: %s',kind=>{
 const b=pe(['MSVCP140.dll']);let p:string;
 if(kind==='unknown')b.fill(0);if(kind==='wrong-machine')b.writeUInt16LE(0xaa64,132);if(kind==='pe32')b.writeUInt16LE(0x10b,152);if(kind==='invalid-offset')b.writeUInt32LE(0xffffffff,60);if(kind==='invalid-section')b.writeUInt32LE(0xffffffff,392+20);if(kind==='unmapped-import')b.writeUInt32LE(0xffffff00,152+120);if(kind==='unterminated-name')b.fill(65,1024,1024+260);if(kind==='traversal-name')b.write('../stolen.dll\0',1024);
 p=file(kind==='truncated'?b.subarray(0,32):b);
 expect(()=>assertRuntimeArchitecture(p,kind==='wrong-format'?'linux':'win32','x64')).toThrow();
});
it('refuses symlinks rather than following a runtime outside its inventory',()=>{const dir=root(),actual=file(pe(),'actual.dll',dir),link=path.join(dir,'link.dll');fs.symlinkSync(actual,link);expect(()=>inspectRuntimeBinary(link)).toThrow('regular file');});
it('fails a Windows candidate when direct Microsoft C++ dependencies are absent',()=>{
 const dir=root(),p=file(pe(['KERNEL32.dll','MSVCP140.dll','VCRUNTIME140.dll']),'onnxruntime.dll',dir);
 expect(()=>assertMicrosoftRuntimeClosure(p,[dir])).toThrow('MSVCP140.dll, VCRUNTIME140.dll');
});
it('checks architecture and case-insensitive identity of present C++ dependencies without claiming loadability',()=>{
 const dir=root(),p=file(pe(['MSVCP140.dll']),'onnxruntime.dll',dir),dll=file(pe([] ,0xaa64),'msvcp140.DLL',dir);
 expect(()=>assertMicrosoftRuntimeClosure(p,[dir])).toThrow('architecture mismatch');fs.writeFileSync(dll,pe());expect(assertMicrosoftRuntimeClosure(p,[dir]).required).toEqual(['MSVCP140.dll']);
});
it('rejects ambiguous duplicated dependency candidates',()=>{const a=root(),b=root(),p=file(pe(['MSVCP140.dll']),'onnxruntime.dll',a);file(pe(),'MSVCP140.dll',a);file(pe(),'MSVCP140.dll',b);expect(()=>assertMicrosoftRuntimeClosure(p,[a,b])).toThrow('Ambiguous');});
it('inspects the actual pinned Windows ONNX asset on this host without treating it as native execution',()=>{
 const p=path.resolve('node_modules/onnxruntime-node/bin/napi-v6/win32/x64/onnxruntime.dll');const d=assertRuntimeArchitecture(p,'win32','x64');
 expect(d.imports).toEqual(expect.arrayContaining(['MSVCP140.dll','MSVCP140_1.dll','MSVCP140_ATOMIC_WAIT.dll','VCRUNTIME140_1.dll','VCRUNTIME140.dll']));
 expect(()=>assertMicrosoftRuntimeClosure(p,[path.dirname(p)])).toThrow('external Microsoft C++ runtime');
});
