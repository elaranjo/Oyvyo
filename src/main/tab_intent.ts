import { getNavigableUrl, resolveOmniboxInput } from '../navigation/input_resolver';
import type { TabActivationMode } from './tab_domain';

export interface TabOpenIntent {
  requestId?: string;
  url: string;
  openerTabId?: string;
  activation?: TabActivationMode;
  targetWindowId?: string;
}

export interface NormalizedTabOpenIntent extends Omit<TabOpenIntent, 'url' | 'activation'> {
  url: string;
  activation: TabActivationMode;
}

export interface IntentResult {
  success: boolean;
  intent?: NormalizedTabOpenIntent;
  error?: 'INVALID_ARGUMENT' | 'INVALID_DESTINATION' | 'WINDOW_UNAVAILABLE';
}

export function normalizeTabOpenIntent(input: unknown): IntentResult {
  if (!input || typeof input !== 'object') return { success: false, error: 'INVALID_ARGUMENT' };
  const raw = input as Partial<TabOpenIntent>;
  if (typeof raw.url !== 'string' || !raw.url.trim()) return { success: false, error: 'INVALID_DESTINATION' };
  if (raw.activation !== undefined && raw.activation !== 'foreground' && raw.activation !== 'background') {
    return { success: false, error: 'INVALID_ARGUMENT' };
  }
  const destination = getNavigableUrl(resolveOmniboxInput(raw.url));
  if (!destination) return { success: false, error: 'INVALID_DESTINATION' };
  return {
    success: true,
    intent: {
      requestId: typeof raw.requestId === 'string' && raw.requestId.trim() ? raw.requestId.trim() : undefined,
      url: destination,
      openerTabId: typeof raw.openerTabId === 'string' ? raw.openerTabId : undefined,
      activation: raw.activation ?? 'foreground',
      targetWindowId: typeof raw.targetWindowId === 'string' ? raw.targetWindowId : undefined,
    },
  };
}

export class TabIntentDeduper<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number }>();
  constructor(private readonly ttlMs = 5_000, private readonly now: () => number = () => Date.now()) {}

  public get(requestId?: string): T | undefined {
    if (!requestId) return undefined;
    const entry = this.entries.get(requestId);
    if (!entry || entry.expiresAt < this.now()) {
      if (entry) this.entries.delete(requestId);
      return undefined;
    }
    return entry.value;
  }

  public set(requestId: string | undefined, value: T): void {
    if (!requestId) return;
    this.entries.set(requestId, { value, expiresAt: this.now() + this.ttlMs });
  }

  public clear(): void {
    this.entries.clear();
  }
}
