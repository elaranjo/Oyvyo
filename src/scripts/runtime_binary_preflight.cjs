// Header/import inspection only. It never loads or executes a foreign binary.
const fs = require('node:fs');
const path = require('node:path');
function inspectRuntimeBinary(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Runtime binary must be a regular file');
  const fd = fs.openSync(file, 'r');
  const read = (offset, size) => {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(size) || offset < 0 || size < 0 || size > 65536 || offset + size > stat.size) throw new Error('Runtime binary header range is invalid');
    const b = Buffer.alloc(size);
    if (fs.readSync(fd, b, 0, size, offset) !== size) throw new Error('Runtime binary header is truncated');
    return b;
  };
  try {
    const head = read(0, 64);
    if (head.readUInt32LE(0) === 0xfeedfacf) return { format: 'macho', bits: 64, machine: head.readUInt32LE(4) === 0x0100000c ? 'arm64' : head.readUInt32LE(4) === 0x01000007 ? 'x64' : 'unknown', imports: [] };
    if (head.subarray(0,4).equals(Buffer.from([0x7f,0x45,0x4c,0x46]))) {
      if (head[4] !== 2 || head[5] !== 1 || head[6] !== 1) throw new Error('Unsupported ELF class, endian or version');
      return { format: 'elf', bits: 64, machine: head.readUInt16LE(18) === 62 ? 'x64' : head.readUInt16LE(18) === 183 ? 'arm64' : 'unknown', imports: [] };
    }
    if (head.toString('ascii',0,2) !== 'MZ') throw new Error('Unknown runtime binary format');
    const pe = head.readUInt32LE(60);
    if (pe < 64) throw new Error('Invalid PE header offset');
    const coff = read(pe,24);
    if (coff.readUInt32LE(0) !== 0x00004550) throw new Error('Invalid PE signature');
    const sections = coff.readUInt16LE(6), optionalSize = coff.readUInt16LE(20);
    if (sections < 1 || sections > 96 || optionalSize < 112 || optionalSize > 4096) throw new Error('Invalid PE section or optional header count');
    const optional = read(pe+24,optionalSize);
    if (optional.readUInt16LE(0) !== 0x20b) throw new Error('Unsupported PE32 runtime');
    const table = read(pe+24+optionalSize,sections*40), ranges=[];
    for (let i=0;i<sections;i++) {
      const o=i*40, virtual=table.readUInt32LE(o+12), size=table.readUInt32LE(o+16), offset=table.readUInt32LE(o+20);
      if (offset+size>stat.size || virtual+size>0x100000000) throw new Error('Invalid PE section range');
      if (size) ranges.push({virtual,size,offset});
    }
    const headers = optional.readUInt32LE(60);
    const atRva = (rva,size) => {
      if (rva+size<=headers) return read(rva,size);
      const mapped=ranges.filter(r=>rva>=r.virtual&&rva+size<=r.virtual+r.size);
      if (mapped.length!==1) throw new Error('Unmapped or ambiguous PE import RVA');
      return read(mapped[0].offset+rva-mapped[0].virtual,size);
    };
    const imports=[];
    if (optional.readUInt32LE(108)>1) {
      if (optionalSize<128) throw new Error('Truncated PE import directory');
      const rva=optional.readUInt32LE(120), bytes=optional.readUInt32LE(124);
      if (rva || bytes) {
        if (!rva || bytes<20 || bytes>65536) throw new Error('Invalid PE import directory range');
        let ended=false;
        for(let i=0;i<Math.min(512,Math.floor(bytes/20));i++) {
          const descriptor=atRva(rva+i*20,20);
          if(descriptor.every(x=>x===0)){ended=true;break;}
          const nameRva=descriptor.readUInt32LE(12);let name='',terminated=false;
          for(let j=0;j<260;j++){const c=atRva(nameRva+j,1)[0];if(c===0){terminated=true;break;}if(c<32||c>126)throw new Error('Invalid PE import name');name+=String.fromCharCode(c);}
          if(!terminated||!/^[a-z0-9_.-]+\.dll$/i.test(name))throw new Error('Invalid PE import library name');
          imports.push(name);
        }
        if(!ended)throw new Error('Unterminated PE import descriptors');
      }
    }
    return { format:'pe',bits:64,machine:coff.readUInt16LE(4)===0x8664?'x64':coff.readUInt16LE(4)===0xaa64?'arm64':'unknown',imports:[...new Set(imports)] };
  } finally { fs.closeSync(fd); }
}
function assertRuntimeArchitecture(file, platform, arch) {
  const expected={darwin:'macho',win32:'pe',linux:'elf'}[platform];
  if (!expected || !['x64','arm64'].includes(arch)) throw new Error('Unsupported runtime architecture target');
  const info=inspectRuntimeBinary(file);
  if(info.format!==expected||info.machine!==arch)throw new Error(`Runtime architecture mismatch: ${path.basename(file)} is ${info.format}/${info.machine}, expected ${expected}/${arch}`);
  return info;
}
function assertMicrosoftRuntimeClosure(file, directories) {
  const info=assertRuntimeArchitecture(file,'win32','x64');
  const required=info.imports.filter(n=>/^(?:msvcp|vcruntime|concrt)\d[^/\\]*\.dll$/i.test(n));
  const found=new Map();
  for(const dir of directories)for(const name of fs.readdirSync(dir)){
    const key=name.toLowerCase();if(!required.some(n=>n.toLowerCase()===key))continue;
    const candidate=path.join(dir,name);assertRuntimeArchitecture(candidate,'win32','x64');
    if(found.has(key))throw new Error('Ambiguous packaged Microsoft C++ runtime: '+name);
    found.set(key,candidate);
  }
  const missing=required.filter(n=>!found.has(n.toLowerCase()));
  if(missing.length)throw new Error('Packaged native binary '+path.basename(file)+' requires external Microsoft C++ runtime DLLs: '+missing.join(', ')+'. A reviewed bundled runtime and native clean-install proof are required.');
  return { required, found:[...found.values()] };
}
module.exports={inspectRuntimeBinary,assertRuntimeArchitecture,assertMicrosoftRuntimeClosure};
