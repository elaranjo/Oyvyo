import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export type NativeFileDelivery =
  | { status: 'delivered'; schemaVersion: 1; bytes: number; sha256: string }
  | { status: 'context_changed'; committed: boolean };
export class NativeFileDeliveryError extends Error {
  constructor(public readonly committed: boolean) { super('Native export could not be verified'); this.name = 'NativeFileDeliveryError'; }
}

/** The native picker owns destination authorization. Only the selected path is
 * replaced; staging is private/exclusive and receipts contain no path or bytes.
 * A post-commit failure never deletes or pretends to roll back the destination. */
export async function writeVerifiedNativeFile(destination: string, data: Buffer, isCurrent: () => boolean | Promise<boolean>, assertBeforeCommit?: () => void): Promise<NativeFileDelivery> {
  if (typeof destination !== 'string' || !path.isAbsolute(destination) || !Buffer.isBuffer(data) || !data.length) throw new NativeFileDeliveryError(false);
  const expected = createHash('sha256').update(data).digest('hex'), bytes = data.length;
  const current = async () => { try { return await isCurrent() === true; } catch { return false; } };
  let staging: string | undefined, handle: Awaited<ReturnType<typeof fs.open>> | undefined, committed = false;
  let result: NativeFileDelivery | undefined, failed = false;
  const retired = Symbol('export-context-retired');
  const requireCurrent = async () => { if (!await current()) throw retired; };
  const verify = async (file: Awaited<ReturnType<typeof fs.open>>) => {
    await requireCurrent();
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || before.size !== BigInt(bytes)) throw new Error('Export size changed');
    const hash = createHash('sha256'), chunk = Buffer.alloc(64 * 1024); let position = 0;
    while (position < bytes) {
      await requireCurrent();
      const read = await file.read(chunk, 0, Math.min(chunk.length, bytes - position), position);
      if (!read.bytesRead) throw new Error('Export read incomplete');
      hash.update(chunk.subarray(0, read.bytesRead)); position += read.bytesRead;
    }
    const after = await file.stat({ bigint: true });
    if (after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs || hash.digest('hex') !== expected) throw new Error('Export bytes changed');
    return after;
  };
  try {
    await requireCurrent();
    staging = await fs.mkdtemp(path.join(path.dirname(destination), '.oyvyo-export-'));
    await requireCurrent();
    const temporary = path.join(staging, 'payload');
    handle = await fs.open(temporary, 'wx+', 0o600);
    await requireCurrent();
    await handle.writeFile(data); await handle.sync(); const staged = await verify(handle);
    await handle.close(); handle = undefined;
    await requireCurrent();
    // Dispatch is synchronous in JS; retire the owning lease/source after
    // the final awaited check and before submitting the filesystem request.
    try { assertBeforeCommit?.(); } catch { throw retired; }
    await fs.rename(temporary, destination); committed = true;
    await requireCurrent();
    handle = await fs.open(destination, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const observed = await verify(handle), named = await fs.lstat(destination, { bigint: true });
    if (!named.isFile() || named.isSymbolicLink() || named.dev !== observed.dev || named.ino !== observed.ino ||
        observed.dev !== staged.dev || observed.ino !== staged.ino || named.size !== observed.size || named.mtimeNs !== observed.mtimeNs || named.ctimeNs !== observed.ctimeNs) throw new Error('Export destination changed');
    result = { status: 'delivered', schemaVersion: 1, bytes, sha256: expected };
  } catch (error) {
    if (error === retired) result = { status: 'context_changed', committed };
    else failed = true;
  }
  finally {
    if (handle) await handle.close().catch(() => { failed = true; });
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => { failed = true; });
  }
  if (failed || !result) throw new NativeFileDeliveryError(committed);
  if (!await current()) return { status: 'context_changed', committed };
  return result;
}


/** Fresh readback of the selected file. The private path stays in the host;
 * receipt bytes/hash never substitute for reading the current destination. */
export async function readVerifiedNativeFile(destination: string,
  receipt: Extract<NativeFileDelivery, {status:'delivered'}>,
  isCurrent: () => boolean | Promise<boolean>): Promise<{kind:'pdf_file';bytes:number;sha256:string} | undefined> {
  if (typeof destination !== 'string' || !path.isAbsolute(destination) || !receipt ||
      Object.keys(receipt).length !== 4 || receipt.status !== 'delivered' || receipt.schemaVersion !== 1 ||
      !Number.isSafeInteger(receipt.bytes) || receipt.bytes < 8 || !/^[a-f0-9]{64}$/.test(receipt.sha256)) return undefined;
  const bytes=receipt.bytes, expected=receipt.sha256;
  let handle: Awaited<ReturnType<typeof fs.open>> | undefined, result: {kind:'pdf_file';bytes:number;sha256:string} | undefined;
  const current=async()=>{try{return await isCurrent()===true;}catch{return false;}};
  try {
    if (!await current()) return undefined;
    handle=await fs.open(destination, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const before=await handle.stat({bigint:true});
    if (!before.isFile() || before.size!==BigInt(bytes)) return undefined;
    const hash=createHash('sha256'),chunk=Buffer.alloc(64*1024),header=Buffer.alloc(5);let position=0;
    while(position<bytes){
      if(!await current())return undefined;
      const read=await handle.read(chunk,0,Math.min(chunk.length,bytes-position),position);
      if(!read.bytesRead)return undefined;
      if(position<5)chunk.copy(header,position,0,Math.min(5-position,read.bytesRead));
      hash.update(chunk.subarray(0,read.bytesRead));position+=read.bytesRead;
    }
    const after=await handle.stat({bigint:true}),named=await fs.lstat(destination,{bigint:true});
    if(after.size!==before.size || after.mtimeNs!==before.mtimeNs || after.ctimeNs!==before.ctimeNs ||
      header.toString('ascii')!=='%PDF-' || !named.isFile() || named.isSymbolicLink() || named.dev!==after.dev || named.ino!==after.ino ||
      named.size!==after.size || named.mtimeNs!==after.mtimeNs || named.ctimeNs!==after.ctimeNs || hash.digest('hex')!==expected)return undefined;
    result={kind:'pdf_file',bytes,sha256:expected};
  } catch { return undefined; }
  finally { if(handle)await handle.close().catch(()=>{result=undefined;}); }
  return await current()?result:undefined;
}
