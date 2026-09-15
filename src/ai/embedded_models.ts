/**
 * Módulo para gerenciar modelos de IA embarcados no navegador.
 *
 * Implementa inferência REAL via `@node-llama-cpp` (v3.20.0).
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
 *
 * ## Limitações conhecidas (v3)
 * - `listModels()` não tem API nativa: escaneamos o diretório de modelos por `*.gguf`.
 * - `analyzeImage()` não existe no v3 (multimodal é v4 beta): implementamos um
 *   stub que degrada para o fluxo texto-só.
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
};

export interface EmbeddedModelOptions {
  /** Diretório onde os modelos `.gguf` são procurados. Default: userData/models. */
  modelsDir?: string;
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

  constructor(options: EmbeddedModelOptions) {
    this.modelsDir = options.modelsDir ?? this.defaultModelsDir();
  }

  /**
   * Diretório padrão de modelos. Usa o userData do Electron quando disponível;
   * caso contrário (ex.: testes fora do Electron) cai para um diretório local.
   */
  private defaultModelsDir(): string {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { app } = require('electron') as typeof import('electron');
      return path.join(app.getPath('userData'), 'models');
    } catch {
      return path.join(process.cwd(), 'models');
    }
  }

  /**
   * Carrega o módulo ESM `@node-llama-cpp` sem que o tsc o transpile para
   * `require()`. Retorna `null` se o pacote não estiver instalado.
   */
  private async loadLlamaModule(): Promise<LlamaModule | null> {
    try {
      // `Function('return import(...)')()` preserva o `import()` literal no
      // output CommonJS, permitindo carregar um pacote ESM-only em runtime.
      const mod = await (Function('return import("node-llama-cpp")')() as Promise<LlamaModule>);
      return mod;
    } catch (error) {
      console.error('[EmbeddedModels] Falha ao carregar @node-llama-cpp:', error);
      return null;
    }
  }

  /**
   * Inicializa os modelos embarcados.
   *
   * Cria a instância `Llama` (via dynamic import ESM), define o `modelsDir` e
   * carrega o primeiro modelo `.gguf` encontrado. Se não houver modelo ou o
   * binário do llama.cpp não estiver disponível, loga claramente e retorna
   * `false` — NÃO simula sucesso.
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
      this.context = await this.model.createContext();
      this.session = new nlc.LlamaChatSession({
        contextSequence: this.context.getSequence(),
      });

      this.isInitialized = true;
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
   * ou `null` se não houver nenhum.
   */
  private findFirstModel(): string | null {
    try {
      const files = fs.readdirSync(this.modelsDir);
      const gguf = files.find((f) => f.toLowerCase().endsWith('.gguf'));
      return gguf ? path.join(this.modelsDir, gguf) : null;
    } catch {
      return null;
    }
  }

  /**
   * Gera texto usando o modelo embarcado via `session.prompt`.
   *
   * O `session` está ligado ao modelo `.gguf` carregado em `initialize()`;
   * `request.model` é aceito mas o modelo efetivo é o carregado.
   */
  public async generate(request: ModelGenerateRequest): Promise<ModelResult> {    if (!this.isInitialized || !this.session) {
      throw new Error(t('embedded.models_not_initialized'));
    }

    try {
      const response = await this.session.prompt(request.prompt);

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
   * Lista os modelos disponíveis no provider embarcado.
   *
   * `@node-llama-cpp` v3 não tem API nativa de listagem de modelos, então
   * escaneamos o `modelsDir` por arquivos `*.gguf`. Se o diretório não existir
   * ou estiver vazio, retorna `[]`.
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

export default EmbeddedModels;
