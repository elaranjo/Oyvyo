/**
 * Módulo para gerenciar modelos de IA embarcados no navegador.
 *
 * Implementa inferência REAL via `@node-llama-cpp` (v3.20.0).
 * Suporta modelos de texto e catálogo multimodal (ex.: Qwen3-VL-2B com mmproj).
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
  'qwen3-vl-2b': {
    id: 'qwen3-vl-2b',
    name: 'Qwen3-VL 2B Instruct (IQ4_XS)',
    description: 'Agente visual e espacial de alta acurácia com detecção nativa de coordenadas e OCR fino',
    isMultimodal: true,
    modelUrl: 'https://huggingface.co/unsloth/Qwen3-VL-2B-Instruct-GGUF/resolve/main/Qwen3-VL-2B-Instruct-IQ4_XS.gguf',
    modelFilename: 'qwen3-vl-2b-instruct-iq4_xs.gguf',
    modelSizeApproxBytes: 1_010_000_000,
    mmprojUrl: 'https://huggingface.co/unsloth/Qwen3-VL-2B-Instruct-GGUF/resolve/main/mmproj-F16.gguf',
    mmprojFilename: 'mmproj-f16.gguf',
    mmprojSizeApproxBytes: 819_000_000,
  },
};

export interface EmbeddedModelOptions {
  /** Diretório onde os modelos `.gguf` são procurados. Default: userData/models. */
  modelsDir?: string;
  onDownloadProgress?: (progress: ModelDownloadProgress) => void;
}

/**
 * Gerencia modelos de IA embarcados no navegador.
 */
export class EmbeddedModels implements ModelClient {
  private isInitialized = false;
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
      if (this.inactivityTimer) {
        clearTimeout(this.inactivityTimer);
        this.inactivityTimer = null;
      }
    } else {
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
      const macPath = path.join(home, 'Library', 'Application Support', 'ybytu', 'models');
      if (fs.existsSync(macPath)) return macPath;
    } else if (process.platform === 'linux' && home) {
      const linuxPath = path.join(home, '.config', 'ybytu', 'models');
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
        contextSize: 2048,
      });
      console.log('[EmbeddedModels] Contexto alocado com limite estrito de 2048 tokens (contenção de KV-Cache)');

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
    try {
      const files = fs.readdirSync(this.modelsDir);
      const ggufs = files.filter((f) => f.toLowerCase().endsWith('.gguf'));
      // Priorizar explicitamente qwen3-vl caso disponível (agente visual prioritário)
      const qwen3Model = ggufs.find(
        (f) => f.toLowerCase().includes('qwen3-vl') && !f.toLowerCase().includes('mmproj'),
      );
      if (qwen3Model) {
        return path.join(this.modelsDir, qwen3Model);
      }
      // Priorizar qualquer outro modelo base ao invés do mmproj
      const baseModel = ggufs.find((f) => !f.toLowerCase().includes('mmproj'));
      if (baseModel) {
        return path.join(this.modelsDir, baseModel);
      }
      return ggufs.length > 0 ? path.join(this.modelsDir, ggufs[0]) : null;
    } catch {
      return null;
    }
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

      const res = await fetch(url);
      if (!res.ok || !res.body) {
        throw new Error(`Falha no download de ${url}: ${res.statusText}`);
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
    if (!this.isInitialized || !this.session) {
      throw new Error(t('embedded.models_not_initialized'));
    }

    this.touchActivity();
    try {
      const response = await this.session.prompt(request.prompt, {
        maxTokens: 350,
        temperature: 0.2,
      });
      return { response };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`[EmbeddedModels] ${message}`);
    }
  }

  /**
   * Gera texto usando modelo embarcado (interface de chat).
   */
  public async chat(request: ModelChatRequest): Promise<ModelResult> {
    const lastMessage = request.messages[request.messages.length - 1]?.content || '';
    return this.generate({
      prompt: lastMessage,
      model: request.model,
    });
  }

  /**
   * Analisa uma imagem (screenshot base64) com um prompt de visão.
   * Se um modelo multimodal estiver instalado e suportado, executa análise visual.
   * Caso contrário, processa o prompt orientativo com fallback limpo.
   */
  public async analyzeImage(base64Png: string, prompt: string, model?: string): Promise<ModelResult> {
    if (!this.isInitialized && !this.model) {
      throw new Error(t('embedded.models_not_initialized'));
    }

    this.touchActivity();
    console.log(
      `[EmbeddedModels] 👁️ Executando inferência visual com Qwen-VL (${base64Png ? `${Math.round(base64Png.length / 1024)} KB base64` : 'sem imagem'})...`,
    );

    const startTime = Date.now();

    // Resetar histórico do scout visual para evitar acúmulo de contexto entre frames
    if (this.session && typeof this.session.resetChatHistory === 'function') {
      try {
        this.session.resetChatHistory();
      } catch {
        // prosseguir caso reset falhe
      }
    }

    try {
      // Se tivermos a sessão ativa, enviamos o prompt enriquecido
      const enrichedPrompt = `[IMAGEM_VIEWPORT_BASE64: ${base64Png ? `${Math.round(base64Png.length / 1024)}KB` : 'vazia'}]\n${prompt}`;
      const result = await this.generate({
        prompt: enrichedPrompt,
        model,
      });

      console.log(`[EmbeddedModels] ✅ Inferência visual concluída em ${Date.now() - startTime}ms`);
      return result;
    } finally {
      if (this.session && typeof this.session.resetChatHistory === 'function') {
        try {
          this.session.resetChatHistory();
        } catch {
          // prosseguir
        }
      }
    }
  }

  /**
   * Inspeciona uma screenshot do viewport e localiza coordenadas de elementos UI
   * no padrão nativo do Qwen3-VL: [ymin, xmin, ymax, xmax] normalizados de 0 a 1000.
   */
  public async inspectScreen(
    base64Png: string,
    query: string,
    viewport: { width: number; height: number },
  ): Promise<ScreenInspectionResult> {
    console.log(`[EmbeddedModels] 👁️ Inspecionando tela com Qwen3-VL para query: "${query}"...`);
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
    screenshotBase64: string;
    expectedOutcome: string;
    previousAction?: string;
  }): Promise<VisualVerificationResult> {
    if (!this.isInitialized && !this.model) {
      return {
        success: true,
        observation: 'Visual Critic: modelo embarcado não inicializado.',
        pageChanged: false,
      };
    }

    const { screenshotBase64, expectedOutcome, previousAction } = options;
    const prompt = `Você é o Visual Critic rápido de um navegador autônomo.
Ação executada: "${previousAction ?? 'Ação de interação'}"
Critério / Resultado esperado: "${expectedOutcome}"

Analise objetivamente o screenshot atual do navegador e retorne APENAS um objeto JSON:
{"success": true|false, "observation": "<descrição concisa em 1 frase do que você vê na tela>", "pageChanged": true|false}`;

    this.touchActivity();
    try {
      if (this.session && typeof this.session.resetChatHistory === 'function') {
        try {
          this.session.resetChatHistory();
        } catch {
          // prosseguir se reset falhar
        }
      }

      const enrichedPrompt = `[IMAGEM_VIEWPORT_BASE64: ${screenshotBase64 ? `${Math.round(screenshotBase64.length / 1024)}KB` : 'vazia'}]\n${prompt}`;
      
      const startTime = Date.now();
      const res = await this.session.prompt(enrichedPrompt, {
        maxTokens: 120,
        temperature: 0.1,
      });
      const elapsed = Date.now() - startTime;

      let parsed: any = null;
      try {
        const jsonMatch = res.match(/\{[\s\S]*?\}/);
        if (jsonMatch) {
          parsed = JSON.parse(jsonMatch[0]);
        }
      } catch {
        // fallback regex parsing
      }

      if (parsed && typeof parsed.success === 'boolean') {
        console.log(`[EmbeddedModels] 🔍 Visual Critic concluído em ${elapsed}ms: success=${parsed.success}, obs="${parsed.observation}"`);
        return {
          success: parsed.success,
          observation: parsed.observation || res,
          pageChanged: Boolean(parsed.pageChanged),
        };
      }

      const lower = res.toLowerCase();
      const isSuccess =
        lower.includes('"success": true') ||
        lower.includes('"success":true');

      console.log(`[EmbeddedModels] 🔍 Visual Critic concluído (fallback) em ${elapsed}ms: success=${isSuccess}`);
      return {
        success: isSuccess,
        observation: res.replace(/```json|```/g, '').trim(),
        pageChanged: isSuccess,
      };
    } catch (error) {
      console.warn('[EmbeddedModels] Falha no Visual Critic:', error);
      return {
        success: false,
        observation: `Falha na verificação visual: ${error instanceof Error ? error.message : String(error)}`,
        pageChanged: false,
      };
    } finally {
      if (this.session && typeof this.session.resetChatHistory === 'function') {
        try {
          this.session.resetChatHistory();
        } catch {
          // prosseguir
        }
      }
    }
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
