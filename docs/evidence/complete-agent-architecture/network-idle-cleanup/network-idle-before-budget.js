"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.observeNetworkIdle = observeNetworkIdle;
/** Only requests observed in this window contribute to this advisory signal.
 * No domain disable: Network may be shared with other browser consumers. */
async function observeNetworkIdle(client, idleTimeMs, lease, current) {
    const remove = client.off ?? client.removeListener;
    if (typeof client.on !== 'function' || typeof remove !== 'function')
        return false;
    const pending = new Set();
    const listeners = [];
    let idle;
    let closed = false, enabled = false;
    let resolve;
    const result = new Promise(done => { resolve = done; });
    const finish = (value) => {
        if (closed)
            return;
        closed = true;
        if (idle)
            clearTimeout(idle);
        lease.signal.removeEventListener('abort', abort);
        let removed = true;
        for (const [event, listener] of listeners) {
            try {
                remove.call(client, event, listener);
            }
            catch {
                removed = false;
            }
        }
        pending.clear();
        resolve(value && removed);
    };
    const abort = () => finish(false);
    const checkIdle = () => {
        if (idle)
            clearTimeout(idle);
        if (closed)
            return;
        if (!current() || lease.signal.aborted) {
            finish(false);
            return;
        }
        if (enabled && pending.size === 0)
            idle = setTimeout(() => {
                finish(current() && !lease.signal.aborted && pending.size === 0);
            }, idleTimeMs);
    };
    const request = (params) => {
        if (closed)
            return;
        if (typeof params?.requestId !== 'string' || !params.requestId) {
            finish(false);
            return;
        }
        pending.add(params.requestId);
        checkIdle();
    };
    const finished = (params) => {
        if (closed || !params?.requestId || !pending.delete(params.requestId))
            return;
        checkIdle();
    };
    try {
        lease.assertCurrent();
        lease.signal.addEventListener('abort', abort, { once: true });
        for (const [event, listener] of [
            ['Network.requestWillBeSent', request], ['Network.loadingFinished', finished],
            ['Network.loadingFailed', finished], ['disconnect', abort],
            ['Page.frameNavigated', abort], ['Page.frameDetached', abort],
        ]) {
            lease.assertCurrent();
            listeners.push([event, listener]);
            client.on(event, listener);
        }
        await client.Network.enable();
        lease.assertCurrent();
        if (closed || !current())
            return false;
        enabled = true;
        checkIdle();
        return await result;
    }
    catch {
        return false;
    }
    finally {
        finish(false);
    }
}
//# sourceMappingURL=network_idle.js.map