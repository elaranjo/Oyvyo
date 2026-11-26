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
export async function writeVerifiedNativeFile(destination: string, data: Buffer, isCurrent: () => boolean | Promise<boolean>): Promise<NativeFileDelivery> {
  if (typeof destination !== 'string' || !path.isAbsolute(destination) || !Buffer.isBuffer(data) || !data.length) throw new NativeFileDeliveryError(false);
  const expected = createHash('sha256').update(data).digest('hex'), bytes = data.length;
  const current = async () => { try { return await isCurrent() === true; } catch { return false; } };
  let staging: string | undefined, handle: Awaited<ReturnType<typeof fs.open>> | undefined, committed = false;
  let result: NativeFileDelivery | undefined, failed = false;
  const verify = async (file: Awaited<ReturnType<typeof fs.open>>) => {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || before.size !== BigInt(bytes)) throw new Error('Export size changed');
    const hash = createHash('sha256'), chunk = Buffer.alloc(64 * 1024); let position = 0;
    while (position < bytes) {
      const read = await file.read(chunk, 0, Math.min(chunk.length, bytes - position), position);
      if (!read.bytesRead) throw new Error('Export read incomplete');
      hash.update(chunk.subarray(0, read.bytesRead)); position += read.bytesRead;
    }
    const after = await file.stat({ bigint: true });
    if (after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs || hash.digest('hex') !== expected) throw new Error('Export bytes changed');
    return after;
  };
  try {
    if (!await current()) result = { status: 'context_changed', committed: false };
    else {
      staging = await fs.mkdtemp(path.join(path.dirname(destination), '.oyvyo-export-'));
      const temporary = path.join(staging, 'payload');
      handle = await fs.open(temporary, 'wx+', 0o600);
      await handle.writeFile(data); await handle.sync(); const staged = await verify(handle);
      await handle.close(); handle = undefined;
      if (!await current()) result = { status: 'context_changed', committed: false };
      else {
        await fs.rename(temporary, destination); committed = true;
        if (!await current()) result = { status: 'context_changed', committed: true };
        else {
          handle = await fs.open(destination, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
          const observed = await verify(handle), named = await fs.lstat(destination, { bigint: true });
          if (!named.isFile() || named.isSymbolicLink() || named.dev !== observed.dev || named.ino !== observed.ino ||
              observed.dev !== staged.dev || observed.ino !== staged.ino || named.size !== observed.size || named.mtimeNs !== observed.mtimeNs || named.ctimeNs !== observed.ctimeNs) throw new Error('Export destination changed');
          result = { status: 'delivered', schemaVersion: 1, bytes, sha256: expected };
        }
      }
    }
  } catch { failed = true; }
  finally {
    if (handle) await handle.close().catch(() => { failed = true; });
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => { failed = true; });
  }
  if (failed || !result) throw new NativeFileDeliveryError(committed);
  if (!await current()) return { status: 'context_changed', committed };
  return result;
}
