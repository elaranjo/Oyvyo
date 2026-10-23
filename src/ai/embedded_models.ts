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
  private initializing?: Promise<boolean>;
  private inferenceQueue: Promise<unknown> = Promise.resolve();
  private readonly getSidecar?: EmbeddedModelOptions['getSidecar'];
  private activeModelConfig: EmbeddedModelConfig | null = null;
  private readonly modelStatuses = new Map<string, 'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error'>();
  private onDownloadProgress?: (progress: ModelDownloadProgress) => void;
  private lastProgress: Map<string, ModelDownloadProgress> = new Map();
  private inactivityTimer: NodeJS.Timeout | null = null;
  private readonly INACTIVITY_UNLOAD_MS = 60_000;

  private isTaskActive = false;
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
   * Enquanto o chat estiver aberto, os modelos permanecem na memória.
   */
  public setChatOpen(open: boolean): void {
    this.isChatOpen = open;
    if (open) {
      const visual = DEFAULT_EMBEDDED_MODELS['showui-2b'];
      if (this.getModelStatus(visual.id) === 'installed') {
        void this.ensureVisionReady()
          .catch(error => console.warn('[EmbeddedModels] Visão indisponível:', error.message));
      }
      if (this.inactivityTimer) {
        clearTimeout(this.inactivityTimer);
        this.inactivityTimer = null;
      }
    } else {
      if (!this.isTaskActive) void this.getSidecar?.()?.unloadModel('showui-2b').catch(() => undefined);
      this.touchActivity();
    }
  }

  /**
   * Marca o início de uma tarefa do agente, impedindo que o modelo seja descarregado
   * por inatividade enquanto o plano/passos estiverem em andamento.
   */
  public pinActiveTask(): void {
    this.isTaskActive = true;
    if (this.inactivityTimer) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
  }

  /**
   * Marca o fim de uma tarefa do agente, liberando o timer de inatividade (cooldown de 60s).
   */
  public unpinActiveTask(): void {
    this.isTaskActive = false;
    if (!this.isChatOpen) void this.getSidecar?.()?.unloadModel('showui-2b').catch(() => undefined);
    this.touchActivity();
  }

  /**
   * Reseta e reinicia o timer de inatividade (60s).
   * Descarrega o modelo automaticamente caso fique ocioso fora de uma tarefa ativa e com chat fechado.
   */
  public touchActivity(): void {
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
      this.unload().catch((err) => console.warn('[EmbeddedModels] Erro ao descarregar por inatividade:', err));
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
    if (this.isChatOpen && !force) {
      console.log('[EmbeddedModels] 🛑 Descarregamento ignorado: chat do agente está aberto.');
      return;
    }
    if (this.inactivityTimer) {
      clearTimeout(this.inactivityTimer);
      this.inactivityTimer = null;
    }
    const sidecar = this.getSidecar?.();
    await Promise.allSettled([
      sidecar?.unloadModel('qwen2.5-0.5b'),
      sidecar?.unloadModel('showui-2b'),
    ].filter((promise): promise is Promise<void> => Boolean(promise)));
    this.reasoningLoaded = false;
    this.isInitialized = false;
    console.log('[EmbeddedModels] 🧹 Modelo embarcado descarregado com sucesso da memória.');
  }

  /**
   * Diretório padrão de modelos. Usa o userData do Electron quando disponível;
   * caso contrário (ex.: testes fora do Electron) cai para os diretórios padrão do sistema.
   */
  public get isReady(): boolean {
    return this.isInitialized;
  }

  /**
   * Garante que o modelo esteja carregado na memória.
   * Se já estiver inicializado, retorna imediatamente true.
   */
  public async ensureReady(): Promise<boolean> {
    if (this.isInitialized && this.reasoningLoaded) {
      this.touchActivity();
      return true;
    }
    return this.initialize();
  }

  public getIsInitialized(): boolean {
    return this.isInitialized;
  }

  /**
   * Inicializa os modelos embarcados.
   */
  public async initialize(): Promise<boolean> {
    if (this.isInitialized) return true;
    if (this.initializing) return this.initializing;
    this.initializing = this.initializeReasoning().finally(() => { this.initializing = undefined; });
    return this.initializing;
  }

  private async initializeReasoning(): Promise<boolean> {
    try {
      console.log(t('embedded.initializing'));

      const reasoning = DEFAULT_EMBEDDED_MODELS['qwen2.5-0.5b'];
      if (await this.getVerifiedModelStatus(reasoning.id, true) !== 'installed') {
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
      await sidecar.loadModel(reasoning.id as 'qwen2.5-0.5b');
      this.reasoningLoaded = true;

      this.isInitialized = true;
      this.touchActivity();
      console.log(`[EmbeddedModels] Modelo carregado pelo sidecar Rust: ${reasoning.modelFilename}`);
      return true;
    } catch (error) {
      console.error('[EmbeddedModels] Falha ao inicializar modelos:', error);
      this.isInitialized = false;
      return false;
    }
  }

  private async ensureVisionReady(): Promise<void> {
    const visual = DEFAULT_EMBEDDED_MODELS['showui-2b'];
    const status = await this.getVerifiedModelStatus(visual.id, true);
    if (status !== 'installed') throw new Error(`Artefatos ShowUI estão ${status} ou não foram verificados.`);
    const sidecar = this.getSidecar?.();
    if (!sidecar || sidecar.status.state !== 'ready') throw new Error('Sidecar Rust indisponível.');
    await sidecar.loadModel('showui-2b');
  }

  /** Verifica se um modelo do catálogo está baixado e completo. */
  public isModelInstalled(config: EmbeddedModelConfig): boolean {
    return this.getModelStatus(config.id) === 'installed';
  }

  public getModelStatus(modelId: string): 'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error' {
    if (!DEFAULT_EMBEDDED_MODELS[modelId]) return 'missing';
    return this.modelStatuses.get(modelId) ?? 'missing';
  }

  public async getVerifiedModelStatus(modelId: string, waitForVerification = false): Promise<'installed' | 'missing' | 'partial' | 'downloading' | 'verifying' | 'error'> {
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
        await new Promise(resolve => setTimeout(resolve, 250));
        sidecar = this.getSidecar?.();
        if (!sidecar) return this.getModelStatus(modelId);
      }
      if (sidecar.status.state !== 'ready') return this.getModelStatus(modelId);
    }
    let result = await sidecar.getModelDownloadStatus(modelId as 'qwen2.5-0.5b' | 'showui-2b');
    const verificationPolls = Math.ceil(MODEL_VERIFICATION_MAX_WAIT_MS / MODEL_VERIFICATION_POLL_MS);
    for (let attempt = 0; waitForVerification && result.status === 'verifying' && attempt < verificationPolls; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, MODEL_VERIFICATION_POLL_MS));
      result = await sidecar.getModelDownloadStatus(modelId as 'qwen2.5-0.5b' | 'showui-2b');
    }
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
          error: status.error,
        });
        if (status.status === 'installed') {
          this.modelStatuses.set(config.id, 'installed');
          return true;
        }
        if (status.status === 'error' || status.status === 'missing' || status.status === 'partial' || status.status === 'unavailable') {
          this.modelStatuses.set(config.id, status.status === 'missing' || status.status === 'partial' ? status.status : 'error');
          this.notifyProgress({ modelId: config.id, file, downloadedBytes: status.received, totalBytes: status.total,
            percentage, status: status.status === 'partial' ? 'idle' : 'error', error: status.error });
          return false;
        }
        await new Promise(resolve => setTimeout(resolve, 350));
      }
    } catch (error) {
      console.error(`[EmbeddedModels] Erro no download gerenciado pelo sidecar ${config.id}:`, error);
      this.modelStatuses.set(config.id, 'error');
      this.notifyProgress({ modelId: config.id, file: 'model', downloadedBytes: 0, totalBytes: 0, percentage: 0, status: 'error', error: String(error) });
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
    if (request.images?.length) return this.analyzeImage(request.images[0], request.prompt, request.model);
    return this.runReasoning([{ role: 'user', content: request.prompt }], request);
  }

  private async runReasoning(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    request: Pick<ModelGenerateRequest, 'format' | 'schema' | 'options'>,
  ): Promise<ModelResult> {
    if (!this.isInitialized || !this.reasoningLoaded) throw new Error(t('embedded.models_not_initialized'));
    const run = this.inferenceQueue.then(async () => {
      this.touchActivity();
      const sidecar = this.getSidecar?.();
      if (!sidecar) throw new Error('Rust sidecar is unavailable');
      return { response: await sidecar.chatWithModel(messages, {
        ...(request.format ? { format: request.format } : {}),
        ...(request.schema ? { schema: request.schema } : {}),
        max_tokens: Number(request.options?.max_tokens ?? 512),
        temperature: Number(request.options?.temperature ?? 0),
      }) };
    });
    this.inferenceQueue = run.catch(() => {});
    return run;
  }

  public async chat(request: ModelChatRequest): Promise<ModelResult> {
    return this.runReasoning(request.messages, request);
  }

  public async analyzeImage(base64Png: string, prompt: string, model?: string): Promise<ModelResult> {
    if (!this.isChatOpen && !this.isTaskActive) throw new Error('Abra o painel do agente para usar ShowUI.');
    await this.ensureVisionReady();
    this.touchActivity();
    const sidecar = this.getSidecar?.();
    if (!sidecar) throw new Error('Rust sidecar indisponível para inferência visual.');
    const mode = model === 'showui-2b:grounding' ? 'grounding' : 'answer';
    const response = await sidecar.analyzeWithVision(base64Png, prompt, mode);
    console.log('[EmbeddedModels] ShowUI: inferência multimodal local concluída com screenshot.');
    return { response };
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
    console.log(`[EmbeddedModels] 👁️ Inspecionando tela com modelo visual ShowUI para query: "${query}"...`);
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
