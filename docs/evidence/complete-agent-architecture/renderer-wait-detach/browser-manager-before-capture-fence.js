"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BrowserManager = void 0;
const capture_png_1 = require("./capture_png");
const layout_stability_1 = require("./layout_stability");
const network_idle_1 = require("./network_idle");
const dom_stability_1 = require("./dom_stability");
const agent_presentation_1 = require("../ai/agent_presentation");
const bounded_capture_1 = require("./bounded_capture");
const agent_node_graph_1 = require("./agent_node_graph");
const focused_control_1 = require("../ai/focused_control");
const actionability_1 = require("../ai/actionability");
const node_crypto_1 = require("node:crypto");
const agent_world_1 = require("./agent_world");
const agent_pointer_target_1 = require("./agent_pointer_target");
const exact_pointer_hit_1 = require("./exact_pointer_hit");
const chrome_remote_interface_1 = __importDefault(require("chrome-remote-interface"));
const i18n_1 = require("../i18n/i18n");
const debugger_adapter_1 = require("./debugger_adapter");
const window_context_registry_1 = require("../profiles/window_context_registry");
const protected_auth_1 = require("../security/protected_auth");
function isValidScreenshotLimit(value) {
    return value === undefined || (Number.isSafeInteger(value) && value > 0);
}
/**
 * BrowserManager wraps chrome-remote-interface and Electron WebContentsDebuggerAdapter
 * to provide dynamic access to the DevTools Protocol target that agents operate on,
 * supporting active tab retargeting, network/DOM stabilization, and lifecycle monitoring.
 */
class BrowserManager {
    client;
    agentWorld = new agent_world_1.AgentWorld();
    agentPointerTargets = new agent_pointer_target_1.AgentPointerTargets();
    agentNodeGraphs = new agent_node_graph_1.AgentNodeGraphs();
    agentScopeRevision = 0;
    rendererWaitTransitionRevision;
    rendererWaitRetirements = new Set();
    agentDocuments = new WeakMap();
    debuggerAdapter = new debugger_adapter_1.WebContentsDebuggerAdapter();
    currentTabId;
    currentTargetId;
    currentProfileContext;
    screenshotProvider;
    activeTabProvider;
    host;
    port;
    maxConnectAttempts;
    connectRetryDelayMs;
    lastWatchedUrl;
    expectedNavigationUrl;
    targetLifecycleHandler;
    constructor(options = {}) {
        this.host = options.host ?? 'localhost';
        this.port = options.port ?? 9222;
        this.maxConnectAttempts = options.maxConnectAttempts ?? 20;
        this.connectRetryDelayMs = options.connectRetryDelayMs ?? 250;
    }
    setActiveTabProvider(provider) {
        this.activeTabProvider = provider;
    }
    setTargetLifecycleHandler(handler) {
        this.targetLifecycleHandler = handler;
    }
    getCurrentTabId() {
        return this.currentTabId;
    }
    getAgentScopeRevision() { return this.agentScopeRevision; }
    getCurrentProfileId() {
        return this.currentProfileContext?.id;
    }
    getCurrentTargetId() {
        return this.currentTargetId;
    }
    async listTargets() {
        try {
            const targets = (await chrome_remote_interface_1.default.List({
                host: this.host,
                port: this.port,
            }));
            return Array.isArray(targets) ? targets : [];
        }
        catch (error) {
            console.warn('[BrowserManager] Failed to list targets:', error);
            return [];
        }
    }
    async targetPage() {
        const targets = await this.listTargets();
        if (this.currentTargetId) {
            const matched = targets.find((t) => t.id === this.currentTargetId);
            if (matched && this.isAgentPageTarget(matched))
                return matched;
        }
        const candidates = targets.filter((target) => this.isAgentPageTarget(target));
        // Sem correspondência explícita, uma escolha entre várias páginas também
        // é insegura: o agente poderia marcar uma aba diferente da ativa.
        return candidates.length === 1 ? candidates[0] : undefined;
    }
    isAgentPageTarget(target) {
        if (target.type !== 'page' || !target.webSocketDebuggerUrl)
            return false;
        const url = target.url ?? '';
        return !(0, protected_auth_1.isProtectedAuthUrl)(url) && !url.startsWith('devtools://') && !url.startsWith('chrome-devtools://') &&
            !url.startsWith('file://') && !url.startsWith('data:') && url !== 'about:blank';
    }
    /**
     * Connects to a target. If tabId is specified or previously set, attaches to that tab.
     */
    async connect() {
        // If client exists and is alive, return it
        if (this.client) {
            const attachedWebContents = this.debuggerAdapter.getAttachedWebContents();
            const attachedUrl = typeof attachedWebContents?.getURL === 'function'
                ? attachedWebContents.getURL()
                : undefined;
            if ((0, protected_auth_1.isProtectedAuthUrl)(attachedUrl)) {
                await this.disconnect();
                return undefined;
            }
            try {
                await this.client.Runtime.evaluate({
                    expression: "'ping'",
                    awaitPromise: true,
                });
                return this.client;
            }
            catch (err) {
                console.warn('[BrowserManager] Existing client unresponsive, reconnecting...', err);
                this.client = undefined;
            }
        }
        // Prioritize in-process active tab debugger
        if (this.activeTabProvider) {
            try {
                const activeTab = this.activeTabProvider(this.currentTabId);
                if (activeTab?.webContents && !activeTab.webContents.isDestroyed?.()) {
                    const client = await this.attachToWebContents(activeTab.webContents, activeTab.tabId);
                    if (client) {
                        return client;
                    }
                }
            }
            catch (error) {
                console.warn('[BrowserManager] Failed to attach in-process debugger via activeTabProvider:', error);
            }
        }
        // When operating in in-process mode (activeTabProvider present), do not poll non-existent external ports
        if (this.activeTabProvider) {
            return undefined;
        }
        let lastError;
        for (let attempt = 1; attempt <= this.maxConnectAttempts; attempt += 1) {
            try {
                const target = await this.targetPage();
                if (!target) {
                    lastError = new Error('No inspectable targets found.');
                }
                else {
                    const endpoint = target.webSocketDebuggerUrl;
                    if (!endpoint) {
                        lastError = new Error('Target missing webSocketDebuggerUrl.');
                    }
                    else {
                        this.currentTargetId = target.id;
                        this.client = await (0, chrome_remote_interface_1.default)({
                            host: this.host,
                            port: this.port,
                            target: endpoint,
                        });
                        // Setup disconnect handler
                        this.client.on('disconnect', () => {
                            console.warn((0, i18n_1.t)('browserManager.cdp_disconnected'));
                            this.client = undefined;
                        });
                        await this.setupTargetListeners();
                        return this.client;
                    }
                }
            }
            catch (error) {
                lastError = error;
            }
            if (attempt < this.maxConnectAttempts) {
                await new Promise((resolve) => setTimeout(resolve, this.connectRetryDelayMs));
            }
        }
        console.warn(`[BrowserManager] Failed to connect to CDP at ws://${this.host}:${this.port} after ${this.maxConnectAttempts} attempts`, lastError);
        return undefined;
    }
    getProfileContext() {
        return this.currentProfileContext;
    }
    setProfileContext(context) {
        // A detour through another profile retires existing document leases even
        // if the caller restores the original context before an awaited reply.
        if (context !== this.currentProfileContext) {
            const revision = ++this.agentScopeRevision;
            if (this.rendererWaitRetirements.size) {
                this.rendererWaitTransitionRevision = revision;
                void Promise.allSettled([...this.rendererWaitRetirements].map(retire => Promise.resolve().then(retire))).finally(() => {
                    if (this.rendererWaitTransitionRevision === revision)
                        this.rendererWaitTransitionRevision = undefined;
                });
            }
        }
        this.currentProfileContext = context;
    }
    /**
     * Attaches debugger directly to a WebContents for in-process CDP automation.
     */
    async attachToWebContents(webContents, tabId, hintedUrl) {
        const revision = ++this.agentScopeRevision;
        this.rendererWaitTransitionRevision = revision;
        try {
            const currentUrl = typeof webContents?.getURL === 'function' ? webContents.getURL() : undefined;
            if ((0, protected_auth_1.isProtectedAuthUrl)(hintedUrl) || (0, protected_auth_1.isProtectedAuthUrl)(currentUrl)) {
                await this.disconnect();
                return undefined;
            }
            if (this.client)
                await this.retirePresentationBeforeDetach(revision);
            if (revision !== this.agentScopeRevision)
                return undefined;
            this.currentTabId = tabId;
            this.currentProfileContext = webContents
                ? window_context_registry_1.windowContextRegistry.getContextForSender(webContents)
                : undefined;
            const ok = await this.debuggerAdapter.attach(webContents, tabId);
            if (revision !== this.agentScopeRevision)
                return undefined;
            if (ok) {
                this.client = this.debuggerAdapter;
                await this.immunizePageAgainstResizing();
                // A returned document can still contain a hidden presentation lease from
                // an earlier attachment. Only retire older revisions in this manager's
                // isolated world; concurrent captures from the new revision remain owned.
                await this.agentWorld.evaluate(this.client, `${agent_presentation_1.AGENT_PRESENTATION_SOURCE}.retireCapturesBefore(${revision})`, () => revision === this.agentScopeRevision && this.client === this.debuggerAdapter &&
                    this.currentTabId === tabId && this.debuggerAdapter.getAttachedWebContents() === webContents);
                return revision === this.agentScopeRevision ? this.client : undefined;
            }
            this.client = undefined;
            return undefined;
        }
        finally {
            if (this.rendererWaitTransitionRevision === revision)
                this.rendererWaitTransitionRevision = undefined;
        }
    }
    /**
     * Dynamically retargets CDP to a specific tab.
     */
    async attachToTab(tabId, hint) {
        const revision = ++this.agentScopeRevision;
        this.rendererWaitTransitionRevision = revision;
        try {
            const hintedUrl = hint && typeof hint.webSocketDebuggerUrl !== 'string'
                ? hint.url
                : hint?.url;
            if ((0, protected_auth_1.isProtectedAuthUrl)(hintedUrl)) {
                await this.disconnect();
                return undefined;
            }
            if (hint && hint.webContents) {
                return this.attachToWebContents(hint.webContents, tabId, hintedUrl);
            }
            if (this.activeTabProvider) {
                const tab = this.activeTabProvider(tabId);
                if (tab?.webContents && !tab.webContents.isDestroyed?.()) {
                    return this.attachToWebContents(tab.webContents, tabId, hintedUrl);
                }
            }
            if (this.currentTabId === tabId && this.client) {
                try {
                    await this.client.Runtime.evaluate({
                        expression: "'ping'",
                        awaitPromise: true,
                    });
                    return this.client;
                }
                catch {
                    this.client = undefined;
                }
            }
            this.currentTabId = tabId;
            if (this.activeTabProvider) {
                console.warn(`[BrowserManager] No matching tab found for tab ${tabId}`);
                return undefined;
            }
            let matchedTarget;
            const hintedTarget = hint && typeof hint.webSocketDebuggerUrl === 'string'
                ? hint
                : undefined;
            const targetHint = hint && !hintedTarget ? hint : undefined;
            // did-navigate pode chegar alguns ms antes de CDP.List refletir a nova
            // URL. Tentar novamente evita fechar o cliente válido durante essa janela.
            for (let attempt = 0; attempt < 20 && !matchedTarget; attempt += 1) {
                const targets = await this.listTargets();
                if (hintedTarget && this.isAgentPageTarget(hintedTarget)) {
                    matchedTarget = targets.find((t) => t.id === hintedTarget.id) ?? hintedTarget;
                }
                else if (targetHint) {
                    if (targetHint.targetId) {
                        matchedTarget = targets.find((t) => this.isAgentPageTarget(t) && t.id === targetHint.targetId);
                    }
                    if (!matchedTarget && targetHint.url) {
                        matchedTarget = targets.find((t) => this.isAgentPageTarget(t) && t.url === targetHint.url);
                        if (!matchedTarget) {
                            const normalize = (u) => {
                                if (!u)
                                    return '';
                                try {
                                    const parsed = new URL(u);
                                    return `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}${parsed.search}`;
                                }
                                catch {
                                    return u.trim().replace(/\/$/, '');
                                }
                            };
                            const normHint = normalize(targetHint.url);
                            matchedTarget = targets.find((t) => this.isAgentPageTarget(t) && normalize(t.url) === normHint);
                        }
                    }
                    if (!matchedTarget && targetHint.title) {
                        matchedTarget = targets.find((t) => this.isAgentPageTarget(t) && t.title === targetHint.title);
                    }
                }
                else {
                    // Nunca escolher outro documento como fallback: isso injeta SoM no
                    // BrowserWindow/DevTools quando a aba ainda está carregando.
                    const candidates = targets.filter((t) => this.isAgentPageTarget(t));
                    if (candidates.length === 1)
                        matchedTarget = candidates[0];
                }
                if (!matchedTarget && attempt < 19) {
                    await new Promise((resolve) => setTimeout(resolve, 50));
                }
            }
            if (!matchedTarget || !matchedTarget.webSocketDebuggerUrl) {
                console.warn(`[BrowserManager] No matching target found for tab ${tabId}`);
                return undefined;
            }
            if (this.client) {
                await this.retirePresentationBeforeDetach(revision);
                if (revision !== this.agentScopeRevision)
                    return undefined;
                try {
                    await this.client.close();
                }
                catch (err) {
                    console.warn('[BrowserManager] Error closing previous tab client:', err);
                }
                this.client = undefined;
            }
            this.currentTargetId = matchedTarget.id;
            try {
                this.client = await (0, chrome_remote_interface_1.default)({
                    host: this.host,
                    port: this.port,
                    target: matchedTarget.webSocketDebuggerUrl,
                });
                this.client.on('disconnect', () => {
                    console.warn((0, i18n_1.t)('browserManager.cdp_disconnected'));
                    this.client = undefined;
                });
                await this.setupTargetListeners();
                return this.client;
            }
            catch (error) {
                console.error(`[BrowserManager] Failed to attach to tab ${tabId}:`, error);
                this.client = undefined;
                return undefined;
            }
        }
        finally {
            if (this.rendererWaitTransitionRevision === revision)
                this.rendererWaitTransitionRevision = undefined;
        }
    }
    async setupTargetListeners() {
        if (!this.client)
            return;
        try {
            const targetApi = this.client.Target;
            if (targetApi) {
                if (typeof targetApi.setDiscoverTargets === 'function') {
                    await targetApi.setDiscoverTargets({ discover: true });
                }
                if (typeof targetApi.targetDestroyed === 'function') {
                    targetApi.targetDestroyed(({ targetId }) => {
                        if (targetId === this.currentTargetId) {
                            console.warn(`[BrowserManager] Target ${targetId} for current tab destroyed`);
                            this.client = undefined;
                            this.currentTargetId = undefined;
                            this.targetLifecycleHandler?.({ type: 'destroyed', tabId: this.currentTabId, targetId });
                        }
                    });
                }
            }
        }
        catch {
            // Ignore if Target domain is restricted on sub-targets
        }
        await this.immunizePageAgainstResizing();
    }
    async immunizePageAgainstResizing() {
        if (!this.client?.Page)
            return;
        try {
            if (typeof this.client.Page.enable === 'function') {
                await this.client.Page.enable();
            }
            if (typeof this.client.Page.addScriptToEvaluateOnNewDocument === 'function') {
                await this.client.Page.addScriptToEvaluateOnNewDocument({
                    source: `
            (() => {
              const noop = () => {};
              try {
                window.resizeTo = noop;
                window.resizeBy = noop;
                window.moveTo = noop;
                window.moveBy = noop;
                Object.defineProperties(window, {
                  resizeTo: { value: noop, writable: false, configurable: false },
                  resizeBy: { value: noop, writable: false, configurable: false },
                  moveTo: { value: noop, writable: false, configurable: false },
                  moveBy: { value: noop, writable: false, configurable: false },
                });
              } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
              try {
                if (typeof Element !== 'undefined' && Element.prototype) {
                  Element.prototype.requestFullscreen = () => Promise.reject(new Error('Fullscreen disabled'));
                  Element.prototype.webkitRequestFullscreen = noop;
                  (Element.prototype as any).mozRequestFullScreen = noop;
                  (Element.prototype as any).msRequestFullscreen = noop;
                }
                if (typeof document !== 'undefined') {
                  document.exitFullscreen = () => Promise.resolve();
                  (document as any).webkitExitFullscreen = noop;
                }
              } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
            })();
          `,
                });
            }
        }
        catch {
            // Ignore if Page domain is not supported in mocks or restricted
        }
    }
    async ensureConnection() {
        return this.connect();
    }
    getCDP() {
        return this.client;
    }
    getClient() {
        return this.client;
    }
    async evaluate(expression) {
        const client = await this.ensureConnection();
        if (!client) {
            console.warn((0, i18n_1.t)('browserManager.evaluate_no_connection'));
            return undefined;
        }
        try {
            const result = await client.Runtime.evaluate({
                expression,
                awaitPromise: true,
                returnByValue: true,
            });
            return result.result.value;
        }
        catch (error) {
            console.error('[BrowserManager] evaluate failed:', error);
            return undefined;
        }
    }
    async evaluateAgent(expression) {
        const client = await this.ensureConnection();
        if (!client)
            return undefined;
        const revision = this.agentScopeRevision;
        const tabId = this.currentTabId;
        const profileId = this.currentProfileContext?.id;
        const targetId = this.currentTargetId;
        return this.agentWorld.evaluate(client, expression, () => this.agentScopeRevision === revision && this.client === client && this.currentTabId === tabId && this.currentProfileContext?.id === profileId && this.currentTargetId === targetId);
    }
    async captureAgentDocument(client) {
        const revision = this.agentScopeRevision, tab = this.currentTabId, profile = this.currentProfileContext?.id, target = this.currentTargetId;
        const current = () => this.agentScopeRevision === revision && this.client === client && this.currentTabId === tab && this.currentProfileContext?.id === profile && this.currentTargetId === target;
        const identity = await this.agentWorld.withContext(client, async (_contextId, document) => document, current);
        if (!identity || !current())
            return undefined;
        const reference = Object.freeze({ ...identity });
        this.agentDocuments.set(reference, { client, current });
        return reference;
    }
    /** Read-only evidence uses the same private document lease as AX targeting. */
    async isAgentDocumentCurrent(client, document) {
        const lease = this.agentDocuments.get(document);
        if (!lease || lease.client !== client || !lease.current())
            return false;
        const current = await this.agentWorld.withContext(client, async (_contextId, actual) => actual.frameId === document.frameId && actual.loaderId === document.loaderId && actual.epoch === document.epoch, lease.current);
        return current === true && lease.current();
    }
    async captureAgentNodeGraph() {
        const client = this.client;
        const document = client && await this.captureAgentDocument(client);
        if (!client || !document)
            return undefined;
        return this.agentNodeGraphs.capture(client, () => this.isAgentDocumentCurrent(client, document), () => this.evaluateInAgentDocument(client, document, agent_node_graph_1.AGENT_NODE_GRAPH_SOURCE));
    }
    releaseAgentNodeGraph(reference) { this.agentNodeGraphs.retire(reference); }
    async isAgentNodeGraphCurrent(reference) {
        return Boolean(this.client && await this.agentNodeGraphs.isCurrent(this.client, reference));
    }
    async captureAgentPointer(client, document, point) {
        const lease = this.agentDocuments.get(document);
        if (!lease || lease.client !== client || !lease.current())
            return undefined;
        return this.agentPointerTargets.capture(client, point, () => this.isAgentDocumentCurrent(client, document), currentPoint => this.agentWorld.withContext(client, async (contextId, actual) => {
            if (actual.frameId !== document.frameId || actual.loaderId !== document.loaderId || actual.epoch !== document.epoch)
                return undefined;
            return (0, exact_pointer_hit_1.readExactPointerHit)(client, contextId, actual.frameId, currentPoint);
        }, lease.current));
    }
    async isAgentPointerCurrent(client, reference) {
        return this.agentPointerTargets.isCurrent(client, reference);
    }
    /** Mutations must use the admitted private document, without reconnect or replay. */
    async evaluateInAgentDocument(client, document, expression) {
        const lease = this.agentDocuments.get(document);
        if (!lease || lease.client !== client || !lease.current())
            return undefined;
        return this.agentWorld.withContext(client, async (contextId, actual) => {
            if (!lease.current() || actual.frameId !== document.frameId || actual.loaderId !== document.loaderId || actual.epoch !== document.epoch)
                return undefined;
            const result = await client.Runtime.evaluate({ expression, contextId, awaitPromise: true, returnByValue: true });
            if (result.exceptionDetails)
                return undefined;
            return result.result.value;
        }, lease.current);
    }
    async isAxTargetCurrent(client, node, document, operation = 'click') {
        return this.checkAxTarget(client, node, document, operation, false, false);
    }
    async isAxTextTargetFocused(client, node, document, afterOwnMutation = false) {
        return this.checkAxTarget(client, node, document, 'text', true, afterOwnMutation);
    }
    async checkAxTarget(client, node, document, operation, requireFocus, afterOwnMutation) {
        const lease = this.agentDocuments.get(document);
        if (!lease || lease.client !== client || !lease.current() || !node.isActionable || node.disabled || !Number.isSafeInteger(node.backendDOMNodeId) || node.backendDOMNodeId <= 0 || !node.bounds || !node.center)
            return false;
        const objectGroup = `oyvyo-ax-${(0, node_crypto_1.randomUUID)()}`;
        const valid = await this.agentWorld.withContext(client, async (contextId, actual) => {
            if (actual.frameId !== document.frameId || actual.loaderId !== document.loaderId || actual.epoch !== document.epoch)
                return false;
            const tree = await client.Accessibility.getPartialAXTree({ backendNodeId: node.backendDOMNodeId, fetchRelatives: false });
            const matches = tree.nodes.filter(candidate => candidate.backendDOMNodeId === node.backendDOMNodeId && !candidate.ignored);
            const candidate = matches[0];
            if (matches.length !== 1 || candidate.role?.value?.toLowerCase() !== node.role.toLowerCase() || (typeof candidate.name?.value === 'string' ? candidate.name.value.trim() : undefined) !== node.name || (!afterOwnMutation && candidate.value?.value !== node.value) || candidate.properties?.some(property => property.name === 'disabled' && property.value.value === true))
                return false;
            const resolved = await client.DOM.resolveNode({ backendNodeId: node.backendDOMNodeId, executionContextId: contextId, objectGroup });
            if (!resolved.object.objectId || !lease.current())
                return false;
            const result = await client.Runtime.callFunctionOn({ objectId: resolved.object.objectId,
                functionDeclaration: `function(point, bounds, operation, requireFocus) {
          if (!this.isConnected || typeof this.getBoundingClientRect !== 'function' || (requireFocus && ${focused_control_1.FOCUSED_CONTROL_SOURCE}() !== this)) return false;
          const rect = this.getBoundingClientRect();
          return ${actionability_1.ACTIONABILITY_SOURCE}({ el: this, rect: { x: rect.x, y: rect.y, width: bounds.width, height: bounds.height }, text: this.innerText, value: this.value }, point, operation);
        }`, arguments: [{ value: node.center }, { value: node.bounds }, { value: operation }, { value: requireFocus }], returnByValue: true });
            return !result.exceptionDetails && result.result.value === true;
        }, lease.current).finally(async () => { try {
            await client.Runtime.releaseObjectGroup({ objectGroup });
        }
        catch { /* Best-effort release after context destruction. */ } });
        return valid === true && lease.current() && this.agentWorld.isCurrentDocument(client, document);
    }
    async resolveSelector(selector) {
        const client = await this.ensureConnection();
        if (!client) {
            return undefined;
        }
        try {
            const doc = await client.DOM.getDocument({ depth: 0 });
            const rootNodeId = doc.root.nodeId;
            const { nodeId } = await client.DOM.querySelector({
                nodeId: rootNodeId,
                selector: selector,
            });
            if (!nodeId) {
                console.warn(`[BrowserManager] Selector not found: ${selector}`);
                return undefined;
            }
            try {
                await client.Runtime.evaluate({
                    expression: `
            (() => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (el) {
                el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
                return true;
              }
              return false;
            })()
          `,
                    awaitPromise: true,
                });
                await new Promise((r) => setTimeout(r, 50));
            }
            catch (scrollError) {
                console.warn('[BrowserManager] Failed to scroll element into view:', scrollError);
            }
            try {
                const { model } = await client.DOM.getBoxModel({ nodeId });
                const x = (model.content[0] + model.content[4]) / 2;
                const y = (model.content[1] + model.content[5]) / 2;
                return { x, y };
            }
            catch (boxError) {
                const rect = await client.Runtime.evaluate({
                    expression: `
            (() => {
              const el = document.querySelector(${JSON.stringify(selector)});
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
            })()
          `,
                    awaitPromise: true,
                    returnByValue: true,
                });
                if (rect && rect.result && rect.result.value) {
                    const res = rect.result.value;
                    if (!res || (res.width === 0 && res.height === 0)) {
                        console.warn(`[BrowserManager] Element "${selector}" has 0 dimensions (hidden/detached).`);
                        return undefined;
                    }
                    return { x: res.x, y: res.y };
                }
                throw boxError;
            }
        }
        catch (error) {
            console.error((0, i18n_1.t)('browserManager.resolve_selector_failed'), error);
            return undefined;
        }
    }
    setScreenshotProvider(provider) {
        this.screenshotProvider = provider;
    }
    screenshotCapture = new bounded_capture_1.BoundedCapture();
    async captureScreenshot(tabId, options) {
        return this.screenshotCapture.run(lease => this.captureScreenshotCurrent(lease, tabId, options), options?.signal, options?.timeoutMs);
    }
    async captureScreenshotCurrent(lease, tabId, options) {
        if (!isValidScreenshotLimit(options?.maxBytes) ||
            !isValidScreenshotLimit(options?.maxWidth) ||
            !isValidScreenshotLimit(options?.maxHeight))
            return undefined;
        const targetTabId = tabId ?? this.currentTabId;
        if (targetTabId && this.currentTabId !== targetTabId) {
            const attached = await this.attachToTab(targetTabId);
            if (!attached)
                return undefined;
        }
        lease.assertCurrent();
        const client = await this.ensureConnection();
        lease.assertCurrent();
        const revision = this.agentScopeRevision, profile = this.currentProfileContext?.id, target = this.currentTargetId;
        const assertCurrent = () => {
            lease.assertCurrent();
            if (revision !== this.agentScopeRevision || this.client !== client || this.currentTabId !== targetTabId ||
                this.currentProfileContext?.id !== profile || this.currentTargetId !== target)
                throw new Error('Capture scope changed');
        };
        const overlayToken = `capture-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        let overlaysHidden = false;
        let overlayDocument;
        const physicalCurrent = () => this.client === client && this.currentTabId === targetTabId && this.currentTargetId === target;
        let restoring;
        const restore = () => {
            if (restoring)
                return restoring;
            if (!overlaysHidden || !client?.Runtime?.evaluate)
                return Promise.resolve();
            overlaysHidden = false;
            const expression = `${agent_presentation_1.AGENT_PRESENTATION_SOURCE}.restoreCapture(${JSON.stringify(overlayToken)})`;
            restoring = this.agentWorld.withContext(client, async (contextId, document) => {
                if (!overlayDocument || document.frameId !== overlayDocument.frameId || document.loaderId !== overlayDocument.loaderId)
                    return false;
                const result = await client.Runtime.evaluate({ expression, contextId, returnByValue: true, awaitPromise: true });
                return !result.exceptionDetails && result.result.value === true;
            }, physicalCurrent);
            return restoring;
        };
        lease.onRetire(restore);
        const collect = async () => {
            try {
                if (!client)
                    return undefined;
                const hidden = await this.agentWorld.withContext(client, async (contextId, document) => {
                    overlayDocument = document;
                    overlaysHidden = true;
                    const result = await client.Runtime.evaluate({ expression: `(() => { const presentation = ${agent_presentation_1.AGENT_PRESENTATION_SOURCE}; presentation.retireCapturesBefore(${revision}); return presentation.beginCapture(${JSON.stringify(overlayToken)}, ${revision}); })()`, contextId, returnByValue: true, awaitPromise: true });
                    if (result.exceptionDetails)
                        return undefined;
                    return result.result.value;
                }, () => { try {
                    assertCurrent();
                    return true;
                }
                catch {
                    return false;
                } });
                if (!Number.isInteger(hidden) || Number(hidden) < 0 || Number(hidden) > 192)
                    return undefined;
                if (lease.signal.aborted) {
                    await restore();
                    return undefined;
                }
                if (this.screenshotProvider) {
                    try {
                        const data = await this.screenshotProvider(targetTabId, { ...options, signal: lease.signal });
                        assertCurrent();
                        // The configured provider is scoped to the Electron tab and knows
                        // how to resize before encoding. If it fails or violates the
                        // requested limits, do not fall back to an unbounded CDP capture.
                        return data && (0, capture_png_1.capturePngFitsLimits)(data, options) ? data : undefined;
                    }
                    catch (err) {
                        console.warn('[BrowserManager] screenshotProvider falhou:', err);
                        return undefined;
                    }
                }
                assertCurrent();
                if (!client)
                    return undefined;
                if (typeof client.Page?.enable === 'function')
                    await client.Page.enable().catch(() => { });
                assertCurrent();
                if (!options) {
                    const { data } = await client.Page.captureScreenshot({ format: 'png' });
                    assertCurrent();
                    return data && (0, capture_png_1.capturePngFitsLimits)(data) ? data : undefined;
                }
                const viewport = await this.agentWorld.evaluate(client, '({ width: Math.ceil(window.innerWidth), height: Math.ceil(window.innerHeight) })', () => { try {
                    assertCurrent();
                    return true;
                }
                catch {
                    return false;
                } });
                assertCurrent();
                const width = Number(viewport?.width);
                const height = Number(viewport?.height);
                if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1)
                    return undefined;
                const initialScale = Math.min(1, (options.maxWidth ?? width) / width, (options.maxHeight ?? height) / height);
                let scale = initialScale;
                for (let attempt = 0; attempt < 10; attempt += 1) {
                    assertCurrent();
                    const { data } = await client.Page.captureScreenshot({
                        format: 'png',
                        captureBeyondViewport: false,
                        clip: { x: 0, y: 0, width, height, scale },
                    });
                    assertCurrent();
                    const dimensions = data ? (0, capture_png_1.inspectCapturePng)(data) : undefined;
                    if (!dimensions)
                        return undefined;
                    if ((0, capture_png_1.capturePngFitsLimits)(data, options))
                        return data;
                    scale *= 0.8;
                    if (scale < 0.01)
                        break;
                }
                return undefined;
            }
            catch (error) {
                console.error('[BrowserManager] captureScreenshot failed:', error);
                return undefined;
            }
        };
        let image;
        let restored;
        try {
            image = await collect();
        }
        finally {
            restored = await restore();
        }
        if (restored !== true)
            return undefined;
        assertCurrent();
        return image;
    }
    /**
     * Waits until pending network requests remain at 0 for idleTimeMs, or timeout occurs.
     */
    networkIdleCapture = new bounded_capture_1.BoundedCapture();
    async waitForNetworkIdle(options = {}) {
        const idleTimeMs = options.idleTimeMs ?? 500, timeoutMs = options.timeoutMs ?? 4000;
        if (!Number.isSafeInteger(idleTimeMs) || idleTimeMs < 1 || idleTimeMs > 30000 ||
            !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
            return false;
        const revision = this.agentScopeRevision;
        return await this.networkIdleCapture.run(async (lease) => {
            const client = await this.ensureConnection();
            lease.assertCurrent();
            if (!client || revision !== this.agentScopeRevision)
                return false;
            return (0, network_idle_1.observeNetworkIdle)(client, idleTimeMs, lease, () => {
                try {
                    lease.assertCurrent();
                    return this.client === client && this.agentScopeRevision === revision;
                }
                catch {
                    return false;
                }
            });
        }, options.signal, timeoutMs) === true;
    }
    /**
     * Observes DOM mutations and waits for a period of silence (e.g. 200ms) without mutations.
     */
    domStabilityCapture = new bounded_capture_1.BoundedCapture();
    domStabilityGeneration = 0;
    async waitForDomMutations(options = {}) {
        const silenceMs = options.silenceMs ?? 200, timeoutMs = options.timeoutMs ?? 3000;
        if (!Number.isSafeInteger(silenceMs) || silenceMs < 1 || silenceMs > 30000 ||
            !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
            return false;
        return this.waitInAgentDocument(this.domStabilityCapture, () => ++this.domStabilityGeneration, dom_stability_1.DOM_STABILITY_SOURCE, [silenceMs, timeoutMs], timeoutMs, options.signal);
    }
    /** Shared ownership/cleanup protocol for private DOM and layout waiters. */
    async waitInAgentDocument(capture, nextGeneration, source, parameters, timeoutMs, signal) {
        const revision = this.agentScopeRevision;
        if (this.rendererWaitTransitionRevision === revision)
            return false;
        return await capture.run(async (lease) => {
            const generation = nextGeneration();
            if (!Number.isSafeInteger(generation))
                return false;
            const client = await this.ensureConnection();
            lease.assertCurrent();
            if (!client || revision !== this.agentScopeRevision)
                return false;
            let owner;
            let retirement;
            const retire = () => {
                if (retirement)
                    return retirement;
                if (!owner || this.client !== client || !this.agentWorld.isCurrentDocument(client, owner.document))
                    return Promise.resolve(false);
                // Never reacquire a context for cleanup. Only the original private
                // document may retire its own generation; late begin stays retired.
                retirement = client.Runtime.evaluate({ contextId: owner.contextId,
                    expression: `${source}.retire(${generation})`, awaitPromise: true, returnByValue: true,
                }).then(result => !result.exceptionDetails && result.result.value === true).catch(() => false);
                return retirement;
            };
            lease.onRetire(retire);
            this.rendererWaitRetirements.add(retire);
            let result, cleaned = false;
            try {
                result = await this.agentWorld.withContext(client, async (contextId, document) => {
                    lease.assertCurrent();
                    owner = { contextId, document };
                    const receipt = await client.Runtime.evaluate({ contextId,
                        expression: `${source}.begin(${generation},${parameters.join(',')})`,
                        awaitPromise: true, returnByValue: true });
                    return !receipt.exceptionDetails && receipt.result.value === true;
                }, () => {
                    try {
                        lease.assertCurrent();
                        return this.client === client && this.agentScopeRevision === revision;
                    }
                    catch {
                        return false;
                    }
                });
            }
            finally {
                try {
                    cleaned = await retire();
                }
                finally {
                    this.rendererWaitRetirements.delete(retire);
                }
            }
            lease.assertCurrent();
            return result === true && cleaned && this.agentScopeRevision === revision;
        }, signal, timeoutMs) === true;
    }
    /**
     * Waits for layout and scroll position stability across consecutive animation frames.
     */
    layoutCapture = new bounded_capture_1.BoundedCapture();
    layoutStabilityGeneration = 0;
    async waitForLayoutStability(timeoutMs = 1000, signal) {
        if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
            return false;
        return this.waitInAgentDocument(this.layoutCapture, () => ++this.layoutStabilityGeneration, layout_stability_1.LAYOUT_STABILITY_SOURCE, [timeoutMs], timeoutMs, signal);
    }
    /**
     * Composite stabilization waiter for SPAs.
     */
    async waitForStability(options = {}) {
        const timeoutMs = options.timeoutMs ?? 3300;
        if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000 || options.signal?.aborted)
            return false;
        let timeout;
        let completed = false;
        let closed = false;
        const revision = this.agentScopeRevision;
        const deadline = performance.now() + timeoutMs;
        let abort;
        try {
            await Promise.race([
                (async () => {
                    const settled = await Promise.all([
                        this.waitForNetworkIdle({ timeoutMs: Math.min(options.networkTimeoutMs ?? 2500, timeoutMs), signal: options.signal }),
                        this.waitForDomMutations({ silenceMs: Math.min(options.mutationSilenceMs ?? 200, timeoutMs), timeoutMs, signal: options.signal }),
                    ]);
                    // A timed-out waiter must not reconnect CDP after its task detached.
                    if (closed || options.signal?.aborted || this.agentScopeRevision !== revision || performance.now() >= deadline)
                        return;
                    const remaining = Math.floor(deadline - performance.now());
                    if (remaining < 1)
                        return;
                    const layout = await this.waitForLayoutStability(Math.min(800, remaining), options.signal);
                    completed = !closed && !options.signal?.aborted && performance.now() < deadline &&
                        this.agentScopeRevision === revision && settled.every(Boolean) && layout;
                })(),
                new Promise((resolve) => {
                    timeout = setTimeout(resolve, timeoutMs);
                    abort = resolve;
                    options.signal?.addEventListener('abort', abort, { once: true });
                    if (options.signal?.aborted)
                        resolve();
                }),
            ]);
        }
        finally {
            closed = true;
            if (timeout)
                clearTimeout(timeout);
            if (abort)
                options.signal?.removeEventListener('abort', abort);
        }
        return completed;
    }
    setExpectedNavigation(url) {
        this.expectedNavigationUrl = url;
    }
    /**
     * Inicia o monitoramento ativo de mutações estruturais e modais na página web.
     */
    async startPageStateWatcher() {
        const client = await this.ensureConnection();
        if (!client)
            return false;
        try {
            this.lastWatchedUrl = await this.evaluate('window.location.href');
            await this.evaluate(`
        (() => {
          try {
            if (window.__oyvyoStateWatcher) {
              window.__oyvyoStateWatcher.disconnect();
            }

            window.__oyvyoPageState = {
              diverged: false,
              reason: null,
              type: null,
              timestamp: Date.now()
            };

            const isModalOrAlert = (el) => {
              if (!el || el.nodeType !== 1) return null;
              const role = el.getAttribute ? el.getAttribute('role') : null;
              if (role === 'dialog' || role === 'alertdialog' || role === 'alert') {
                const text = (el.innerText || el.textContent || '').trim().slice(0, 80);
                return 'Novo elemento com role="' + role + '" detectado' + (text ? ': "' + text + '"' : '');
              }
              const ariaModal = el.getAttribute ? el.getAttribute('aria-modal') : null;
              if (ariaModal === 'true') {
                const text = (el.innerText || el.textContent || '').trim().slice(0, 80);
                return 'Modal acessível (aria-modal="true") detectado' + (text ? ': "' + text + '"' : '');
              }
              const classList = el.className && typeof el.className === 'string' ? el.className.toLowerCase() : '';
              if (classList.includes('modal') || classList.includes('popup') || classList.includes('toast-error') || classList.includes('swal2') || classList.includes('reactmodal')) {
                if (el.offsetWidth > 40 && el.offsetHeight > 40) {
                  const text = (el.innerText || el.textContent || '').trim().slice(0, 80);
                  return 'Possível modal/overlay/popup detectado' + (text ? ': "' + text + '"' : '');
                }
              }
              return null;
            };

            const observer = new MutationObserver((mutations) => {
              for (const m of mutations) {
                for (const node of m.addedNodes) {
                  if (node.nodeType === 1) {
                    const reason = isModalOrAlert(node);
                    if (reason) {
                      window.__oyvyoPageState = {
                        diverged: true,
                        reason: reason,
                        type: reason.includes('alert') ? 'alert_appeared' : 'modal_appeared',
                        timestamp: Date.now()
                      };
                      return;
                    }
                    const modalChild = node.querySelector && node.querySelector('[role="dialog"], [role="alert"], [aria-modal="true"], .modal, .popup');
                    if (modalChild) {
                      const childReason = isModalOrAlert(modalChild);
                      if (childReason) {
                        window.__oyvyoPageState = {
                          diverged: true,
                          reason: childReason,
                          type: childReason.includes('alert') ? 'alert_appeared' : 'modal_appeared',
                          timestamp: Date.now()
                        };
                        return;
                      }
                    }
                  }
                }
              }
            });

            const root = document.documentElement || document.body;
            if (root) {
              observer.observe(root, {
                childList: true,
                subtree: true,
              });
            }

            window.__oyvyoStateWatcher = observer;
            return true;
          } catch {
            return false;
          }
        })()
      `);
            return true;
        }
        catch {
            return false;
        }
    }
    /**
     * Consulta se o estado da página divergiu (novo modal, redirecionamento ou popup).
     */
    async checkPageStateDivergence() {
        const client = await this.ensureConnection();
        if (!client)
            return { diverged: false };
        try {
            // 1. Checa mudança de URL inesperada
            const currentUrl = await this.evaluate('window.location.href');
            if (currentUrl && this.lastWatchedUrl && currentUrl !== this.lastWatchedUrl) {
                if (!this.expectedNavigationUrl || !currentUrl.includes(this.expectedNavigationUrl)) {
                    return {
                        diverged: true,
                        type: 'navigation_unexpected',
                        reason: `Navegação de página não esperada detectada de "${this.lastWatchedUrl}" para "${currentUrl}".`,
                        timestamp: Date.now(),
                    };
                }
            }
            // 2. Checa mutações críticas no DOM (modais, alertas, popups)
            const pageState = await this.evaluate('window.__oyvyoPageState || { diverged: false }');
            if (pageState && pageState.diverged) {
                return pageState;
            }
            return { diverged: false };
        }
        catch {
            return { diverged: false };
        }
    }
    /**
     * Reseta os alertas de divergência para continuar ou recomeçar a execução.
     */
    async resetPageStateDivergence() {
        try {
            this.lastWatchedUrl = await this.evaluate('window.location.href');
            this.expectedNavigationUrl = undefined;
            await this.evaluate(`
        if (window.__oyvyoPageState) {
          window.__oyvyoPageState = { diverged: false, reason: null, type: null, timestamp: Date.now() };
        }
      `);
        }
        catch {
            // ignore
        }
    }
    /**
     * Desconecta o observador de mutações de estado da página.
     */
    async stopPageStateWatcher() {
        try {
            this.lastWatchedUrl = undefined;
            this.expectedNavigationUrl = undefined;
            await this.evaluate(`
        if (window.__oyvyoStateWatcher) {
          window.__oyvyoStateWatcher.disconnect();
          delete window.__oyvyoStateWatcher;
        }
        delete window.__oyvyoPageState;
      `);
        }
        catch {
            // ignore
        }
    }
    /** Best-effort release while the original transport is still attached. The
     * revision floor also rejects a delayed hide from the retired scope. A lost
     * transport must not hold a user tab transition indefinitely. */
    async retirePresentationBeforeDetach(revision) {
        const client = this.client;
        if (!client)
            return;
        const tab = this.currentTabId, target = this.currentTargetId;
        const contents = this.debuggerAdapter.getAttachedWebContents();
        if (contents && (contents.isDestroyed() || (0, protected_auth_1.isProtectedAuthUrl)(contents.getURL?.())))
            return;
        const current = () => revision === this.agentScopeRevision && this.client === client &&
            this.currentTabId === tab && this.currentTargetId === target &&
            this.debuggerAdapter.getAttachedWebContents() === contents;
        let timer;
        try {
            await Promise.race([
                Promise.allSettled([
                    this.agentWorld.evaluate(client, `${agent_presentation_1.AGENT_PRESENTATION_SOURCE}.retireCapturesBefore(${revision})`, current),
                    ...[...this.rendererWaitRetirements].map(retire => Promise.resolve().then(retire)),
                ]),
                new Promise(resolve => { timer = setTimeout(resolve, 250); }),
            ]);
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    }
    async disconnect() {
        const revision = ++this.agentScopeRevision;
        this.rendererWaitTransitionRevision = revision;
        try {
            const disconnectedTabId = this.currentTabId;
            if (this.client)
                await this.retirePresentationBeforeDetach(revision);
            if (revision !== this.agentScopeRevision)
                return;
            await this.debuggerAdapter.detach();
            if (revision !== this.agentScopeRevision)
                return;
            if (this.client && typeof this.client.close === 'function') {
                try {
                    await this.client.close();
                }
                catch {
                    // The connection is already detached; cleanup is best effort.
                }
            }
            if (revision !== this.agentScopeRevision)
                return;
            this.client = undefined;
            this.currentTabId = undefined;
            this.currentTargetId = undefined;
            if (disconnectedTabId)
                this.targetLifecycleHandler?.({ type: 'disconnected', tabId: disconnectedTabId });
        }
        finally {
            if (this.rendererWaitTransitionRevision === revision)
                this.rendererWaitTransitionRevision = undefined;
        }
    }
    async detachFromTab(tabId) {
        if (this.currentTabId === tabId || this.debuggerAdapter.getAttachedTabId() === tabId) {
            await this.disconnect();
        }
    }
}
exports.BrowserManager = BrowserManager;
exports.default = BrowserManager;
//# sourceMappingURL=browser_manager.js.map