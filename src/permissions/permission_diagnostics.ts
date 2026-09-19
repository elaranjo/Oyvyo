import type {
  PermissionCapability,
  PermissionDecision,
  RedactedPermissionDiagnostic,
} from './types';
import { canonicalizeOrigin } from './origin_resolver';

export class PermissionDiagnosticsService {
  private diagnosticLogs: RedactedPermissionDiagnostic[] = [];
  private maxLogs = 500;

  /**
   * Records a sanitized diagnostic event for a permission check or request.
   * Strips all private data (query strings, hashes, media streams, coordinates, clipboard text).
   */
  public recordEvent(entry: {
    capability: PermissionCapability | 'unknown';
    rawUrlOrOrigin: string;
    partition: string;
    decision: PermissionDecision | 'deny-invalid-context' | 'deny-unsupported' | 'deny-missing-gesture' | 'expired';
    reason?: string;
  }): RedactedPermissionDiagnostic {
    const isPrivate = entry.partition.startsWith('private');
    const canonical = canonicalizeOrigin(entry.rawUrlOrOrigin);

    // Redact origin in private partition or fallback to generic sanitized host
    const sanitizedOrigin = isPrivate
      ? '[private-origin-redacted]'
      : (canonical ?? '[invalid-origin]');

    const sanitizedPartition = isPrivate
      ? 'private'
      : entry.partition;

    const event: RedactedPermissionDiagnostic = {
      timestamp: new Date().toISOString(),
      capability: entry.capability,
      origin: sanitizedOrigin,
      partition: sanitizedPartition,
      decision: entry.decision,
      reason: entry.reason,
    };

    this.diagnosticLogs.push(event);
    if (this.diagnosticLogs.length > this.maxLogs) {
      this.diagnosticLogs.shift();
    }

    return event;
  }

  public getRecentLogs(): readonly RedactedPermissionDiagnostic[] {
    return this.diagnosticLogs;
  }

  public clearLogs(): void {
    this.diagnosticLogs = [];
  }
}

export const permissionDiagnostics = new PermissionDiagnosticsService();
