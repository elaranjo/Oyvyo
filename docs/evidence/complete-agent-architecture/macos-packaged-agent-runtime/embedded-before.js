"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmbeddedModels = exports.DEFAULT_EMBEDDED_MODELS = void 0;
exports.parseQwenBoundingBoxes = parseQwenBoundingBoxes;
const agent_failure_1 = require("../security/agent_failure");
const model_abort_1 = require("./model_abort");
/**
 * Módulo para gerenciar modelos de IA embarcados no navegador.
 *
 * Mantém catálogo/download/verificação dos pesos no adaptador da UI; toda
 * inferência GGUF e ciclo de vida llama.cpp pertencem ao sidecar Rust.
 */
const i18n_1 = require("../i18n/i18n");
const MODEL_VERIFICATION_POLL_MS = 250;
const MAX_VISION_REQUESTS = 4; // defensive retention cap across preparation and native inference
const MAX_REASONING_REQUESTS = 8; // defensive retention cap, not a measured performance budget
const MAX_ACTIVE_MODEL_TASKS = 32;
// ShowUI validates a 1.1 GB model plus a 1.3 GB projector. Hashing both can
// take longer than the old 30-second wait on slower or busy disks.
const MODEL_VERIFICATION_MAX_WAIT_MS = 5 * 60_000;
exports.DEFAULT_EMBEDDED_MODELS = {
    'showui-2b': {
        id: 'showui-2b',
        name: 'ShowUI 2B (Análise Visual)',
        description: 'Agente visual e espacial dedicado a UI com seleção de tokens otimizada e detecção nativa de coordenadas',
        isMultimodal: true,
        modelUrl: 'https://huggingface.co/localattention/ShowUI-2B-Q4_K_M-GGUF/resolve/cfd699cde040d7957268808340f60fbf46764085/showui-2b-q4_k_m.gguf',
        modelFilename: 'showui-2b-q4_k_m.gguf',
        modelRevision: 'cfd699cde040d7957268808340f60fbf46764085',
        modelSha256: 'b0b54bed46b8ff5aa242d5006fd38aec06adf262ac762f51f067e5526096e34c',
        modelSizeApproxBytes: 1_117_319_680,
        license: 'MIT',
        mmprojUrl: 'https://huggingface.co/ggml-org/Qwen2-VL-2B-Instruct-GGUF/resolve/bb307c036e8a1ed7b663bbd0c35b41c4c9294cfd/mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
        mmprojFilename: 'mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
        mmprojRevision: 'bb307c036e8a1ed7b663bbd0c35b41c4c9294cfd',
        mmprojSha256: 'ecb20cabcdd8dbc277de06bd6eb980aeb2adfaaba9f199a434e328d205675d03',
        mmprojSizeApproxBytes: 1_331_656_160,
    },
    'qwen2.5-0.5b': {
        id: 'qwen2.5-0.5b',
        name: 'Qwen2.5 0.5B Instruct (Raciocínio Local)',
        description: 'Modelo ultraleve de texto e raciocínio local para planejamento rápido e tomada de decisão no navegador',
        isMultimodal: false,
        modelUrl: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf',
        modelFilename: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
        modelRevision: '9217f5db79a29953eb74d5343926648285ec7e67',
        modelSha256: '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
        modelSizeApproxBytes: 491_400_032,
        license: 'Apache-2.0',
    },
};
/**
 * Gerencia modelos de IA embarcados no navegador.
 */
class EmbeddedModels {
    isInitialized = false;
    reasoningLoaded = false;
    reasoningPreparation;
    initializationFlight;
    readinessRequests = 0;
    releasePromise;
    releasing = false;
    lifecycleRevision = 0;
    inferenceQueue = Promise.resolve();
    reasoningRequests = 0;
    visionRequests = 0;
    inferenceControllers = new Set();
    visionControllers = new Set();
    visionWarmup;
    getSidecar;
    activeModelConfig = null;
    modelStatuses = new Map();
    onDownloadProgress;
    lastProgress = new Map();
    inactivityTimer = null;
    INACTIVITY_UNLOAD_MS = 60_000;
    activeTaskLeases = new Set();
    get isTaskActive() { return this.activeTaskLeases.size > 0; }
    isChatOpen = false;
    constructor(options) {
        // Kept for test/caller compatibility. Rust resolves the app-managed model directory.
        void options.modelsDir;
        this.onDownloadProgress = options.onDownloadProgress;
        this.getSidecar = options.getSidecar;
    }
    setOnDownloadProgress(callback) {
        this.onDownloadProgress = callback;
    }
    getLastProgress(modelId) {
        return this.lastProgress.get(modelId);
    }
    notifyProgress(payload) {
        this.lastProgress.set(payload.modelId, payload);
        this.onDownloadProgress?.(payload);
    }
    /**
     * Notifica se a interface de chat do agente está aberta.
     * Enquanto o chat estiver aberto, os modelos permanecem na memória.
     */
    setChatOpen(open) {
        this.isChatOpen = open;
        if (open) {
            const visual = exports.DEFAULT_EMBEDDED_MODELS['showui-2b'];
            if (this.getModelStatus(visual.id) === 'installed' && !this.visionWarmup && !this.releasing) {
                const controller = new AbortController();
                this.visionWarmup = controller;
                this.visionControllers.add(controller);
                void this.ensureVisionReady(controller.signal)
                    .catch(error => { if (!controller.signal.aborted)
                    console.warn('[EmbeddedModels] Visão indisponível:', (0, agent_failure_1.safeAgentFailure)(error)); })
                    .finally(() => {
                    this.visionControllers.delete(controller);
                    if (this.visionWarmup === controller)
                        this.visionWarmup = undefined;
                });
            }
            if (this.inactivityTimer) {
                clearTimeout(this.inactivityTimer);
                this.inactivityTimer = null;
            }
        }
        else {
            if (!this.isTaskActive)
                this.releaseIdleVision();
            this.touchActivity();
        }
    }
    /**
     * Marca o início de uma tarefa do agente, impedindo que o modelo seja descarregado
     * por inatividade enquanto o plano/passos estiverem em andamento.
     */
    pinActiveTask() {
        if (this.releasing)
            throw new Error('Embedded models are releasing');
        if (this.activeTaskLeases.size >= MAX_ACTIVE_MODEL_TASKS)
            throw new Error('Embedded model task capacity reached');
        const lease = Symbol('embedded-model-task');
        this.activeTaskLeases.add(lease);
        if (this.inactivityTimer) {
            clearTimeout(this.inactivityTimer);
            this.inactivityTimer = null;
        }
        return lease;
    }
    /**
     * Marca o fim de uma tarefa do agente, liberando o timer de inatividade (cooldown de 60s).
     */
    unpinActiveTask(lease) {
        // Only the acquiring call can retire its pin. Duplicate, stale or foreign
        // cleanup cannot release a later task or another profile's model usage.
        if (!this.activeTaskLeases.delete(lease) || this.isTaskActive)
            return;
        if (!this.isChatOpen)
            this.releaseIdleVision();
        this.touchActivity();
    }
    cancelVisionWork() {
        for (const controller of this.visionControllers)
            controller.abort();
        // A retired finalizer cannot clear a subsequent panel's warmup.
        this.visionWarmup = undefined;
    }
    releaseIdleVision() {
        this.cancelVisionWork();
        // A load already dispatched to the native serial queue must settle before
        // this unload. Cancelled metadata waits cannot dispatch any later load.
        void this.getSidecar?.()?.unloadModel('showui-2b').catch(() => undefined);
    }
    /**
     * Reseta e reinicia o timer de inatividade (60s).
     * Descarrega o modelo automaticamente caso fique ocioso fora de uma tarefa ativa e com chat fechado.
     */
    touchActivity() {
        if (this.releasing)
            return;
        if (this.inactivityTimer) {
            clearTimeout(this.inactivityTimer);
            this.inactivityTimer = null;
        }
        if (this.isTaskActive || this.isChatOpen) {
            // Tarefa em andamento ou painel de chat aberto: mantém modelo na memória
            return;
        }
        this.inactivityTimer = setTimeout(() => {
            if (this.isTaskActive || this.isChatOpen) {
                console.log('[EmbeddedModels] 🛑 Inatividade atingida, mas chat/tarefa ativa. Mantendo modelo na RAM.');
                return;
            }
            console.log('[EmbeddedModels] ⏱️ 60s de inatividade atingidos. Descarregando modelo da RAM.');
            this.unload().catch((err) => console.warn('[EmbeddedModels] Erro ao descarregar por inatividade:', (0, agent_failure_1.safeAgentFailure)(err)));
        }, this.INACTIVITY_UNLOAD_MS);
    }
    /**
     * Retorna se a interface de chat está atualmente marcada como aberta.
     */
    isChatActive() {
        return this.isChatOpen;
    }
    /**
     * Descarrega o modelo, contexto e sessão da memória RAM/VRAM.
     * Se o chat estiver aberto e force for false, o descarregamento é ignorado.
     */
    async unload(force = false) {
        if (this.releasePromise)
            return this.releasePromise;
        if ((this.isChatOpen || this.isTaskActive) && !force) {
            console.log('[EmbeddedModels] 🛑 Descarregamento ignorado: chat ou tarefa do agente está ativo.');
            return;
        }
        this.releasing = true;
        this.reasoningPreparation?.abort();
        this.cancelVisionWork();
        this.lifecycleRevision++;
        this.initializationFlight = undefined;
        if (this.inactivityTimer) {
            clearTimeout(this.inactivityTimer);
            this.inactivityTimer = null;
        }
        this.releasePromise = Promise.resolve().then(async () => {
            for (const controller of this.inferenceControllers)
                controller.abort();
            const sidecar = this.getSidecar?.();
            const results = await Promise.allSettled([
                sidecar?.unloadModel('qwen2.5-0.5b'), sidecar?.unloadModel('showui-2b'),
            ].filter((promise) => Boolean(promise)));
            this.reasoningLoaded = false;
            this.isInitialized = false;
            if (results.some(result => result.status === 'rejected'))
                throw new Error('Embedded model release is unconfirmed');
            console.log('[EmbeddedModels] 🧹 Modelo embarcado descarregado com sucesso da memória.');
        }).finally(() => { this.releasing = false; this.releasePromise = undefined; });
        return this.releasePromise;
    }
    /**
     * Diretório padrão de modelos. Usa o userData do Electron quando disponível;
     * caso contrário (ex.: testes fora do Electron) cai para os diretórios padrão do sistema.
     */
    get isReady() {
        return this.isInitialized && !this.releasing;
    }
    /**
     * Garante que o modelo esteja carregado na memória.
     * Se já estiver inicializado, retorna imediatamente true.
     */
    async ensureReady(options = {}) {
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (this.releasing)
            return false;
        if (this.isInitialized && this.reasoningLoaded) {
            this.touchActivity();
            return true;
        }
        if (this.readinessRequests >= MAX_ACTIVE_MODEL_TASKS)
            throw new Error('Embedded readiness queue is full');
        this.readinessRequests++;
        try {
            for (;;) {
                if (options.signal?.aborted)
                    throw (0, model_abort_1.modelAbortError)(options.signal);
                if (this.releasing)
                    return false;
                if (this.isInitialized && this.reasoningLoaded) {
                    this.touchActivity();
                    return true;
                }
                let flight = this.initializationFlight;
                if (flight?.controller.signal.aborted) {
                    // A new caller only observes this old settlement fence. It must not
                    // join or restart a native load whose cancellation is still pending.
                    await (0, model_abort_1.awaitModelPreparation)(flight.promise, options.signal);
                    continue;
                }
                if (!flight) {
                    const controller = new AbortController();
                    this.reasoningPreparation = controller;
                    const created = { controller, waiters: new Set(), promise: Promise.resolve(false) };
                    created.promise = this.initializeReasoning(controller).finally(() => {
                        if (this.initializationFlight === created)
                            this.initializationFlight = undefined;
                    });
                    this.initializationFlight = created;
                    flight = created;
                }
                const ready = await this.joinReasoningPreparation(flight, options.signal);
                if (options.signal?.aborted)
                    throw (0, model_abort_1.modelAbortError)(options.signal);
                return ready;
            }
        }
        finally {
            this.readinessRequests--;
        }
    }
    getIsInitialized() { return this.isInitialized && !this.releasing; }
    /** Every caller, including startup without a signal, owns its own wait. */
    async initialize(options = {}) { return this.ensureReady(options); }
    joinReasoningPreparation(flight, signal) {
        const token = Symbol('reasoning-readiness');
        flight.waiters.add(token);
        return new Promise((resolve, reject) => {
            let callerSignal = signal;
            signal = undefined;
            let finished = false, cancelled;
            const cleanup = () => { callerSignal?.removeEventListener('abort', abort); callerSignal = undefined; };
            const finish = (value, error) => {
                if (finished)
                    return;
                finished = true;
                flight.waiters.delete(token);
                cleanup();
                if (cancelled)
                    reject(cancelled);
                else if (error !== undefined)
                    reject(error);
                else
                    resolve(value);
            };
            const abort = () => {
                if (finished || cancelled)
                    return;
                cancelled = (0, model_abort_1.modelAbortError)(callerSignal);
                cleanup();
                flight.waiters.delete(token);
                if (flight.waiters.size === 0) {
                    // Keep the final caller pending until native cancellation/terminal
                    // reconciliation settles. No caller reason is retained or reflected.
                    flight.controller.abort();
                }
                else {
                    finished = true;
                    reject(cancelled);
                }
            };
            callerSignal?.addEventListener('abort', abort, { once: true });
            void flight.promise.then(value => finish(value), error => finish(false, error));
            if (callerSignal?.aborted)
                abort();
        });
    }
    async initializeReasoning(controller) {
        const revision = this.lifecycleRevision;
        const current = () => !controller.signal.aborted && !this.releasing && this.lifecycleRevision === revision;
        try {
            console.log((0, i18n_1.t)('embedded.initializing'));
            const reasoning = exports.DEFAULT_EMBEDDED_MODELS['qwen2.5-0.5b'];
            const status = await this.getVerifiedModelStatus(reasoning.id, true, controller.signal);
            if (!current())
                return false;
            if (status !== 'installed') {
                console.warn(`[EmbeddedModels] Modelo Qwen2.5 ainda não está instalado. ` +
                    'Baixe Qwen2.5 pelo painel de modelos para habilitar a inferência local.');
                this.isInitialized = false;
                return false;
            }
            const sidecar = this.getSidecar?.();
            if (!sidecar || sidecar.status.state !== 'ready') {
                console.warn('[EmbeddedModels] Sidecar Rust indisponível; inferência local aguarda sua prontidão.');
                this.isInitialized = false;
                return false;
            }
            await sidecar.loadModel(reasoning.id, { signal: controller.signal });
            if (!current())
                return false;
            this.reasoningLoaded = true;
            this.isInitialized = true;
            this.touchActivity();
            console.log(`[EmbeddedModels] Modelo carregado pelo sidecar Rust: ${reasoning.modelFilename}`);
            return true;
        }
        catch (error) {
            if (current()) {
                console.error('[EmbeddedModels] Falha ao inicializar modelos:', (0, agent_failure_1.safeAgentFailure)(error));
                this.isInitialized = false;
            }
            return false;
        }
        finally {
            if (this.reasoningPreparation === controller)
                this.reasoningPreparation = undefined;
        }
    }
    async ensureVisionReady(signal) {
        const revision = this.lifecycleRevision;
        const current = () => {
            if (signal?.aborted)
                throw (0, model_abort_1.modelAbortError)(signal);
            if (this.releasing || revision !== this.lifecycleRevision)
                throw new Error('Embedded model lifecycle changed');
        };
        current();
        const visual = exports.DEFAULT_EMBEDDED_MODELS['showui-2b'];
        const status = await this.getVerifiedModelStatus(visual.id, true, signal);
        current();
        if (status !== 'installed')
            throw new Error(`Artefatos ShowUI estão ${status} ou não foram verificados.`);
        const sidecar = this.getSidecar?.();
        if (!sidecar || sidecar.status.state !== 'ready')
            throw new Error('Sidecar Rust indisponível.');
        await sidecar.loadModel('showui-2b', { signal });
        current();
    }
    /** Verifica se um modelo do catálogo está baixado e completo. */
    isModelInstalled(config) {
        return this.getModelStatus(config.id) === 'installed';
    }
    getModelStatus(modelId) {
        if (!exports.DEFAULT_EMBEDDED_MODELS[modelId])
            return 'missing';
        return this.modelStatuses.get(modelId) ?? 'missing';
    }
    async getVerifiedModelStatus(modelId, waitForVerification = false, signal) {
        const check = () => { if (signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(signal); };
        check();
        if (!exports.DEFAULT_EMBEDDED_MODELS[modelId])
            return 'missing';
        let sidecar = this.getSidecar?.();
        if (!sidecar)
            return this.getModelStatus(modelId);
        if (sidecar.status.state !== 'ready') {
            if (!waitForVerification || ['error', 'stopped', 'stopping'].includes(sidecar.status.state)) {
                return this.getModelStatus(modelId);
            }
            for (let attempt = 0; attempt < 120 && sidecar.status.state !== 'ready'; attempt += 1) {
                if (['error', 'stopped', 'stopping'].includes(sidecar.status.state)) {
                    return this.getModelStatus(modelId);
                }
                await (0, model_abort_1.modelPreparationDelay)(250, signal);
                check();
                sidecar = this.getSidecar?.();
                if (!sidecar)
                    return this.getModelStatus(modelId);
            }
            if (sidecar.status.state !== 'ready')
                return this.getModelStatus(modelId);
        }
        check();
        let result = await (0, model_abort_1.awaitModelPreparation)(sidecar.getModelDownloadStatus(modelId), signal);
        const verificationPolls = Math.ceil(MODEL_VERIFICATION_MAX_WAIT_MS / MODEL_VERIFICATION_POLL_MS);
        for (let attempt = 0; waitForVerification && result.status === 'verifying' && attempt < verificationPolls; attempt += 1) {
            await (0, model_abort_1.modelPreparationDelay)(MODEL_VERIFICATION_POLL_MS, signal);
            check();
            result = await (0, model_abort_1.awaitModelPreparation)(sidecar.getModelDownloadStatus(modelId), signal);
        }
        check();
        const status = result.status === 'unavailable' ? 'missing' : result.status;
        this.modelStatuses.set(modelId, status);
        if (status === 'downloading') {
            this.notifyProgress({
                modelId,
                file: result.file?.includes('mmproj') ? 'mmproj' : 'model',
                downloadedBytes: result.received,
                totalBytes: result.total,
                percentage: result.total > 0 ? Math.min(99, Math.floor(result.received / result.total * 100)) : 0,
                status: 'downloading',
            });
        }
        return status;
    }
    /** Downloads are streamed, verified and activated by the Rust sidecar. */
    async downloadModel(config) {
        const sidecar = this.getSidecar?.();
        if (!sidecar || sidecar.status.state !== 'ready')
            return false;
        const modelId = config.id;
        try {
            await sidecar.startModelDownload(modelId);
            this.modelStatuses.set(config.id, 'downloading');
            for (;;) {
                const status = await sidecar.getModelDownloadStatus(modelId);
                const file = status.file?.includes('mmproj') ? 'mmproj' : 'model';
                const percentage = status.total > 0 ? Math.min(99, Math.floor(status.received / status.total * 100)) : 0;
                this.notifyProgress({
                    modelId: config.id,
                    file,
                    downloadedBytes: status.received,
                    totalBytes: status.total,
                    percentage: status.status === 'installed' ? 100 : percentage,
                    status: status.status === 'error' ? 'error' : status.status === 'installed' ? 'completed' : 'downloading',
                    error: status.error ? (0, agent_failure_1.agentFailureMessage)(status.error) : undefined,
                });
                if (status.status === 'installed') {
                    this.modelStatuses.set(config.id, 'installed');
                    return true;
                }
                if (status.status === 'error' || status.status === 'missing' || status.status === 'partial' || status.status === 'unavailable') {
                    this.modelStatuses.set(config.id, status.status === 'missing' || status.status === 'partial' ? status.status : 'error');
                    this.notifyProgress({ modelId: config.id, file, downloadedBytes: status.received, totalBytes: status.total,
                        percentage, status: status.status === 'partial' ? 'idle' : 'error', error: status.error ? (0, agent_failure_1.agentFailureMessage)(status.error) : undefined });
                    return false;
                }
                await new Promise(resolve => setTimeout(resolve, 350));
            }
        }
        catch (error) {
            console.error('[EmbeddedModels] Erro no download gerenciado pelo sidecar:', (0, agent_failure_1.safeAgentFailure)(error));
            this.modelStatuses.set(config.id, 'error');
            this.notifyProgress({ modelId: config.id, file: 'model', downloadedBytes: 0, totalBytes: 0, percentage: 0, status: 'error', error: (0, agent_failure_1.agentFailureMessage)(error) });
            return false;
        }
    }
    async cancelDownload(modelId) {
        if (!exports.DEFAULT_EMBEDDED_MODELS[modelId])
            throw new Error(`Unknown model: ${modelId}`);
        const sidecar = this.getSidecar?.();
        if (!sidecar || sidecar.status.state !== 'ready')
            throw new Error('Rust sidecar is not ready');
        const result = await sidecar.cancelModelDownload(modelId);
        this.modelStatuses.set(modelId, result.status === 'unavailable' ? 'missing' : result.status);
        for (let attempt = 0; attempt < 40 && result.status === 'downloading'; attempt += 1) {
            await new Promise(resolve => setTimeout(resolve, 250));
            const settled = await sidecar.getModelDownloadStatus(modelId);
            this.modelStatuses.set(modelId, settled.status === 'unavailable' ? 'missing' : settled.status);
            if (settled.status !== 'downloading')
                return;
        }
    }
    /**
     * Gera texto usando o modelo embarcado via `session.prompt`.
     */
    async generate(request) {
        if (request.images?.length)
            return this.analyzeImage(request.images[0], request.prompt, request.model, { signal: request.signal });
        return this.runReasoning([{ role: 'user', content: request.prompt }], request);
    }
    async runReasoning(messages, request) {
        const callerSignal = request.signal;
        if (callerSignal?.aborted)
            throw (0, model_abort_1.modelAbortError)(callerSignal);
        if (this.releasing)
            throw new Error('Embedded models are releasing');
        if (!this.isInitialized || !this.reasoningLoaded)
            throw new Error((0, i18n_1.t)('embedded.models_not_initialized'));
        if (this.reasoningRequests >= MAX_REASONING_REQUESTS)
            throw new Error('Embedded reasoning queue is full');
        // Snapshot only the bounded native ModelChat fields before retaining a queue
        // entry. Mutation by another host caller cannot replace queued evidence.
        let snapshot;
        try {
            if (!messages.length || messages.length > 24 || messages.some(message => !['user', 'assistant', 'system'].includes(message.role) || typeof message.content !== 'string') ||
                messages.reduce((bytes, message) => bytes + Buffer.byteLength(message.content, 'utf8'), 0) > 512 * 1024)
                throw new Error();
            const encoded = request.schema === undefined ? undefined : JSON.stringify(request.schema);
            if (encoded !== undefined && Buffer.byteLength(encoded, 'utf8') > 16 * 1024)
                throw new Error();
            const max_tokens = Number(request.options?.max_tokens ?? 512), temperature = Number(request.options?.temperature ?? 0);
            if (!Number.isInteger(max_tokens) || max_tokens < 1 || max_tokens > 4096 || !Number.isFinite(temperature) || temperature < 0 || temperature > 2 ||
                request.format !== undefined && request.format !== 'json')
                throw new Error();
            snapshot = { messages: messages.map(message => ({ role: message.role, content: message.content })),
                ...(encoded === undefined ? {} : { schema: JSON.parse(encoded) }), ...(request.format ? { format: request.format } : {}), max_tokens, temperature };
        }
        catch {
            throw new Error('Embedded reasoning input exceeds the native bounded contract');
        }
        this.reasoningRequests++;
        const controller = new AbortController();
        const forwardAbort = () => controller.abort(callerSignal?.reason);
        callerSignal?.addEventListener('abort', forwardAbort, { once: true });
        this.inferenceControllers.add(controller);
        let dispatched = false;
        const run = this.inferenceQueue.then(async () => {
            if (controller.signal.aborted || this.releasing || !snapshot)
                throw (0, model_abort_1.modelAbortError)(controller.signal);
            const payload = snapshot;
            snapshot = undefined; // The dispatched call now owns the bounded payload.
            dispatched = true;
            this.touchActivity();
            const sidecar = this.getSidecar?.();
            if (!sidecar)
                throw new Error('Rust sidecar is unavailable');
            return { response: await sidecar.chatWithModel(payload.messages, {
                    ...(payload.format ? { format: payload.format } : {}),
                    ...(payload.schema ? { schema: payload.schema } : {}),
                    max_tokens: payload.max_tokens, temperature: payload.temperature, signal: controller.signal,
                }) };
        });
        // The serialization barrier must not retain the preceding model response.
        this.inferenceQueue = run.then(() => undefined, () => undefined);
        const release = () => { snapshot = undefined; this.reasoningRequests--; this.inferenceControllers.delete(controller); };
        void run.then(release, release);
        // A queued abort can settle now: the pre-dispatch check guarantees no RPC.
        // An in-flight abort settles only when the SDK reconciles the local request.
        return new Promise((resolve, reject) => {
            const cleanup = () => { controller.signal.removeEventListener('abort', abortQueued); callerSignal?.removeEventListener('abort', forwardAbort); };
            const abortQueued = () => {
                if (!dispatched) {
                    snapshot = undefined; // Retire evidence now, even while an earlier RPC is pending.
                    cleanup();
                    reject((0, model_abort_1.modelAbortError)(controller.signal));
                }
            };
            controller.signal.addEventListener('abort', abortQueued, { once: true });
            void run.then(value => { cleanup(); if (controller.signal.aborted)
                reject((0, model_abort_1.modelAbortError)(controller.signal));
            else
                resolve(value); }, error => { cleanup(); reject(error); });
            if (callerSignal?.aborted)
                controller.abort(callerSignal.reason);
        });
    }
    async chat(request) {
        return this.runReasoning(request.messages, request);
    }
    async analyzeImage(base64Png, prompt, model, options = {}) {
        if (options.signal?.aborted)
            throw (0, model_abort_1.modelAbortError)(options.signal);
        if (this.releasing)
            throw new Error('Embedded models are releasing');
        if (!this.isChatOpen && !this.isTaskActive)
            throw new Error('Abra o painel do agente para usar ShowUI.');
        // Bound retained caller images before any metadata/load wait, using the
        // native VisionAnalyze limits. Strings are immutable across these awaits.
        if (typeof base64Png !== 'string' || !base64Png.length || base64Png.length > 7 * 1024 * 1024 || Buffer.byteLength(base64Png, 'utf8') > 7 * 1024 * 1024 ||
            typeof prompt !== 'string' || !prompt.trim() || Buffer.byteLength(prompt, 'utf8') > 16 * 1024) {
            throw new Error('Embedded vision input exceeds the native bounded contract');
        }
        if (this.visionRequests >= MAX_VISION_REQUESTS)
            throw new Error('Embedded vision queue is full');
        this.visionRequests++;
        const controller = new AbortController();
        const abort = () => controller.abort(options.signal?.reason);
        options.signal?.addEventListener('abort', abort, { once: true });
        this.inferenceControllers.add(controller);
        this.visionControllers.add(controller);
        try {
            if (options.signal?.aborted)
                controller.abort(options.signal.reason);
            await this.ensureVisionReady(controller.signal);
            if (controller.signal.aborted)
                throw (0, model_abort_1.modelAbortError)(controller.signal);
            this.touchActivity();
            const sidecar = this.getSidecar?.();
            if (!sidecar)
                throw new Error('Rust sidecar indisponível para inferência visual.');
            const mode = model === 'showui-2b:grounding' ? 'grounding' : 'answer';
            const response = await sidecar.analyzeWithVision(base64Png, prompt, mode, { signal: controller.signal });
            if (controller.signal.aborted)
                throw (0, model_abort_1.modelAbortError)(controller.signal);
            console.log('[EmbeddedModels] ShowUI: inferência multimodal local concluída com screenshot.');
            return { response };
        }
        finally {
            this.visionRequests--;
            options.signal?.removeEventListener('abort', abort);
            this.inferenceControllers.delete(controller);
            this.visionControllers.delete(controller);
        }
    }
    /**
     * Inspeciona uma screenshot do viewport e localiza coordenadas de elementos UI
     * no padrão nativo do ShowUI: [ymin, xmin, ymax, xmax] normalizados de 0 a 1000.
     */
    async inspectScreen(base64Png, query, viewport) {
        console.log('[EmbeddedModels] Inspecionando tela com modelo visual ShowUI.');
        const systemPrompt = `Você é o visual scout do navegador. Analise a tela e localize os elementos correspondentes à consulta: "${query}".
Para cada elemento interativo correspondente, retorne no formato:
{"label": "<nome ou texto do elemento>", "box_2d": [ymin, xmin, ymax, xmax]}
As coordenadas devem estar na escala 0 a 1000.`;
        const result = await this.analyzeImage(base64Png, systemPrompt);
        const elements = parseQwenBoundingBoxes(result.response, viewport);
        return {
            raw: result.response,
            elements,
            viewport,
        };
    }
    /**
     * Produces auxiliary visual evidence with ShowUI. This report is not an
     * authoritative effect or task-completion assessment.
     */
    async inspectActionOutcome(options) {
        const res = await this.analyzeImage(options.screenshotBase64, `Describe only what is visibly present in this screenshot in relation to the expected effect. Previous action: ${options.previousAction ?? ''}. Expected effect: ${options.expectedOutcome}. Return JSON {"observation":string,"pageChanged":boolean}. This is auxiliary evidence; do not claim that the action or task succeeded.`);
        const match = res.response.match(/\{[\s\S]*\}/);
        if (!match)
            throw new Error('Evidência visual inconclusiva: ShowUI não retornou JSON.');
        const parsed = JSON.parse(match[0]);
        if (typeof parsed.observation !== 'string')
            throw new Error('Evidência visual inválida.');
        return {
            observation: parsed.observation,
            ...(typeof parsed.pageChanged === 'boolean' ? { modelMarkedPageChanged: parsed.pageChanged } : {})
        };
    }
    /**
     * Lista os modelos disponíveis no provider embarcado.
     */
    async listModels() {
        const installed = await Promise.all(Object.values(exports.DEFAULT_EMBEDDED_MODELS).map(async (model) => await this.getVerifiedModelStatus(model.id) === 'installed' ? model.modelFilename.replace(/\.gguf$/i, '') : null));
        return installed.filter((model) => model !== null);
    }
}
exports.EmbeddedModels = EmbeddedModels;
/**
 * Converte coordenadas normalizadas [ymin, xmin, ymax, xmax] (0-1000)
 * para coordenadas de pixel reais no viewport.
 */
function parseQwenBoundingBoxes(rawText, viewport) {
    const elements = [];
    let nextId = 1;
    // Regex para capturar padrões JSON {"label": "...", "box_2d": [ymin, xmin, ymax, xmax]}
    const jsonRegex = /\{[\s\S]*?"box_2d"\s*:\s*\[\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\][\s\S]*?\}/g;
    let match;
    while ((match = jsonRegex.exec(rawText)) !== null) {
        try {
            const parsed = JSON.parse(match[0]);
            if (Array.isArray(parsed.box_2d) && parsed.box_2d.length === 4) {
                const [ymin, xmin, ymax, xmax] = parsed.box_2d;
                const x = Math.round((xmin / 1000) * viewport.width);
                const y = Math.round((ymin / 1000) * viewport.height);
                const w = Math.max(1, Math.round(((xmax - xmin) / 1000) * viewport.width));
                const h = Math.max(1, Math.round(((ymax - ymin) / 1000) * viewport.height));
                elements.push({
                    id: nextId++,
                    label: parsed.label || 'interactive-element',
                    box2d: [ymin, xmin, ymax, xmax],
                    pixelRect: { x, y, width: w, height: h },
                    center: { x: Math.round(x + w / 2), y: Math.round(y + h / 2) },
                });
            }
        }
        catch {
            // Ignora JSON mal formatado
        }
    }
    // Fallback: busca padrão nativo Qwen tokens <|box_start|>(ymin,xmin,ymax,xmax)<|box_end|>
    if (elements.length === 0) {
        const tokenRegex = /(?:<\|box_start\|>|\(|\[)\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:<\|box_end\|>|\)|\])/g;
        let tMatch;
        while ((tMatch = tokenRegex.exec(rawText)) !== null) {
            const ymin = parseInt(tMatch[1], 10);
            const xmin = parseInt(tMatch[2], 10);
            const ymax = parseInt(tMatch[3], 10);
            const xmax = parseInt(tMatch[4], 10);
            const x = Math.round((xmin / 1000) * viewport.width);
            const y = Math.round((ymin / 1000) * viewport.height);
            const w = Math.max(1, Math.round(((xmax - xmin) / 1000) * viewport.width));
            const h = Math.max(1, Math.round(((ymax - ymin) / 1000) * viewport.height));
            elements.push({
                id: nextId++,
                label: `element-${nextId - 1}`,
                box2d: [ymin, xmin, ymax, xmax],
                pixelRect: { x, y, width: w, height: h },
                center: { x: Math.round(x + w / 2), y: Math.round(y + h / 2) },
            });
        }
    }
    return elements;
}
exports.default = EmbeddedModels;
//# sourceMappingURL=embedded_models.js.map