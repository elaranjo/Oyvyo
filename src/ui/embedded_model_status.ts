export interface EmbeddedModelStatusResult {
  status: string;
  available?: boolean;
  progress?: {
    percentage?: number;
    percent?: number;
    status?: string;
  };
}

export interface EmbeddedModelStatusApi {
  getRustSidecarStatus(): Promise<{ state: string }>;
  getEmbeddedModelStatus(modelId: string): Promise<EmbeddedModelStatusResult>;
}

export async function loadEmbeddedModelStatus(
  api: EmbeddedModelStatusApi,
  modelId: string,
  options: {
    shouldContinue?: () => boolean;
    pause?: (milliseconds: number) => Promise<void>;
    readinessIntervalMs?: number;
    verificationIntervalMs?: number;
    maxReadinessChecks?: number;
    maxVerificationChecks?: number;
  } = {},
): Promise<EmbeddedModelStatusResult> {
  const shouldContinue = options.shouldContinue ?? (() => true);
  const pause = options.pause ?? ((milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds)));
  const readinessIntervalMs = options.readinessIntervalMs ?? 250;
  const verificationIntervalMs = options.verificationIntervalMs ?? 1_000;
  const maxReadinessChecks = options.maxReadinessChecks ?? 120;
  const maxVerificationChecks = options.maxVerificationChecks ?? 120;

  for (let attempt = 0; attempt < maxReadinessChecks; attempt += 1) {
    if (!shouldContinue()) return { status: 'loading' };
    const sidecar = await api.getRustSidecarStatus();
    if (sidecar.state === 'ready') break;
    if (['error', 'stopped', 'stopping'].includes(sidecar.state)) {
      return { status: 'error', available: false };
    }
    if (attempt === maxReadinessChecks - 1) return { status: 'loading' };
    await pause(readinessIntervalMs);
  }

  for (let attempt = 0; attempt < maxVerificationChecks; attempt += 1) {
    if (!shouldContinue()) return { status: 'loading' };
    const result = await api.getEmbeddedModelStatus(modelId);
    if (result.status !== 'verifying' || attempt === maxVerificationChecks - 1) return result;
    await pause(verificationIntervalMs);
  }

  return { status: 'verifying' };
}
