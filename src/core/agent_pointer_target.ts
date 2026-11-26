import type { Client } from 'chrome-remote-interface';

export type AgentPointerReference = Readonly<{ x: number; y: number }>;
export interface PointerHit { backendNodeId: number; frameId: string; border: number[]; }

/** Backend hit identity is a late guard, never a selector or permission. No DOM
 * objects, page strings or remote object groups are retained by these leases. */
export class AgentPointerTargets {
  private readonly references = new WeakMap<AgentPointerReference, { client: Client; hit: PointerHit; valid: () => Promise<boolean>; readHit: (point: AgentPointerReference) => Promise<PointerHit | undefined> }>();

  private async read(point: AgentPointerReference, valid: () => Promise<boolean>, readHit: (point: AgentPointerReference) => Promise<PointerHit | undefined>): Promise<PointerHit | undefined> {
    try {
      if (!await valid()) return undefined;
      const hit = await readHit(point);
      if (!hit || !Number.isSafeInteger(hit.backendNodeId) || hit.backendNodeId <= 0 || !hit.frameId ||
          hit.border.length !== 8 || !hit.border.every(Number.isFinite) || !await valid()) return undefined;
      return { ...hit, border: [...hit.border] };
    } catch { return undefined; }
  }

  public async capture(client: Client, point: { x: number; y: number }, valid: () => Promise<boolean>, readHit: (point: AgentPointerReference) => Promise<PointerHit | undefined>): Promise<AgentPointerReference | undefined> {
    if (![point.x, point.y].every(value => Number.isFinite(value) && Number.isSafeInteger(Math.floor(value)) && value >= 0)) return undefined;
    const reference = Object.freeze({ x: point.x, y: point.y });
    const hit = await this.read(reference, valid, readHit);
    if (!hit) return undefined;
    this.references.set(reference, { client, hit, valid, readHit });
    return reference;
  }

  public async isCurrent(client: Client, reference: AgentPointerReference): Promise<boolean> {
    const lease = this.references.get(reference);
    if (!lease || lease.client !== client) return false;
    const hit = await this.read(reference, lease.valid, lease.readHit);
    return Boolean(hit && hit.backendNodeId === lease.hit.backendNodeId && hit.frameId === lease.hit.frameId &&
      hit.border.every((value, i) => Math.abs(value - lease.hit.border[i]) < 0.5));
  }
}
