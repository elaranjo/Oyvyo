import { agentFailureMessage, safeAgentFailure } from '../security/agent_failure';
import { awaitModelPreparation, modelAbortError, modelPreparationDelay } from './model_abort';
/**
 * Módulo para gerenciar modelos de IA embarcados no navegador.
 *
 * Mantém catálogo/download/verificação dos pesos no adaptador da UI; toda
 * inferência GGUF e ciclo de vida llama.cpp pertencem ao sidecar Rust.
 */

import { t } from '../i18n/i18n';
import type { RustSidecarClient } from '../core/rust_sidecar_client';
import type {
  ModelChatRequest,
  ModelClient,
  ModelGenerateRequest,
  ModelResult,
} from './model_client';

const MODEL_VERIFICATION_POLL_MS = 250;
const MAX_VISION_REQUESTS = 4; // defensive retention cap across preparation and native inference
const MAX_REASONING_REQUESTS = 8; // defensive retention cap, not a measured performance budget
const MAX_ACTIVE_MODEL_TASKS = 32;
// ShowUI validates a 1.1 GB model plus a 1.3 GB projector. Hashing both can
// take longer than the old 30-second wait on slower or busy disks.
const MODEL_VERIFICATION_MAX_WAIT_MS = 5 * 60_000;

export interface EmbeddedModelConfig {
  id: string;
  name: string;
  description: string;
  isMultimodal?: boolean;
  modelUrl: string;
  modelFilename: string;
  modelRevision: string;
  modelSha256: string;
  modelSizeApproxBytes: number;
  license: string;
  mmprojUrl?: string;
  mmprojFilename?: string;
  mmprojRevision?: string;
  mmprojSha256?: string;
  mmprojSizeApproxBytes?: number;
}

export interface VisualEvidenceReport {
  observation: string;
  modelMarkedPageChanged?: boolean;
}

export interface ModelDownloadProgress {
  modelId: string;
  file: 'model' | 'mmproj';
  downloadedBytes: number;
  totalBytes: number;
  percentage: number;
  status: 'idle' | 'downloading' | 'completed' | 'error';
  error?: string;
}

export interface ScreenInspectionElement {
  id: number;
  label: string;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] 0-1000
  pixelRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  center: {
    x: number;
    y: number;
  };
}

export interface ScreenInspectionResult {
  raw: string;
  elements: ScreenInspectionElement[];
  viewport: {
    width: number;
    height: number;
  };
}

export const DEFAULT_EMBEDDED_MODELS: Record<string, EmbeddedModelConfig> = {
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

interface ReasoningPreparation {
  controller: AbortController;
  promise: Promise<boolean>;
  waiters: Set<symbol>;
}

export interface EmbeddedModelOptions {
  /** Diretório onde os modelos `.gguf` são procurados. Default: userData/models. */
  modelsDir?: string;
  getSidecar?: () => RustSidecarClient | null;
  onDownloadProgress?: (progress: ModelDownloadProgress) => void;
}

/**
 * Gerencia modelos de IA embarcados no navegador.
 */
export class EmbeddedModels implements ModelClient {
  private isInitialized = false;
  private reasoningLoaded = false;
  // A dispatched load may have succeeded even when its caller was cancelled.
  // Keep that uncertainty until the native unload itself is acknowledged.
  private readonly reasoningLoadOwners = new Set<object | symbol>();
  private readonly visionLoadOwners = new Set<object | symbol>();
  private readonly modelOwnerClients = new Map<object | symbol, RustSidecarClient>();
  private reasoningLoadOwner?: object | symbol;
  private visionLoadOwner?: object | symbol;
  private visionLoadRevision = 0;
  private readonly visionLoadRevisions = new Map<object | symbol, number>();
  private reasoningPreparation?: AbortController;
  private initializationFlight?: ReasoningPreparation;
  private readinessRequests = 0;
  private releasePromise?: Promise<void>;
  private releasing = false;
  private lifecycleRevision = 0;
  private inferenceQueue: Promise<unknown> = Promise.resolve();
  private reasoningRequests = 0;
  private visionRequests = 0;
  private inferenceControllers = new Set<AbortController>();
  private visionControllers = new Set<AbortController>();
  private readonly getSidecar?: EmbeddedModelOptions['getSidecar'];
  private activeModelConfig: EmbeddedModelConfig | null = null;
  private readonly modelStatuses = new Map<string, 'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error'>();
  private onDownloadProgress?: (progress: ModelDownloadProgress) => void;
  private lastProgress: Map<string, ModelDownloadProgress> = new Map();
  private inactivityTimer: NodeJS.Timeout | null = null;
  private readonly INACTIVITY_UNLOAD_MS = 60_000;

  private activeTaskLeases = new Set<symbol>();
  private get isTaskActive(): boolean { return this.activeTaskLeases.size > 0; }
  private isChatOpen = false;

  constructor(options: EmbeddedModelOptions) {
    // Kept for test/caller compatibility. Rust resolves the app-managed model directory.
    void options.modelsDir;
    this.onDownloadProgress = options.onDownloadProgress;
    this.getSidecar = options.getSidecar;
  }

  public setOnDownloadProgress(callback?: (progress: ModelDownloadProgress) => void): void {
    this.onDownloadProgress = callback;
  }

  public getLastProgress(modelId: string): ModelDownloadProgress | undefined {
    return this.lastProgress.get(modelId);
  }

  private notifyProgress(payload: ModelDownloadProgress): void {
    this.lastProgress.set(payload.modelId, payload);
    this.onDownloadProgress?.(payload);
  }

  /**
   * Notifica se a interface de chat do agente está aberta.
   * Mantém capacidades já carregadas; visão é preparada somente por pedido de imagem.
   */
  public setChatOpen(open: boolean): void {
    this.isChatOpen = open;
    if (open) {
      // Opening a text panel is not a request for visual inference. A cold
      // ShowUI load occupies the native serial actor and can time out routing
      // and metadata calls for an unrelated text request. Load on image demand.
      if (this.inactivityTimer) {
        clearTimeout(this.inactivityTimer);
        this.inactivityTimer = null;
      }
    } else {
      if (!this.isTaskActive) this.releaseIdleVision();
      this.touchActivity();
    }
  }

  /**
   * Marca o início de uma tarefa do agente, impedindo que o modelo seja descarregado
   * por inatividade enquanto o plano/passos estiverem em andamento.
   */
  public pinActiveTask(): symbol {
    if (this.releasing) throw new Error('Embedded models are releasing');
    if (this.activeTaskLeases.size >= MAX_ACTIVE_MODEL_TASKS) throw new Error('Embedded model task capacity reached');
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
  public unpinActiveTask(lease: symbol): void {
    // Only the acquiring call can retire its pin. Duplicate, stale or foreign
    // cleanup cannot release a later task or another profile's model usage.
    if (!this.activeTaskLeases.delete(lease) || this.isTaskActive) return;
    if (!this.isChatOpen) this.releaseIdleVision();
    this.touchActivity();
  }

  private cancelVisionWork(): void {
    for (const controller of this.visionControllers) controller.abort();
  }

  private modelOwner(sidecar: RustSidecarClient): object | symbol {
    // Test doubles predating process tokens are scoped to their client object.
    // A real client without a live child cannot match its earlier symbol.
    return sidecar.modelLifecycleIdentity ?? sidecar;
  }

  private reasoningIsCurrent(): boolean {
    const sidecar = this.getSidecar?.();
    return Boolean(this.reasoningLoaded && sidecar?.status.state === 'ready' && this.reasoningLoadOwner === this.modelOwner(sidecar));
  }

  private reconcileConfirmedModelRetirements(): void {
    for (const [owner, client] of this.modelOwnerClients) {
      if (typeof owner !== 'symbol' || !client.hasConfirmedModelRetirement?.(owner)) continue;
      this.reasoningLoadOwners.delete(owner); this.visionLoadOwners.delete(owner); this.visionLoadRevisions.delete(owner);
      if (this.reasoningLoadOwner === owner) this.reasoningLoadOwner = undefined;
      if (this.visionLoadOwner === owner) this.visionLoadOwner = undefined;
      this.modelOwnerClients.delete(owner);
    }
  }

  private forgetModelOwnerIfReleased(owner: object | symbol): void {
    if (!this.reasoningLoadOwners.has(owner) && !this.visionLoadOwners.has(owner)) this.modelOwnerClients.delete(owner);
  }

  private releaseIdleVision(): void {
    this.cancelVisionWork();
    // A load already dispatched to the native serial queue must settle before
    // this unload. Cancelled metadata waits cannot dispatch any later load.
    const sidecar = this.getSidecar?.();
    const owner = sidecar && this.modelOwner(sidecar);
    const revision = owner && this.visionLoadRevisions.get(owner);
    void sidecar?.unloadModel('showui-2b').then(() => {
      if (owner && revision !== undefined && revision === this.visionLoadRevisions.get(owner) && owner === this.modelOwner(sidecar)) {
        this.visionLoadOwners.delete(owner);
        this.visionLoadRevisions.delete(owner);
        if (owner === this.visionLoadOwner) this.visionLoadOwner = undefined;
        this.forgetModelOwnerIfReleased(owner);
      }
    }).catch(() => undefined);
  }

  /**
   * Reseta e reinicia o timer de inatividade (60s).
   * Descarrega o modelo automaticamente caso fique ocioso fora de uma tarefa ativa e com chat fechado.
   */
  public touchActivity(): void {
    if (this.releasing) return;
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
      this.unload().catch((err) => console.warn('[EmbeddedModels] Erro ao descarregar por inatividade:', safeAgentFailure(err)));
    }, this.INACTIVITY_UNLOAD_MS);
  }

  /**
   * Retorna se a interface de chat está atualmente marcada como aberta.
   */
  public isChatActive(): boolean {
    return this.isChatOpen;
  }

  /**
   * Descarrega o modelo, contexto e sessão da memória RAM/VRAM.
   * Se o chat estiver aberto e force for false, o descarregamento é ignorado.
   */
  public async unload(force = false): Promise<void> {
    if (this.releasePromise) return this.releasePromise;
    if ((this.isChatOpen || this.isTaskActive) && !force) {
      console.log('[EmbeddedModels] 🛑 Descarregamento ignorado: chat ou tarefa do agente está ativo.');
      return;
    }
    this.releasing = true;
    this.reasoningPreparation?.abort();
    this.cancelVisionWork();
    this.lifecycleRevision++;
    this.initializationFlight = undefined;
    if (this.inactivityTimer) { clearTimeout(this.inactivityTimer); this.inactivityTimer = null; }
    this.releasePromise = Promise.resolve().then(async () => {
      for (const controller of this.inferenceControllers) controller.abort();
      this.reconcileConfirmedModelRetirements();
      const sidecar = this.getSidecar?.();
      const owner = sidecar && this.modelOwner(sidecar);
      const results = sidecar ? await Promise.allSettled([
        Promise.resolve().then(() => sidecar.unloadModel('qwen2.5-0.5b')),
        Promise.resolve().then(() => sidecar.unloadModel('showui-2b')),
      ]) : [];
      this.reasoningLoaded = false; this.isInitialized = false;
      const sameOwner = sidecar && owner === this.modelOwner(sidecar);
      if (sameOwner && owner && results[0]?.status === 'fulfilled') { this.reasoningLoadOwners.delete(owner); if (owner === this.reasoningLoadOwner) this.reasoningLoadOwner = undefined; }
      if (sameOwner && owner && results[1]?.status === 'fulfilled') { this.visionLoadOwners.delete(owner); this.visionLoadRevisions.delete(owner); if (owner === this.visionLoadOwner) this.visionLoadOwner = undefined; }
      if (owner) this.forgetModelOwnerIfReleased(owner);
      if (this.reasoningLoadOwners.size || this.visionLoadOwners.size || results.some(result => result.status === 'rejected')) {
        throw new Error('Embedded model release is unconfirmed');
      }
      console.log('[EmbeddedModels] 🧹 Modelo embarcado descarregado com sucesso da memória.');
    }).finally(() => { this.releasing = false; this.releasePromise = undefined; });
    return this.releasePromise;
  }

  /**
   * Diretório padrão de modelos. Usa o userData do Electron quando disponível;
   * caso contrário (ex.: testes fora do Electron) cai para os diretórios padrão do sistema.
   */
  public get isReady(): boolean {
    return this.isInitialized && !this.releasing && this.reasoningIsCurrent();
  }

  /**
   * Garante que o modelo esteja carregado na memória.
   * Se já estiver inicializado, retorna imediatamente true.
   */
  public async ensureReady(options: { signal?: AbortSignal } = {}): Promise<boolean> {
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (this.releasing) return false;
    if (this.isInitialized && this.reasoningIsCurrent()) { this.touchActivity(); return true; }
    if (this.readinessRequests >= MAX_ACTIVE_MODEL_TASKS) throw new Error('Embedded readiness queue is full');
    this.readinessRequests++;
    try {
      for (;;) {
        if (options.signal?.aborted) throw modelAbortError(options.signal);
        if (this.releasing) return false;
        if (this.isInitialized && this.reasoningIsCurrent()) { this.touchActivity(); return true; }
        let flight = this.initializationFlight;
        if (flight?.controller.signal.aborted) {
          // A new caller only observes this old settlement fence. It must not
          // join or restart a native load whose cancellation is still pending.
          await awaitModelPreparation(flight.promise, options.signal);
          continue;
        }
        if (!flight) {
          const controller = new AbortController(); this.reasoningPreparation = controller;
          const created: ReasoningPreparation = { controller, waiters: new Set(), promise: Promise.resolve(false) };
          created.promise = this.initializeReasoning(controller).finally(() => {
            if (this.initializationFlight === created) this.initializationFlight = undefined;
          });
          this.initializationFlight = created; flight = created;
        }
        const ready = await this.joinReasoningPreparation(flight, options.signal);
        if (options.signal?.aborted) throw modelAbortError(options.signal);
        return ready;
      }
    } finally { this.readinessRequests--; }
  }

  public getIsInitialized(): boolean { return this.isReady; }

  /** Every caller, including startup without a signal, owns its own wait. */
  public async initialize(options: { signal?: AbortSignal } = {}): Promise<boolean> { return this.ensureReady(options); }

  private joinReasoningPreparation(flight: ReasoningPreparation, signal?: AbortSignal): Promise<boolean> {
    const token = Symbol('reasoning-readiness'); flight.waiters.add(token);
    return new Promise<boolean>((resolve, reject) => {
      let callerSignal = signal; signal = undefined;
      let finished = false, cancelled: DOMException | undefined;
      const cleanup = () => { callerSignal?.removeEventListener('abort', abort); callerSignal = undefined; };
      const finish = (value: boolean, error?: unknown) => {
        if (finished) return;
        finished = true; flight.waiters.delete(token); cleanup();
        if (cancelled) reject(cancelled); else if (error !== undefined) reject(error); else resolve(value);
      };
      const abort = () => {
        if (finished || cancelled) return;
        cancelled = modelAbortError(callerSignal); cleanup(); flight.waiters.delete(token);
        if (flight.waiters.size === 0) {
          // Keep the final caller pending until native cancellation/terminal
          // reconciliation settles. No caller reason is retained or reflected.
          flight.controller.abort();
        } else { finished = true; reject(cancelled); }
      };
      callerSignal?.addEventListener('abort', abort, { once: true });
      void flight.promise.then(value => finish(value), error => finish(false, error));
      if (callerSignal?.aborted) abort();
    });
  }

  private async initializeReasoning(controller: AbortController): Promise<boolean> {
    const revision = this.lifecycleRevision;
    const current = () => !controller.signal.aborted && !this.releasing && this.lifecycleRevision === revision;
    try {
      console.log(t('embedded.initializing'));

      const reasoning = DEFAULT_EMBEDDED_MODELS['qwen2.5-0.5b'];
      const status = await this.getVerifiedModelStatus(reasoning.id, true, controller.signal);
      if (!current()) return false;
      if (status !== 'installed') {
        console.warn(
          `[EmbeddedModels] Modelo Qwen2.5 ainda não está instalado. ` +
            'Baixe Qwen2.5 pelo painel de modelos para habilitar a inferência local.',
        );
        this.isInitialized = false;
        return false;
      }

      const sidecar = this.getSidecar?.();
      if (!sidecar || sidecar.status.state !== 'ready') {
        console.warn('[EmbeddedModels] Sidecar Rust indisponível; inferência local aguarda sua prontidão.');
        this.isInitialized = false;
        return false;
      }
      const owner = this.modelOwner(sidecar);
      this.reconcileConfirmedModelRetirements();
      if (!this.reasoningLoadOwners.has(owner) && this.reasoningLoadOwners.size >= MAX_ACTIVE_MODEL_TASKS) throw new Error('Unconfirmed reasoning model owner capacity reached');
      this.reasoningLoadOwners.add(owner);
      this.modelOwnerClients.set(owner, sidecar);
      this.reasoningLoadOwner = owner;
      await sidecar.loadModel(reasoning.id as 'qwen2.5-0.5b', { signal: controller.signal });
      if (!current() || this.getSidecar?.() !== sidecar || sidecar.status.state !== 'ready' || this.modelOwner(sidecar) !== owner) return false;
      this.reasoningLoaded = true;

      this.isInitialized = true;
      this.touchActivity();
      console.log(`[EmbeddedModels] Modelo carregado pelo sidecar Rust: ${reasoning.modelFilename}`);
      return true;
    } catch (error) {
      if (current()) { console.error('[EmbeddedModels] Falha ao inicializar modelos:', safeAgentFailure(error)); this.isInitialized = false; }
      return false;
    } finally { if (this.reasoningPreparation === controller) this.reasoningPreparation = undefined; }
  }

  private async ensureVisionReady(signal?: AbortSignal): Promise<void> {
    const revision = this.lifecycleRevision;
    const current = () => {
      if (signal?.aborted) throw modelAbortError(signal);
      if (this.releasing || revision !== this.lifecycleRevision) throw new Error('Embedded model lifecycle changed');
    };
    current();
    const visual = DEFAULT_EMBEDDED_MODELS['showui-2b'];
    const status = await this.getVerifiedModelStatus(visual.id, true, signal);
    current();
    if (status !== 'installed') throw new Error(`Artefatos ShowUI estão ${status} ou não foram verificados.`);
    const sidecar = this.getSidecar?.();
    if (!sidecar || sidecar.status.state !== 'ready') throw new Error('Sidecar Rust indisponível.');
    const owner = this.modelOwner(sidecar);
    this.reconcileConfirmedModelRetirements();
    if (!this.visionLoadOwners.has(owner) && this.visionLoadOwners.size >= MAX_ACTIVE_MODEL_TASKS) throw new Error('Unconfirmed vision model owner capacity reached');
    this.visionLoadOwners.add(owner);
    this.modelOwnerClients.set(owner, sidecar);
    this.visionLoadOwner = owner;
    this.visionLoadRevision++;
    this.visionLoadRevisions.set(owner, this.visionLoadRevision);
    await sidecar.loadModel('showui-2b', { signal });
    current();
    if (this.getSidecar?.() !== sidecar || sidecar.status.state !== 'ready' || this.modelOwner(sidecar) !== owner) throw new Error('Visual model process changed');
  }

  /** Verifica se um modelo do catálogo está baixado e completo. */
  public isModelInstalled(config: EmbeddedModelConfig): boolean {
    return this.getModelStatus(config.id) === 'installed';
  }

  public getModelStatus(modelId: string): 'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error' {
    if (!DEFAULT_EMBEDDED_MODELS[modelId]) return 'missing';
    return this.modelStatuses.get(modelId) ?? 'missing';
  }

  public async getVerifiedModelStatus(modelId: string, waitForVerification = false, signal?: AbortSignal): Promise<'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error'> {
    const check = () => { if (signal?.aborted) throw modelAbortError(signal); };
    check();
    if (!DEFAULT_EMBEDDED_MODELS[modelId]) return 'missing';
    let sidecar = this.getSidecar?.();
    if (!sidecar) return this.getModelStatus(modelId);
    if (sidecar.status.state !== 'ready') {
      if (!waitForVerification || ['error', 'stopped', 'stopping'].includes(sidecar.status.state)) {
        return this.getModelStatus(modelId);
      }
      for (let attempt = 0; attempt < 120 && sidecar.status.state !== 'ready'; attempt += 1) {
        if (['error', 'stopped', 'stopping'].includes(sidecar.status.state)) {
          return this.getModelStatus(modelId);
        }
        await modelPreparationDelay(250, signal);
        check();
        sidecar = this.getSidecar?.();
        if (!sidecar) return this.getModelStatus(modelId);
      }
      if (sidecar.status.state !== 'ready') return this.getModelStatus(modelId);
    }
    check();
    let result = await awaitModelPreparation(sidecar.getModelDownloadStatus(modelId as 'qwen2.5-0.5b' | 'showui-2b'), signal);
    const verificationPolls = Math.ceil(MODEL_VERIFICATION_MAX_WAIT_MS / MODEL_VERIFICATION_POLL_MS);
    for (let attempt = 0; waitForVerification && result.status === 'verifying' && attempt < verificationPolls; attempt += 1) {
      await modelPreparationDelay(MODEL_VERIFICATION_POLL_MS, signal);
      check();
      result = await awaitModelPreparation(sidecar.getModelDownloadStatus(modelId as 'qwen2.5-0.5b' | 'showui-2b'), signal);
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
  public async downloadModel(config: EmbeddedModelConfig): Promise<boolean> {
    const sidecar = this.getSidecar?.();
    if (!sidecar || sidecar.status.state !== 'ready') return false;
    const modelId = config.id as 'qwen2.5-0.5b' | 'showui-2b';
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
          error: status.error ? agentFailureMessage(status.error) : undefined,
        });
        if (status.status === 'installed') {
          this.modelStatuses.set(config.id, 'installed');
          return true;
        }
        if (status.status === 'error' || status.status === 'missing' || status.status === 'partial' || status.status === 'unavailable') {
          this.modelStatuses.set(config.id, status.status === 'missing' || status.status === 'partial' ? status.status : 'error');
          this.notifyProgress({ modelId: config.id, file, downloadedBytes: status.received, totalBytes: status.total,
            percentage, status: status.status === 'partial' ? 'idle' : 'error', error: status.error ? agentFailureMessage(status.error) : undefined });
          return false;
        }
        await new Promise(resolve => setTimeout(resolve, 350));
      }
    } catch (error) {
      console.error('[EmbeddedModels] Erro no download gerenciado pelo sidecar:', safeAgentFailure(error));
      this.modelStatuses.set(config.id, 'error');
      this.notifyProgress({ modelId: config.id, file: 'model', downloadedBytes: 0, totalBytes: 0, percentage: 0, status: 'error', error: agentFailureMessage(error) });
      return false;
    }
  }

  public async cancelDownload(modelId: string): Promise<void> {
    if (!DEFAULT_EMBEDDED_MODELS[modelId]) throw new Error(`Unknown model: ${modelId}`);
    const sidecar = this.getSidecar?.();
    if (!sidecar || sidecar.status.state !== 'ready') throw new Error('Rust sidecar is not ready');
    const result = await sidecar.cancelModelDownload(modelId as 'qwen2.5-0.5b' | 'showui-2b');
    this.modelStatuses.set(modelId, result.status === 'unavailable' ? 'missing' : result.status);
    for (let attempt = 0; attempt < 40 && result.status === 'downloading'; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 250));
      const settled = await sidecar.getModelDownloadStatus(modelId as 'qwen2.5-0.5b' | 'showui-2b');
      this.modelStatuses.set(modelId, settled.status === 'unavailable' ? 'missing' : settled.status);
      if (settled.status !== 'downloading') return;
    }
  }

  /**
   * Gera texto usando o modelo embarcado via `session.prompt`.
   */
  public async generate(request: ModelGenerateRequest): Promise<ModelResult> {
    if (request.images?.length) return this.analyzeImage(request.images[0], request.prompt, request.model, { signal: request.signal });
    return this.runReasoning([{ role: 'user', content: request.prompt }], request);
  }

  private async runReasoning(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    request: Pick<ModelGenerateRequest, 'format' | 'schema' | 'options' | 'signal'>,
  ): Promise<ModelResult> {
    const callerSignal = request.signal;
    if (callerSignal?.aborted) throw modelAbortError(callerSignal);
    if (this.releasing) throw new Error('Embedded models are releasing');
    if (!this.isInitialized || !this.reasoningIsCurrent()) throw new Error(t('embedded.models_not_initialized'));
    const submissionOwner = this.reasoningLoadOwner;
    if (this.reasoningRequests >= MAX_REASONING_REQUESTS) throw new Error('Embedded reasoning queue is full');
    // Snapshot only the bounded native ModelChat fields before retaining a queue
    // entry. Mutation by another host caller cannot replace queued evidence.
    let snapshot: { messages: typeof messages; schema?: Record<string, unknown>; format?: string; max_tokens: number; temperature: number } | undefined;
    try {
      if (!messages.length || messages.length > 24 || messages.some(message => !['user','assistant','system'].includes(message.role) || typeof message.content !== 'string') ||
          messages.reduce((bytes, message) => bytes + Buffer.byteLength(message.content, 'utf8'), 0) > 512 * 1024) throw new Error();
      const encoded = request.schema === undefined ? undefined : JSON.stringify(request.schema);
      if (encoded !== undefined && Buffer.byteLength(encoded, 'utf8') > 16 * 1024) throw new Error();
      const max_tokens = Number(request.options?.max_tokens ?? 512), temperature = Number(request.options?.temperature ?? 0);
      if (!Number.isInteger(max_tokens) || max_tokens < 1 || max_tokens > 4096 || !Number.isFinite(temperature) || temperature < 0 || temperature > 2 ||
          request.format !== undefined && request.format !== 'json') throw new Error();
      snapshot = { messages: messages.map(message => ({ role: message.role, content: message.content })),
        ...(encoded === undefined ? {} : { schema: JSON.parse(encoded) }), ...(request.format ? { format: request.format } : {}), max_tokens, temperature };
    } catch { throw new Error('Embedded reasoning input exceeds the native bounded contract'); }
    this.reasoningRequests++;
    const controller = new AbortController();
    const forwardAbort = () => controller.abort(callerSignal?.reason);
    callerSignal?.addEventListener('abort', forwardAbort, { once: true });
    this.inferenceControllers.add(controller);
    let dispatched = false;
    const run = this.inferenceQueue.then(async () => {
      if (controller.signal.aborted || this.releasing || !snapshot) throw modelAbortError(controller.signal);
      const payload = snapshot;
      snapshot = undefined; // The dispatched call now owns the bounded payload.
      dispatched = true;
      this.touchActivity();
      const sidecar = this.getSidecar?.();
      if (!sidecar || sidecar.status.state !== 'ready' || this.modelOwner(sidecar) !== submissionOwner) throw new Error('Reasoning model process changed');
      const response = await sidecar.chatWithModel(payload.messages, {
        ...(payload.format ? { format: payload.format } : {}),
        ...(payload.schema ? { schema: payload.schema } : {}),
        max_tokens: payload.max_tokens, temperature: payload.temperature, signal: controller.signal,
      });
      if (this.getSidecar?.() !== sidecar || sidecar.status.state !== 'ready' || this.modelOwner(sidecar) !== submissionOwner) throw new Error('Reasoning model process changed');
      return { response };
    });
    // The serialization barrier must not retain the preceding model response.
    this.inferenceQueue = run.then(() => undefined, () => undefined);
    const release = () => { snapshot = undefined; this.reasoningRequests--; this.inferenceControllers.delete(controller); };
    void run.then(release, release);
    // A queued abort can settle now: the pre-dispatch check guarantees no RPC.
    // An in-flight abort settles only when the SDK reconciles the local request.
    return new Promise<ModelResult>((resolve, reject) => {
      const cleanup = () => { controller.signal.removeEventListener('abort', abortQueued); callerSignal?.removeEventListener('abort', forwardAbort); };
      const abortQueued = () => {
        if (!dispatched) {
          snapshot = undefined; // Retire evidence now, even while an earlier RPC is pending.
          cleanup();
          reject(modelAbortError(controller.signal));
        }
      };
      controller.signal.addEventListener('abort', abortQueued, { once: true });
      void run.then(value => { cleanup(); if (controller.signal.aborted) reject(modelAbortError(controller.signal)); else resolve(value); }, error => { cleanup(); reject(error); });
      if (callerSignal?.aborted) controller.abort(callerSignal.reason);
    });
  }

  public async chat(request: ModelChatRequest): Promise<ModelResult> {
    return this.runReasoning(request.messages, request);
  }

  public async analyzeImage(base64Png: string, prompt: string, model?: string, options: { signal?: AbortSignal } = {}): Promise<ModelResult> {
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (this.releasing) throw new Error('Embedded models are releasing');
    if (!this.isChatOpen && !this.isTaskActive) throw new Error('Abra o painel do agente para usar ShowUI.');
    // Bound retained caller images before any metadata/load wait, using the
    // native VisionAnalyze limits. Strings are immutable across these awaits.
    if (typeof base64Png !== 'string' || !base64Png.length || base64Png.length > 7 * 1024 * 1024 || Buffer.byteLength(base64Png, 'utf8') > 7 * 1024 * 1024 ||
        typeof prompt !== 'string' || !prompt.trim() || Buffer.byteLength(prompt, 'utf8') > 16 * 1024) {
      throw new Error('Embedded vision input exceeds the native bounded contract');
    }
    if (this.visionRequests >= MAX_VISION_REQUESTS) throw new Error('Embedded vision queue is full');
    this.visionRequests++;

    const controller = new AbortController();
    const abort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', abort, { once: true });
    this.inferenceControllers.add(controller);
    this.visionControllers.add(controller);
    try {
      if (options.signal?.aborted) controller.abort(options.signal.reason);
      await this.ensureVisionReady(controller.signal);
      if (controller.signal.aborted) throw modelAbortError(controller.signal);
      this.touchActivity();
      const sidecar = this.getSidecar?.();
      if (!sidecar || sidecar.status.state !== 'ready' || this.modelOwner(sidecar) !== this.visionLoadOwner) throw new Error('Visual model process changed');
      const owner = this.visionLoadOwner;
      const mode = model === 'showui-2b:grounding' ? 'grounding' : 'answer';
      const response = await sidecar.analyzeWithVision(base64Png, prompt, mode, { signal: controller.signal });
      if (controller.signal.aborted) throw modelAbortError(controller.signal);
      if (this.getSidecar?.() !== sidecar || sidecar.status.state !== 'ready' || this.modelOwner(sidecar) !== owner) throw new Error('Visual model process changed');
      console.log('[EmbeddedModels] ShowUI: inferência multimodal local concluída com screenshot.');
      return { response };
    } finally {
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
  public async inspectScreen(
    base64Png: string,
    query: string,
    viewport: { width: number; height: number },
  ): Promise<ScreenInspectionResult> {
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
  public async inspectActionOutcome(options: {
    screenshotBase64: string; expectedOutcome: string; previousAction?: string;
  }): Promise<VisualEvidenceReport> {
    const res = await this.analyzeImage(options.screenshotBase64,
      `Describe only what is visibly present in this screenshot in relation to the expected effect. Previous action: ${options.previousAction ?? ''}. Expected effect: ${options.expectedOutcome}. Return JSON {"observation":string,"pageChanged":boolean}. This is auxiliary evidence; do not claim that the action or task succeeded.`);
    const match = res.response.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Evidência visual inconclusiva: ShowUI não retornou JSON.');
    const parsed = JSON.parse(match[0]);
    if (typeof parsed.observation !== 'string') throw new Error('Evidência visual inválida.');
    return {
      observation: parsed.observation,
      ...(typeof parsed.pageChanged === 'boolean' ? { modelMarkedPageChanged: parsed.pageChanged } : {})
    };
  }

  /**
   * Lista os modelos disponíveis no provider embarcado.
   */
  public async listModels(): Promise<string[]> {
    const installed = await Promise.all(Object.values(DEFAULT_EMBEDDED_MODELS).map(async model =>
      await this.getVerifiedModelStatus(model.id) === 'installed' ? model.modelFilename.replace(/\.gguf$/i, '') : null));
    return installed.filter((model): model is string => model !== null);
  }
}

/**
 * Converte coordenadas normalizadas [ymin, xmin, ymax, xmax] (0-1000)
 * para coordenadas de pixel reais no viewport.
 */
export function parseQwenBoundingBoxes(
  rawText: string,
  viewport: { width: number; height: number },
): ScreenInspectionElement[] {
  const elements: ScreenInspectionElement[] = [];
  let nextId = 1;

  // Regex para capturar padrões JSON {"label": "...", "box_2d": [ymin, xmin, ymax, xmax]}
  const jsonRegex = /\{[\s\S]*?"box_2d"\s*:\s*\[\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\][\s\S]*?\}/g;
  let match: RegExpExecArray | null;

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
    } catch {
      // Ignora JSON mal formatado
    }
  }

  // Fallback: busca padrão nativo Qwen tokens <|box_start|>(ymin,xmin,ymax,xmax)<|box_end|>
  if (elements.length === 0) {
    const tokenRegex = /(?:<\|box_start\|>|\(|\[)\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:<\|box_end\|>|\)|\])/g;
    let tMatch: RegExpExecArray | null;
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

export default EmbeddedModels;
