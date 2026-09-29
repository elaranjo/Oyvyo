import crypto from 'crypto';
import fsSync from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import type { Laya, ChoiceQuestion as LayaChoiceQuestion, ScoreQuestion as LayaScoreQuestion, NoulQuestion as LayaNoulQuestion } from '@receptron/laya';
import {
  type ChoiceQuestion,
  type DecisionClient,
  type DecisionRequest,
  type DecisionResponse,
  type NoulQuestion,
  type ScoreQuestion,
} from './decision_client';
import { LAYA_ENGLISH_MANIFEST, validateLayaManifest, type LayaArtifact, type LayaModelManifest } from './laya_manifest';

type LayaModule = typeof import('@receptron/laya');
import type { SystemOneResult, Question } from '@receptron/laya';

export type LayaLifecycle = 'unavailable' | 'downloading' | 'verifying' | 'loading' | 'ready' | 'unloading' | 'error';

const ALLOWED_LIFECYCLE_TRANSITIONS: Record<LayaLifecycle, readonly LayaLifecycle[]> = {
  unavailable: ['downloading', 'loading'], downloading: ['verifying', 'error'],
  verifying: ['downloading', 'loading', 'error'], loading: ['ready', 'error'],
  ready: ['unloading', 'error'], unloading: ['unavailable', 'error'],
  error: ['downloading', 'loading', 'unavailable'],
};

export function assertLayaLifecycleTransition(from: LayaLifecycle, to: LayaLifecycle): void {
  if (from === to || ALLOWED_LIFECYCLE_TRANSITIONS[from].includes(to)) return;
  throw new Error(`Illegal Laya lifecycle transition: ${from} -> ${to}`);
}

export interface LayaClientOptions {
  cacheDir: string;
  manifest?: LayaModelManifest;
  fetchImpl?: typeof fetch;
  onProgress?: (event: { state: LayaLifecycle; file?: string; received?: number; total?: number }) => void;
}

function dynamicImport(): Promise<LayaModule> {
  return Function('return import("@receptron/laya")')() as Promise<LayaModule>;
}

function artifactUrl(manifest: LayaModelManifest, artifact: LayaArtifact): string {
  return `https://huggingface.co/${manifest.checkpoint}/resolve/${manifest.revision}/${artifact.path}`;
}

export function normalizeLayaResult(result: SystemOneResult<Record<string, Question>>, model: string, version: string, latencyMs: number): DecisionResponse {
  const answers = Object.fromEntries(Object.entries(result.answers).map(([key, answer]) => {
    if (answer.type === 'choice') return [key, { type: 'choice', choice: answer.choice, probabilities: answer.probabilities, confidence: answer.confidence }];
    if (answer.type === 'score') return [key, { type: 'score', score: answer.score, distribution: Object.values(answer.probabilities), confidence: answer.confidence }];
    return [key, { type: 'noul', noul: answer.noul, confidence: Math.max(answer.noul, 1 - answer.noul) }];
  }));
  return { answers, model, version, latencyMs, inputTokens: result.usage.input_tokens };
}

export class LayaDecisionClient implements DecisionClient {
  public readonly model: string;
  public readonly version: string;
  private state: LayaLifecycle = 'unavailable';
  private engine: Laya | null = null;
  private loading?: Promise<void>;
  private prepareController?: AbortController;
  private readonly manifest: LayaModelManifest;
  private readonly fetchImpl: typeof fetch;
  private readonly onProgress?: LayaClientOptions['onProgress'];

  constructor(private readonly options: LayaClientOptions = { cacheDir: '' }) {
    this.manifest = options.manifest ?? LAYA_ENGLISH_MANIFEST;
    validateLayaManifest(this.manifest);
    this.model = this.manifest.id;
    this.version = this.manifest.revision;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.onProgress = options.onProgress;
  }

  public get lifecycle(): LayaLifecycle {
    return this.state;
  }

  public async prepare(signal?: AbortSignal): Promise<{ success: boolean; state: LayaLifecycle; error?: string }> {
    try {
      this.prepareController = new AbortController();
      if (signal) signal.addEventListener('abort', () => this.prepareController?.abort(), { once: true });
      await this.ensureReady(this.prepareController.signal);
      return { success: true, state: this.state };
    } catch (error) {
      return { success: false, state: this.state, error: String(error) };
    } finally {
      this.prepareController = undefined;
    }
  }

  public cancelPrepare(): void {
    this.prepareController?.abort();
  }

  public async decide(request: DecisionRequest): Promise<DecisionResponse> {
    if (request.instructionLanguage !== 'en') throw new Error('Laya requires English instructions');
    await this.ensureReady(request.signal);
    if (!this.engine) throw new Error('Laya engine is not ready');
    const started = Date.now();
    const questions = Object.fromEntries(Object.entries(request.questions).map(([key, question]) => [key, this.toLayaQuestion(question)]));
    const result = await this.engine.systemOne(request.state, questions as Record<string, LayaChoiceQuestion | LayaScoreQuestion | LayaNoulQuestion>);
    return normalizeLayaResult(result as SystemOneResult<Record<string, Question>>, this.model, this.version, Date.now() - started);
  }

  private isChatOpen = false;

  public setChatOpen(open: boolean): void {
    this.isChatOpen = open;
  }

  public isChatActive(): boolean {
    return this.isChatOpen;
  }

  public async unload(force = false): Promise<void> {
    if (this.isChatOpen && !force) {
      console.log('[Laya] 🛑 Descarregamento ignorado: chat do agente está aberto.');
      return;
    }
    if (!this.engine) return;
    this.transition('unloading');
    await this.engine.close();
    this.engine = null;
    this.transition('unavailable');
  }

  private toLayaQuestion(question: DecisionRequest['questions'][string]): LayaChoiceQuestion | LayaScoreQuestion | LayaNoulQuestion {
    if (question.type === 'choice') return { type: 'choice', instructions: question.instructions, criteria: question.options };
    if (question.type === 'score') return { type: 'score', instructions: question.instructions, criteria: question.criteria };
    return { type: 'noul', instructions: question.instructions };
  }

  private async ensureReady(signal?: AbortSignal): Promise<void> {
    if (this.engine) return;
    if (this.loading) return this.loading;
    this.loading = this.load(signal).finally(() => { this.loading = undefined; });
    return this.loading;
  }

  private async load(signal?: AbortSignal): Promise<void> {
    try {
      const modelDir = await this.ensureBundle(signal);
      this.transition('loading');
      const module = await dynamicImport();
      // ONNX runs off the Electron event loop. Keep its CPU pool bounded so
      // background warmup/inference cannot monopolize the machine's cores.
      this.engine = await module.Laya.load({
        modelDir,
        executionProviders: ['cpu'],
        sessionOptions: { intraOpNumThreads: 2, interOpNumThreads: 1 },
      });
      this.transition('ready');
    } catch (error) {
      this.transition('error');
      throw error;
    }
  }

  public async isDownloaded(): Promise<boolean> {
    try {
      const modelDir = path.join(this.options.cacheDir, this.manifest.id, this.manifest.revision);
      const allPresent = await Promise.all(this.manifest.artifacts.map(async (artifact) => {
        try {
          const stat = await fs.stat(path.join(modelDir, artifact.path));
          return stat.size === artifact.sizeBytes;
        } catch { return false; }
      }));
      return allPresent.every(Boolean);
    } catch {
      return false;
    }
  }

  private async ensureBundle(signal?: AbortSignal): Promise<string> {
    const modelDir = path.join(this.options.cacheDir, this.manifest.id, this.manifest.revision);
    await fs.mkdir(path.join(modelDir, 'tokenizer'), { recursive: true });
    const allPresent = await Promise.all(this.manifest.artifacts.map(async (artifact) => {
      try {
        const stat = await fs.stat(path.join(modelDir, artifact.path));
        return stat.size === artifact.sizeBytes && (await this.hashFile(path.join(modelDir, artifact.path))) === artifact.sha256;
      } catch { return false; }
    }));
    if (allPresent.every(Boolean)) return modelDir;
    this.transition('downloading');
    for (const artifact of this.manifest.artifacts) await this.downloadArtifact(modelDir, artifact, signal);
    this.transition('verifying');
    for (const artifact of this.manifest.artifacts) {
      const target = path.join(modelDir, artifact.path);
      if ((await fs.stat(target)).size !== artifact.sizeBytes || (await this.hashFile(target)) !== artifact.sha256) throw new Error(`Laya artifact integrity check failed: ${artifact.path}`);
    }
    return modelDir;
  }

  private async downloadArtifact(modelDir: string, artifact: LayaArtifact, signal?: AbortSignal): Promise<void> {
    const target = path.join(modelDir, artifact.path);
    const temporary = `${target}.partial`;
    await fs.rm(temporary, { force: true });
    const response = await this.fetchImpl(artifactUrl(this.manifest, artifact), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 OyvyoBrowser/1.0',
        'Accept': '*/*',
      },
      signal,
    });
    if (!response.ok || !response.body) throw new Error(`Unable to download Laya artifact: ${artifact.path} (${response.status})`);
    let received = 0;
    let lastProgressTime = 0;
    let lastPercent = -1;
    const progress = new Transform({
      transform: (chunk: Buffer, _encoding, callback) => {
        received += chunk.length;
        const percent = Math.round((received / artifact.sizeBytes) * 100);
        const now = Date.now();
        if (now - lastProgressTime > 300 || percent !== lastPercent) {
          lastProgressTime = now;
          lastPercent = percent;
          this.onProgress?.({ state: 'downloading', file: artifact.path, received, total: artifact.sizeBytes });
        }
        callback(null, chunk);
      },
    });
    try {
      await pipeline(
        Readable.fromWeb(response.body as import('stream/web').ReadableStream),
        progress,
        fsSync.createWriteStream(temporary, { flags: 'wx' }),
      );
      if (received !== artifact.sizeBytes) {
        throw new Error(`Laya artifact size mismatch: ${artifact.path} (${received}/${artifact.sizeBytes})`);
      }
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
    await fs.rename(temporary, target);
    this.onProgress?.({ state: 'downloading', file: artifact.path, received: artifact.sizeBytes, total: artifact.sizeBytes });
  }

  private async hashFile(filePath: string): Promise<string> {
    const hash = crypto.createHash('sha256');
    await new Promise<void>((resolve, reject) => {
      const stream = fsSync.createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve());
      stream.on('error', reject);
    });
    return hash.digest('hex');
  }

  private transition(next: LayaLifecycle): void {
    assertLayaLifecycleTransition(this.state, next);
    this.state = next;
    this.onProgress?.({ state: next });
  }
}
