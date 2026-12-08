import type { RustSidecarClient } from '../core/rust_sidecar_client';
import { providerModelFingerprint } from '../core/rust_sidecar_client';
import type { AttachmentDestination } from './contracts';
import { AttachmentError } from './limits';
import type { ReadingNeed } from './route';
import { capabilityFailure, effectiveAttachmentCapability, type AttachmentClient } from './runtime';

type DiscoveryClient = AttachmentClient & Pick<RustSidecarClient, 'listProviderModels'>;

// One bounded discovery per user request. A later request may try again after
// credentials, provider inventory or the effective capability have changed.
export class AttachmentReaderDiscovery {
  private inventory?: Promise<string[]>;
  private readonly readers = new Map<ReadingNeed, Promise<AttachmentDestination>>();
  private readonly deadline = AbortSignal.timeout(45_000);
  private readonly signal: AbortSignal;
  private probesRemaining = 8;

  constructor(
    private readonly client: DiscoveryClient,
    private readonly preferred: AttachmentDestination,
    signal: AbortSignal,
    private readonly current: () => void
  ) {
    this.signal = AbortSignal.any([signal, this.deadline]);
  }

  resolve(mode: ReadingNeed): Promise<AttachmentDestination> {
    const existing = this.readers.get(mode);
    if (existing) return existing;
    const result = this.find(mode);
    this.readers.set(mode, result);
    return result;
  }

  private async find(mode: ReadingNeed): Promise<AttachmentDestination> {
    let inconclusive = false;
    const tryReader = async (model: string) => {
      this.signal.throwIfAborted();
      this.current();
      const destination = { ...this.preferred, model };
      if (--this.probesRemaining < 0) throw new AttachmentError('ATTACHMENT_DISCOVERY_LIMIT');
      try {
        const cap = await effectiveAttachmentCapability(
          this.client,
          destination,
          mode,
          this.signal,
          this.current
        );
        if (
          cap.fingerprint !== providerModelFingerprint(destination.provider, model, destination.endpoint) ||
          cap.profile_id !== destination.profile_id ||
          cap.revision !== destination.revision ||
          cap.mode !== mode ||
          cap.expires_at_ms <= Date.now()
        )
          throw new AttachmentError('CAPABILITY_UNAVAILABLE');
        if (cap.state === 'verified' && cap.proof_id) return destination;
        if (cap.state !== 'incompatible') inconclusive = true;
      } catch (error) {
        if (!(error instanceof AttachmentError) || error.message !== 'MODEL_REPRESENTATION_UNAVAILABLE')
          throw error;
      }
    };

    try {
      const preferred = await tryReader(this.preferred.model);
      if (preferred) return preferred;
      this.inventory ??= this.client.listProviderModels(
        this.preferred.provider,
        this.preferred.endpoint,
        this.signal
      );
      const inventory = await this.inventory;
      const candidates = new Set(
        inventory.filter((model) => model.trim() && model.length <= 256 && model !== this.preferred.model)
      );
      for (const model of candidates) {
        const destination = await tryReader(model);
        if (destination) return destination;
      }
      throw new AttachmentError(
        inconclusive
          ? 'ATTACHMENT_CAPABILITY_UNCONFIRMED'
          : mode === 'visual'
            ? 'NO_VISUAL_ATTACHMENT_READER'
            : 'NO_TEXT_ATTACHMENT_READER'
      );
    } catch (error) {
      if (this.deadline.aborted) throw new AttachmentError('PROVIDER_TIMEOUT');
      if (error instanceof AttachmentError) throw error;
      throw new AttachmentError(capabilityFailure(error));
    }
  }
}
