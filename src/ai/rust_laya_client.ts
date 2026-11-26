import type { RustSidecarClient } from '../core/rust_sidecar_client';
import {
  type DecisionClient,
  type DecisionRequest,
  type DecisionResponse,
  DecisionNotReadyError,
  validateDecisionResponse,
} from './decision_client';

export type RustLayaLifecycle = 'unavailable' | 'warming' | 'downloading' | 'verifying' | 'loading' | 'ready' | 'error';
const SIDECAR_START_TIMEOUT_MS = 15_000;
const SIDECAR_START_POLL_MS = 100;

/** Electron-facing adapter for the permanent Laya service hosted in Rust. */
export class RustLayaDecisionClient implements DecisionClient {
  readonly model = 'laya-english';
  readonly version = '68f27dfe5a27a54fb2b1fefc432f43f972e90868';
  private state: RustLayaLifecycle = 'unavailable';
  private progressKey = '';
  private currentProgress: { file?: string; received?: number; total?: number; percent?: number } = {};

  constructor(
    private readonly getSidecar: () => RustSidecarClient | null,
    private readonly onProgress?: (event: { state: RustLayaLifecycle; error?: string; file?: string; received?: number; total?: number }) => void,
  ) {}

  get lifecycle(): RustLayaLifecycle { return this.state; }
  get progress(): { file?: string; received?: number; total?: number; percent?: number } { return { ...this.currentProgress }; }

  async prepare(): Promise<{ success: boolean; state: RustLayaLifecycle; error?: string }> {
    const sidecar = this.getSidecar();
    if (!sidecar) return { success: false, state: this.setState('unavailable'), error: 'Rust sidecar is not running' };
    try {
      // Sidecar startup is intentionally detached from Electron startup. Laya
      // preparation can race its hello handshake, so wait here (never in the
      // browser startup path) until the protocol is usable or startup fails.
      const startedAt = Date.now();
      while (sidecar.status.state === 'starting' || sidecar.status.state === 'stopped') {
        this.setState('warming');
        if (Date.now() - startedAt >= SIDECAR_START_TIMEOUT_MS) {
          throw new Error('Timed out waiting for Rust sidecar startup');
        }
        await new Promise((resolve) => setTimeout(resolve, SIDECAR_START_POLL_MS));
      }
      if (sidecar.status.state === 'error' || sidecar.status.state === 'stopping') {
        throw new Error(sidecar.status.error ?? `Rust sidecar is ${sidecar.status.state}`);
      }
      if (!sidecar.status.capabilities.includes('laya.permanent-decision')) {
        throw new Error('Rust sidecar does not provide Laya');
      }
      let status = await sidecar.prepareLaya();
      this.setState(status.state, status.error, status);
      // Keep model initialization asynchronous with respect to browser startup;
      // callers may await this from the agent UI without blocking navigation.
      for (let attempt = 0; status.state === 'loading' || status.state === 'downloading' || status.state === 'verifying'; attempt += 1) {
        if (attempt >= 300) throw new Error('Timed out waiting for Laya readiness');
        await new Promise((resolve) => setTimeout(resolve, 1000));
        status = await sidecar.getLayaStatus();
        this.setState(status.state, status.error, status);
      }
      if (status.state !== 'ready') return { success: false, state: this.state, error: status.error ?? 'Laya is unavailable' };
      return { success: true, state: this.state };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { success: false, state: this.setState('error', message), error: message };
    }
  }

  async decide(request: DecisionRequest): Promise<DecisionResponse> {
    if (request.instructionLanguage !== 'en') throw new Error('Laya requires English instructions');
    if (request.signal?.aborted) throw new Error('Laya decision was cancelled');
    if (['unavailable', 'warming', 'downloading', 'verifying', 'loading'].includes(this.state)) {
      throw new DecisionNotReadyError(`Laya is ${this.state}; use the gate fallback while it prepares`);
    }
    if (this.state !== 'ready') throw new Error(`Laya is ${this.state}`);
    const sidecar = this.getSidecar();
    if (!sidecar) throw new Error('Rust sidecar is not running');
    const result = await sidecar.decideWithLaya(request.state, request.questions as Record<string, unknown>, request.signal ? { signal: request.signal } : undefined);
    if (request.signal?.aborted) throw new Error('Laya decision was cancelled');
    const answers = Object.fromEntries(Object.entries(result.answers ?? {}).map(([key, answer]: [string, any]) => {
      const publicAnswer = { ...answer };
      delete publicAnswer.rl_agent;
      return [key, publicAnswer];
    }));
    const response: DecisionResponse = {
      answers,
      model: this.model,
      version: this.version,
      latencyMs: Number(result.latency_ms),
      inputTokens: Number(result.usage?.input_tokens),
    };
    return validateDecisionResponse(request, response);
  }

  /** Laya is a browser service and cannot be unloaded through the agent UI. */
  async unload(force?: boolean): Promise<void> { void force; }
  setChatOpen(open: boolean): void { void open; }
  isChatActive(): boolean { return false; }

  private setState(state: string, error?: string, progress?: { file?: string; received?: number; total?: number }): RustLayaLifecycle {
    const normalized = (['unavailable', 'warming', 'downloading', 'verifying', 'loading', 'ready', 'error'] as string[]).includes(state)
      ? state as RustLayaLifecycle
      : 'error';
    const key = `${normalized}:${progress?.file ?? ''}:${progress?.received ?? ''}:${progress?.total ?? ''}:${error ?? ''}`;
    if (this.state !== normalized || key !== this.progressKey) {
      this.state = normalized;
      this.progressKey = key;
      this.currentProgress = progress?.received !== undefined && progress.total
        ? { ...progress, percent: Math.min(100, Math.round((progress.received / progress.total) * 100)) }
        : {};
      this.onProgress?.({ state: normalized, error, ...this.currentProgress });
    }
    return this.state;
  }
}
