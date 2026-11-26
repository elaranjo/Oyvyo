"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NativeFileDeliveryError = void 0;
exports.writeVerifiedNativeFile = writeVerifiedNativeFile;
exports.readVerifiedNativeFile = readVerifiedNativeFile;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const node_crypto_1 = require("node:crypto");
class NativeFileDeliveryError extends Error {
    committed;
    constructor(committed) {
        super('Native export could not be verified');
        this.committed = committed;
        this.name = 'NativeFileDeliveryError';
    }
}
exports.NativeFileDeliveryError = NativeFileDeliveryError;
/** The native picker owns destination authorization. Only the selected path is
 * replaced; staging is private/exclusive and receipts contain no path or bytes.
 * A post-commit failure never deletes or pretends to roll back the destination. */
async function writeVerifiedNativeFile(destination, data, isCurrent) {
    if (typeof destination !== 'string' || !node_path_1.default.isAbsolute(destination) || !Buffer.isBuffer(data) || !data.length)
        throw new NativeFileDeliveryError(false);
    const expected = (0, node_crypto_1.createHash)('sha256').update(data).digest('hex'), bytes = data.length;
    const current = async () => { try {
        return await isCurrent() === true;
    }
    catch {
        return false;
    } };
    let staging, handle, committed = false;
    let result, failed = false;
    const retired = Symbol('export-context-retired');
    const requireCurrent = async () => { if (!await current())
        throw retired; };
    const verify = async (file) => {
        await requireCurrent();
        const before = await file.stat({ bigint: true });
        if (!before.isFile() || before.size !== BigInt(bytes))
            throw new Error('Export size changed');
        const hash = (0, node_crypto_1.createHash)('sha256'), chunk = Buffer.alloc(64 * 1024);
        let position = 0;
        while (position < bytes) {
            await requireCurrent();
            const read = await file.read(chunk, 0, Math.min(chunk.length, bytes - position), position);
            if (!read.bytesRead)
                throw new Error('Export read incomplete');
            hash.update(chunk.subarray(0, read.bytesRead));
            position += read.bytesRead;
        }
        const after = await file.stat({ bigint: true });
        if (after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs || hash.digest('hex') !== expected)
            throw new Error('Export bytes changed');
        return after;
    };
    try {
        await requireCurrent();
        staging = await promises_1.default.mkdtemp(node_path_1.default.join(node_path_1.default.dirname(destination), '.oyvyo-export-'));
        await requireCurrent();
        const temporary = node_path_1.default.join(staging, 'payload');
        handle = await promises_1.default.open(temporary, 'wx+', 0o600);
        await requireCurrent();
        await handle.writeFile(data);
        await handle.sync();
        const staged = await verify(handle);
        await handle.close();
        handle = undefined;
        await requireCurrent();
        await promises_1.default.rename(temporary, destination);
        committed = true;
        await requireCurrent();
        handle = await promises_1.default.open(destination, node_fs_1.constants.O_RDONLY | (node_fs_1.constants.O_NOFOLLOW ?? 0));
        const observed = await verify(handle), named = await promises_1.default.lstat(destination, { bigint: true });
        if (!named.isFile() || named.isSymbolicLink() || named.dev !== observed.dev || named.ino !== observed.ino ||
            observed.dev !== staged.dev || observed.ino !== staged.ino || named.size !== observed.size || named.mtimeNs !== observed.mtimeNs || named.ctimeNs !== observed.ctimeNs)
            throw new Error('Export destination changed');
        result = { status: 'delivered', schemaVersion: 1, bytes, sha256: expected };
    }
    catch (error) {
        if (error === retired)
            result = { status: 'context_changed', committed };
        else
            failed = true;
    }
    finally {
        if (handle)
            await handle.close().catch(() => { failed = true; });
        if (staging)
            await promises_1.default.rm(staging, { recursive: true, force: true }).catch(() => { failed = true; });
    }
    if (failed || !result)
        throw new NativeFileDeliveryError(committed);
    if (!await current())
        return { status: 'context_changed', committed };
    return result;
}
/** Fresh readback of the selected file. The private path stays in the host;
 * receipt bytes/hash never substitute for reading the current destination. */
async function readVerifiedNativeFile(destination, receipt, isCurrent) {
    if (typeof destination !== 'string' || !node_path_1.default.isAbsolute(destination) || !receipt ||
        Object.keys(receipt).length !== 4 || receipt.status !== 'delivered' || receipt.schemaVersion !== 1 ||
        !Number.isSafeInteger(receipt.bytes) || receipt.bytes < 8 || !/^[a-f0-9]{64}$/.test(receipt.sha256))
        return undefined;
    const bytes = receipt.bytes, expected = receipt.sha256;
    let handle, result;
    const current = async () => { try {
        return await isCurrent() === true;
    }
    catch {
        return false;
    } };
    try {
        if (!await current())
            return undefined;
        handle = await promises_1.default.open(destination, node_fs_1.constants.O_RDONLY | (node_fs_1.constants.O_NOFOLLOW ?? 0) | (node_fs_1.constants.O_NONBLOCK ?? 0));
        const before = await handle.stat({ bigint: true });
        if (!before.isFile() || before.size !== BigInt(bytes))
            return undefined;
        const hash = (0, node_crypto_1.createHash)('sha256'), chunk = Buffer.alloc(64 * 1024), header = Buffer.alloc(5);
        let position = 0;
        while (position < bytes) {
            if (!await current())
                return undefined;
            const read = await handle.read(chunk, 0, Math.min(chunk.length, bytes - position), position);
            if (!read.bytesRead)
                return undefined;
            if (position < 5)
                chunk.copy(header, position, 0, Math.min(5 - position, read.bytesRead));
            hash.update(chunk.subarray(0, read.bytesRead));
            position += read.bytesRead;
        }
        const after = await handle.stat({ bigint: true }), named = await promises_1.default.lstat(destination, { bigint: true });
        if (after.size !== before.size || after.mtimeNs !== before.mtimeNs || after.ctimeNs !== before.ctimeNs ||
            header.toString('ascii') !== '%PDF-' || !named.isFile() || named.isSymbolicLink() || named.dev !== after.dev || named.ino !== after.ino ||
            named.size !== after.size || named.mtimeNs !== after.mtimeNs || named.ctimeNs !== after.ctimeNs || hash.digest('hex') !== expected)
            return undefined;
        result = { kind: 'pdf_file', bytes, sha256: expected };
    }
    catch {
        return undefined;
    }
    finally {
        if (handle)
            await handle.close().catch(() => { result = undefined; });
    }
    return await current() ? result : undefined;
}
//# sourceMappingURL=native_file_delivery.js.map