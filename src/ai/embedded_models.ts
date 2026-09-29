/**
 * Módulo para gerenciar modelos de IA embarcados no navegador.
 *
 * Implementa inferência REAL via `@node-llama-cpp` (v3.20.0).
 * Qwen2.5 0.5B para texto; ShowUI com projetor em worker llama.cpp local para visão.
 *
 * ## ESM-only num projeto CommonJS
 * `@node-llama-cpp` é um pacote ESM-only e NÃO pode ser `require()`-ed a partir
 * de um módulo CommonJS. Para contornar isso sem que o `tsc` transpile o
 * `import()` dinâmico para `require()`, usamos `Function('return import(...)')()`.
 * Isso mantém o `import()` literal no output, que o Node/Electron resolve em
 * runtime como um import ESM real.
 *
 * ## build: "never"
 * Em Electron não podemos compilar o llama.cpp a partir do source em runtime.
 * `getLlama({ build: "never" })` força o uso de binários pré-compilados
 * (baixados na instalação do pacote) e falha de forma clara se não houver um.
 */

import fs from 'fs';
import { LocalVisionServer } from './local_vision_server';
import path from 'path';
import { t } from '../i18n/i18n';
import type {
  ModelChatRequest,
  ModelClient,
  ModelGenerateRequest,
  ModelResult,
} from './model_client';

// Tipos mínimos do @node-llama-cpp que usamos. Importamos apenas como `type`
// para não gerar `require()` em runtime (o pacote é ESM-only).
type LlamaModule = {
  getLlama: (options?: { build?: 'auto' | 'never' | 'forceRebuild' | 'try' | 'autoAttempt' }) => Promise<unknown>;
  LlamaChatSession: new (options: { contextSequence: unknown }) => {
    prompt: (prompt: string, options?: { onTextChunk?: (chunk: string) => void }) => Promise<string>;
  };
  createModelDownloader?: (options: any) => Promise<any>;
};

export interface EmbeddedModelConfig {
  id: string;
  name: string;
  description: string;
  isMultimodal?: boolean;
  modelUrl: string;
  modelFilename: string;
  modelSizeApproxBytes: number;
  mmprojUrl?: string;
  mmprojFilename?: string;
  mmprojSizeApproxBytes?: number;
}

export interface VisualVerificationResult {
  success: boolean;
  observation: string;
  pageChanged: boolean;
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
    modelUrl: 'https://huggingface.co/localattention/ShowUI-2B-Q4_K_M-GGUF/resolve/main/showui-2b-q4_k_m.gguf',
    modelFilename: 'showui-2b-q4_k_m.gguf',
    modelSizeApproxBytes: 1_250_000_000,
    mmprojUrl: 'https://huggingface.co/ggml-org/Qwen2-VL-2B-Instruct-GGUF/resolve/main/mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
    mmprojFilename: 'mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
    mmprojSizeApproxBytes: 600_000_000,
  },
  'qwen2.5-0.5b': {
    id: 'qwen2.5-0.5b',
    name: 'Qwen2.5 0.5B Instruct (Raciocínio Local)',
    description: 'Modelo ultraleve de texto e raciocínio local para planejamento rápido e tomada de decisão no navegador',
    isMultimodal: false,
    modelUrl: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    modelFilename: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    modelSizeApproxBytes: 398_000_000,
  },

};

export interface EmbeddedModelOptions {
  /** Diretório onde os modelos `.gguf` são procurados. Default: userData/models. */
  modelsDir?: string;
  /** Builds empacotados só podem executar o llama.cpp incluído no app. */
  requireBundledVisionRuntime?: boolean;
  onDownloadProgress?: (progress: ModelDownloadProgress) => void;
}

/**
 * Gerencia modelos de IA embarcados no navegador.
 */
export class EmbeddedModels implements ModelClient {
  private isInitialized = false;
  private initializing?: Promise<boolean>;
  private inferenceQueue: Promise<unknown> = Promise.resolve();
  private vision: LocalVisionServer;
  private modelsDir: string;
  private llama: any = null;
  private model: any = null;
  private context: any = null;
  private session: any = null;
  private activeModelConfig: EmbeddedModelConfig | null = null;
  private onDownloadProgress?: (progress: ModelDownloadProgress) => void;
  private lastProgress: Map<string, ModelDownloadProgress> = new Map();
  private inactivityTimer: NodeJS.Timeout | null = null;
  private readonly INACTIVITY_UNLOAD_MS = 60_000;

  private isTaskActive = false;
  private isChatOpen = false;

  constructor(options: EmbeddedModelOptions) {
    this.modelsDir = options.modelsDir ?? this.defaultModelsDir();
    this.onDownloadProgress = options.onDownloadProgress;
    const visual = DEFAULT_EMBEDDED_MODELS['showui-2b'];
    this.vision = new LocalVisionServer({
      modelPath: path.join(this.modelsDir, visual.modelFilename),
      projectorPath: path.join(this.modelsDir, visual.mmprojFilename!),
      requireBundledRuntime: options.requireBundledVisionRuntime,
    });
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
      if (this.getModelStatus('showui-2b') === 'installed') {
        void this.vision.start().catch(error => console.warn('[EmbeddedModels] Visão indisponível:', error.message));
      }
      if (this.inactivityTimer) {
        clearTimeout(this.inactivityTimer);
        this.inactivityTimer = null;
      }
    } else {
      if (!this.isTaskActive) void this.vision.stop();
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
    if (!this.isChatOpen) void this.vision.stop();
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
    if (this.session && typeof this.session.resetChatHistory === 'function') {
      try {
        this.session.resetChatHistory();
      } catch {
        // prosseguir
      }
    }
    if (this.context && typeof this.context.dispose === 'function') {
      try {
        await this.context.dispose();
      } catch {
        // prosseguir
      }
    }
    if (this.model && typeof this.model.dispose === 'function') {
      try {
        await this.model.dispose();
      } catch {
        // prosseguir
      }
    }
    await this.vision.stop();
    this.session = null;
    this.context = null;
    this.model = null;
    this.isInitialized = false;
    console.log('[EmbeddedModels] 🧹 Modelo embarcado descarregado com sucesso da memória.');
  }

  /**
   * Diretório padrão de modelos. Usa o userData do Electron quando disponível;
   * caso contrário (ex.: testes fora do Electron) cai para os diretórios padrão do sistema.
   */
  private defaultModelsDir(): string {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { app } = require('electron') as typeof import('electron');
      if (app && typeof app.getPath === 'function') {
        return path.join(app.getPath('userData'), 'models');
      }
    } catch {
      // continua para fallbacks de sistema se app não estiver pronto
    }

    const home = process.env.HOME || process.env.USERPROFILE || '';
    if (process.platform === 'darwin' && home) {
      const macPath = path.join(home, 'Library', 'Application Support', 'oyvyo', 'models');
      if (fs.existsSync(macPath)) return macPath;
    } else if (process.platform === 'linux' && home) {
      const linuxPath = path.join(home, '.config', 'oyvyo', 'models');
      if (fs.existsSync(linuxPath)) return linuxPath;
    }

    return path.join(process.cwd(), 'models');
  }

  public get isReady(): boolean {
    return this.isInitialized;
  }

  /**
   * Garante que o modelo esteja carregado na memória.
   * Se já estiver inicializado, retorna imediatamente true.
   */
  public async ensureReady(): Promise<boolean> {
    if (this.isInitialized && this.model) {
      this.touchActivity();
      return true;
    }
    return this.initialize();
  }

  public getIsInitialized(): boolean {
    return this.isInitialized;
  }

  /**
   * Carrega o módulo ESM `@node-llama-cpp` sem que o tsc o transpile para
   * `require()`. Retorna `null` se o pacote não estiver instalado.
   */
  private async loadLlamaModule(): Promise<LlamaModule | null> {
    try {
      const mod = await (Function('return import("node-llama-cpp")')() as Promise<LlamaModule>);
      return mod;
    } catch (error) {
      console.error('[EmbeddedModels] Falha ao carregar @node-llama-cpp:', error);
      return null;
    }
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

      const nlc = await this.loadLlamaModule();
      if (!nlc) {
        console.warn('[EmbeddedModels] @node-llama-cpp não está instalado. Modelos embarcados indisponíveis.');
        this.isInitialized = false;
        return false;
      }

      this.llama = await nlc.getLlama({ build: 'never' });

      if (!fs.existsSync(this.modelsDir)) {
        fs.mkdirSync(this.modelsDir, { recursive: true });
      }

      const modelPath = this.findFirstModel();
      if (!modelPath) {
        console.warn(
          `[EmbeddedModels] Nenhum modelo .gguf encontrado em "${this.modelsDir}". ` +
            'Coloque um modelo GGUF nesse diretório para habilitar a inferência local.',
        );
        this.isInitialized = false;
        return false;
      }

      this.model = await this.llama.loadModel({ modelPath });
      this.context = await this.model.createContext({
        contextSize: 8192,
      });
      console.log('[EmbeddedModels] Contexto alocado com limite de 8192 tokens (contenção de KV-Cache)');

      this.session = new nlc.LlamaChatSession({
        contextSequence: this.context.getSequence(),
      });

      this.isInitialized = true;
      this.touchActivity();
      console.log(`[EmbeddedModels] Modelo carregado: ${path.basename(modelPath)}`);
      return true;
    } catch (error) {
      console.error('[EmbeddedModels] Falha ao inicializar modelos:', error);
      this.isInitialized = false;
      return false;
    }
  }

  /**
   * Retorna o caminho do primeiro arquivo `.gguf` no diretório de modelos,
   * excluindo projetores mmproj se houver modelos base.
   */
  private findFirstModel(): string | null {
    const modelPath = path.join(this.modelsDir, DEFAULT_EMBEDDED_MODELS['qwen2.5-0.5b'].modelFilename);
    return fs.existsSync(modelPath) ? modelPath : null;
  }

  /**
   * Verifica se um modelo do catálogo está baixado e completo.
   */
  public isModelInstalled(config: EmbeddedModelConfig): boolean {
    const modelPath = path.join(this.modelsDir, config.modelFilename);
    if (!fs.existsSync(modelPath)) return false;

    if (config.isMultimodal && config.mmprojFilename) {
      const mmprojPath = path.join(this.modelsDir, config.mmprojFilename);
      if (!fs.existsSync(mmprojPath)) return false;
    }
    return true;
  }

  /**
   * Retorna o status de download/instalação de um modelo do catálogo.
   */
  public getModelStatus(modelId: string): 'installed' | 'missing' | 'partial' {
    const config = DEFAULT_EMBEDDED_MODELS[modelId];
    if (!config) return 'missing';

    const modelPath = path.join(this.modelsDir, config.modelFilename);
    const hasBase = fs.existsSync(modelPath);

    if (!config.isMultimodal || !config.mmprojFilename) {
      return hasBase ? 'installed' : 'missing';
    }

    const mmprojPath = path.join(this.modelsDir, config.mmprojFilename);
    const hasMmproj = fs.existsSync(mmprojPath);

    if (hasBase && hasMmproj) return 'installed';
    if (hasBase || hasMmproj) return 'partial';
    return 'missing';
  }

  /**
   * Baixa os arquivos necessários para um modelo do catálogo de forma coordenada.
   */
  public async downloadModel(config: EmbeddedModelConfig): Promise<boolean> {
    if (!fs.existsSync(this.modelsDir)) {
      fs.mkdirSync(this.modelsDir, { recursive: true });
    }

    const downloadSingleFile = async (url: string, filename: string, type: 'model' | 'mmproj', totalApprox: number) => {
      const destPath = path.join(this.modelsDir, filename);
      if (fs.existsSync(destPath)) {
        this.notifyProgress({
          modelId: config.id,
          file: type,
          downloadedBytes: totalApprox,
          totalBytes: totalApprox,
          percentage: 100,
          status: 'completed',
        });
        return true;
      }

      this.notifyProgress({
        modelId: config.id,
        file: type,
        downloadedBytes: 0,
        totalBytes: totalApprox,
        percentage: 0,
        status: 'downloading',
      });

      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 OyvyoBrowser/1.0',
          'Accept': '*/*',
        },
        redirect: 'follow',
      });
      if (!res.ok || !res.body) {
        throw new Error(`Falha no download de ${url} (HTTP ${res.status}): ${res.statusText}`);
      }

      const totalBytes = Number(res.headers.get('content-length')) || totalApprox;
      let downloadedBytes = 0;
      const fileStream = fs.createWriteStream(destPath + '.tmp');

      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          downloadedBytes += value.length;
          fileStream.write(Buffer.from(value));
          const percentage = Math.round((downloadedBytes / totalBytes) * 100);
          this.notifyProgress({
            modelId: config.id,
            file: type,
            downloadedBytes,
            totalBytes,
            percentage,
            status: 'downloading',
          });
        }
      }

      await new Promise((resolve) => fileStream.end(resolve));
      fs.renameSync(destPath + '.tmp', destPath);

      this.notifyProgress({
        modelId: config.id,
        file: type,
        downloadedBytes: totalBytes,
        totalBytes,
        percentage: 100,
        status: 'completed',
      });
      return true;
    };

    try {
      await downloadSingleFile(config.modelUrl, config.modelFilename, 'model', config.modelSizeApproxBytes);
      if (config.isMultimodal && config.mmprojUrl && config.mmprojFilename) {
        await downloadSingleFile(config.mmprojUrl, config.mmprojFilename, 'mmproj', config.mmprojSizeApproxBytes ?? 500_000_000);
      }
      return true;
    } catch (error) {
      console.error(`[EmbeddedModels] Erro ao baixar modelo ${config.id}:`, error);
      this.notifyProgress({
        modelId: config.id,
        file: 'model',
        downloadedBytes: 0,
        totalBytes: 0,
        percentage: 0,
        status: 'error',
        error: String(error),
      });
      return false;
    }
  }

  /**
   * Gera texto usando o modelo embarcado via `session.prompt`.
   */
  public async generate(request: ModelGenerateRequest): Promise<ModelResult> {
    if (request.images?.length) return this.analyzeImage(request.images[0], request.prompt, request.model);
    if (!this.isInitialized || !this.session) throw new Error(t('embedded.models_not_initialized'));
    const run = this.inferenceQueue.then(async () => {
      this.touchActivity();
      this.session.resetChatHistory();
      try {
        const grammar = request.schema
          ? await this.llama.createGrammarForJsonSchema(request.schema)
          : request.format === 'json' ? await this.llama.createGrammarForJsonSchema({ type: 'object' }) : undefined;
        const response = await this.session.prompt(request.prompt, {
          maxTokens: Number(request.options?.max_tokens ?? 512), temperature: 0,
          ...(grammar ? { grammar } : {}),
        });
        return { response };
      } finally { this.session.resetChatHistory(); }
    });
    this.inferenceQueue = run.catch(() => {});
    return run;
  }

  public async chat(request: ModelChatRequest): Promise<ModelResult> {
    return this.generate({
      ...request,
      prompt: request.messages.map(message => `${message.role}: ${message.content}`).join('\n\n'),
    });
  }

  public async analyzeImage(base64Png: string, prompt: string, _model?: string): Promise<ModelResult> {
    if (!this.isChatOpen && !this.isTaskActive) throw new Error('Abra o painel do agente para usar ShowUI.');
    this.touchActivity();
    const response = await this.vision.analyze(base64Png, prompt);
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
   * Avalia visualmente o resultado de uma ação usando o Qwen3-VL local em ~1 segundo.
   * Micro-verificação rápida focada em JSON determinístico.
   */
  public async verifyActionOutcome(options: {
    screenshotBase64: string; expectedOutcome: string; previousAction?: string;
  }): Promise<VisualVerificationResult> {
    const res = await this.analyzeImage(options.screenshotBase64,
      `Check the screenshot. Previous action: ${options.previousAction ?? ''}. Expected result: ${options.expectedOutcome}. Return JSON {"success":boolean,"observation":string,"pageChanged":boolean}. Only confirm visible evidence.`);
    const match = res.response.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Verificação visual inconclusiva: ShowUI não retornou JSON.');
    const parsed = JSON.parse(match[0]);
    if (typeof parsed.success !== 'boolean' || typeof parsed.observation !== 'string') throw new Error('Verificação visual inválida.');
    return { success: parsed.success, observation: parsed.observation, pageChanged: parsed.pageChanged === true };
  }

  /**
   * Lista os modelos disponíveis no provider embarcado.
   */
  public async listModels(): Promise<string[]> {
    try {
      if (!fs.existsSync(this.modelsDir)) {
        return [];
      }
      const files = fs.readdirSync(this.modelsDir);
      return files
        .filter((f) => f.toLowerCase().endsWith('.gguf'))
        .map((f) => path.basename(f, path.extname(f)));
    } catch (error) {
      console.error('[EmbeddedModels] Erro ao listar modelos:', error);
      return [];
    }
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
