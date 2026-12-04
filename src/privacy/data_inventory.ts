import type { Session } from 'electron';
import type {
  OriginDataSummary,
  PrivacyDataCategory,
  PrivacyInventoryResult,
} from './types';
import { canonicalizeOrigin, validatePartition } from '../permissions/origin_resolver';
import { safeErrorNameForLog } from '../security/log_redaction';

export class DataInventoryService {
  /**
   * Scans a session to build a categorized site data inventory by canonical origin.
   * Does not load any origins or execute content scripts.
   */
  public async buildInventory(
    session: Session,
    partitionName = 'default'
  ): Promise<PrivacyInventoryResult> {
    if (!validatePartition(partitionName)) {
      throw new Error(`[DataInventoryService] Invalid partition '${partitionName}'.`);
    }

    const originsMap = new Map<string, { categories: Set<PrivacyDataCategory>; cookieCount: number; sizeBytes: number }>();
    let totalCacheSizeBytes = 0;
    let totalCookiesCount = 0;

    // 1. Enumerate cookies
    if (session?.cookies) {
      try {
        const cookies = await session.cookies.get({});
        totalCookiesCount = cookies.length;

        for (const cookie of cookies) {
          const rawDomain = (cookie.domain || '').replace(/^\./, '');
          const scheme = cookie.secure ? 'https:' : 'http:';
          const guessedOrigin = canonicalizeOrigin(`${scheme}//${rawDomain}`);
          const originKey = guessedOrigin || `https://${rawDomain}`;

          let entry = originsMap.get(originKey);
          if (!entry) {
            entry = { categories: new Set<PrivacyDataCategory>(['cookies']), cookieCount: 0, sizeBytes: 0 };
            originsMap.set(originKey, entry);
          }
          entry.cookieCount += 1;
          entry.categories.add('cookies');
          entry.sizeBytes += (cookie.name?.length || 0) + (cookie.value?.length || 0);
        }
      } catch (cookieErr) {
        console.warn('[DataInventoryService] Failed to read cookies:', safeErrorNameForLog(cookieErr));
      }
    }

    // 2. Query cache size
    if (typeof session?.getCacheSize === 'function') {
      try {
        totalCacheSizeBytes = await session.getCacheSize();
      } catch {
        // Cache size query unsupported or non-fatal
      }
    }

    const origins: OriginDataSummary[] = Array.from(originsMap.entries()).map(([origin, data]) => ({
      origin,
      categories: Array.from(data.categories),
      cookieCount: data.cookieCount,
      approximateSizeBytes: data.sizeBytes,
    }));

    return {
      partition: partitionName,
      origins,
      totalCacheSizeBytes,
      totalCookiesCount,
    };
  }
}

export const dataInventoryService = new DataInventoryService();
