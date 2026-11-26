"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BoundedCapture = void 0;
/** A timed-out read may still own native resources. Admit no replacement until
 * the native operation and presentation cleanup actually settle. */
class BoundedCapture {
    pending = false;
    settlement = Promise.resolve();
    get isPending() { return this.pending; }
    whenIdle() { return this.settlement; }
    async run(operation, signal, timeoutMs = 5000, deferDeadlineUntil) {
        if (this.pending || signal?.aborted || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
            return undefined;
        this.pending = true;
        const controller = new AbortController();
        const cleanups = [];
        const receipts = [];
        let retired = false;
        let cleanupStarted = false;
        let resolveRetired;
        const retirement = new Promise(resolve => { resolveRetired = () => resolve(undefined); });
        const cleanup = (callback) => { receipts.push(Promise.resolve().then(callback).catch(() => undefined)); };
        const startCleanup = () => {
            if (cleanupStarted)
                return;
            cleanupStarted = true;
            controller.abort();
            for (const callback of cleanups)
                cleanup(callback);
        };
        const retire = () => {
            if (retired)
                return;
            retired = true;
            startCleanup();
            resolveRetired();
        };
        signal?.addEventListener('abort', retire, { once: true });
        let timer;
        const startDeadline = () => { if (!retired && !cleanupStarted && !timer)
            timer = setTimeout(retire, timeoutMs); };
        if (deferDeadlineUntil)
            void deferDeadlineUntil.then(startDeadline, retire);
        else
            startDeadline();
        const lease = {
            signal: controller.signal,
            assertCurrent: () => { if (retired || cleanupStarted || signal?.aborted)
                throw new Error('Capture retired'); },
            onRetire: callback => { if (cleanupStarted)
                cleanup(callback);
            else
                cleanups.push(callback); },
        };
        const work = Promise.resolve().then(() => { lease.assertCurrent(); return operation(lease); }).catch(() => undefined);
        // Observe both late values and errors; neither can escape the public race.
        const settled = work.then(async (value) => {
            startCleanup();
            await Promise.allSettled(receipts);
            this.pending = false;
            return !retired && !signal?.aborted ? value : undefined;
        });
        this.settlement = settled.then(() => undefined);
        try {
            return await Promise.race([settled, retirement]);
        }
        finally {
            if (timer)
                clearTimeout(timer);
            signal?.removeEventListener('abort', retire);
        }
    }
}
exports.BoundedCapture = BoundedCapture;
//# sourceMappingURL=bounded_capture.js.map