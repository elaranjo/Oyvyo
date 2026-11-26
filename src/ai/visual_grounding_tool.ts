import { modelAbortError } from './model_abort';
import { capturePngFitsLimits } from '../core/capture_png';
import type { ModelClient } from "./model_client";

export interface VisualGroundingResult {
  x: number;
  y: number;
  confidence: number;
  executionTimeMs: number;
}

interface GroundingLimits { maxBytes: number; maxWidth: number; maxHeight: number; maxPayloadBytes: number; }
const DEFAULT_GROUNDING_LIMITS: GroundingLimits = {
  maxBytes: 3 * 1024 * 1024, maxWidth: 1920, maxHeight: 1200, maxPayloadBytes: 5 * 1024 * 1024,
};

/** Ground one frame; never invent coordinates when vision is unavailable. */
export class VisualGroundingTool {
  private modelClient?: ModelClient;
  private panelOpen = false;
  public setAgentPanelState(open: boolean, client?: ModelClient): void {
    this.panelOpen = open;
    this.modelClient = open ? client : undefined;
  }
  public get isLoaded(): boolean {
    return this.panelOpen && Boolean(this.modelClient);
  }

  public async groundElement(
    cdp: {
      Page: { captureScreenshot(): Promise<{ data: string }> };
      Runtime: {
        evaluate(args: {
          expression: string;
          returnByValue: boolean;
        }): Promise<{ result: { value: any } }>;
      };
    },
    description: string,
    options: { signal?: AbortSignal; limits?: GroundingLimits } = {}
  ): Promise<VisualGroundingResult> {
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (!this.isLoaded || !this.modelClient)
      throw new Error("Visual model is not loaded. Abra o painel do agente.");
    const limits = options.limits ?? DEFAULT_GROUNDING_LIMITS;
    if (![limits.maxBytes, limits.maxWidth, limits.maxHeight, limits.maxPayloadBytes].every(value => Number.isSafeInteger(value) && value > 0))
      throw new Error('Invalid grounding capture limits.');
    const start = Date.now();
    const viewport = (
      await cdp.Runtime.evaluate({
        expression: "({ width: innerWidth, height: innerHeight })",
        returnByValue: true
      })
    ).result.value;
    if (!Number.isFinite(viewport?.width) || !Number.isFinite(viewport?.height) || viewport.width <= 0 || viewport.height <= 0) throw new Error("Viewport inválido.");
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    // The host supplies a frame with its own presentation overlays excluded.
    // A page DOM ID cannot authorize this tool to hide or restore a node.
    const { data } = await cdp.Page.captureScreenshot();
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    if (!capturePngFitsLimits(data, limits)) throw new Error("Grounding screenshot unavailable or exceeds capture limits.");
    const prompt = `Based on the screenshot, find: ${description}. Return only the center point as [x, y], normalized from 0 to 1. If the element is absent, return null.`;
    if (Buffer.byteLength(data, 'utf8') + Buffer.byteLength(prompt, 'utf8') > limits.maxPayloadBytes)
      throw new Error('Grounding content exceeds payload limits.');
    const response = this.modelClient.analyzeImage
      ? await this.modelClient.analyzeImage(data, prompt, "showui-2b:grounding", { signal: options.signal })
      : await this.modelClient.chat({
          signal: options.signal,
          model: "showui-2b",
          messages: [{ role: "user", content: prompt }],
          images: [data]
        });
    if (options.signal?.aborted) throw modelAbortError(options.signal);
    const match = response.response.match(/\[\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\s*\]/);
    if (!match) throw new Error("ShowUI não localizou um ponto válido. Nenhum clique foi emitido.");
    const x = Number(match[1]);
    const y = Number(match[2]);
    if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n < 1))
      throw new Error("Coordenadas fora do viewport.");
    return {
      x: x * viewport.width,
      y: y * viewport.height,
      confidence: 0,
      executionTimeMs: Date.now() - start
    };
  }
}
