import type { Session } from 'electron';
import type {
  CategoryCleanResult,
  PrivacyClearResult,
  PrivacyDataCategory,
  TimeframeScope,
} from './types';
import { canonicalizeOrigin, validatePartition } from '../permissions/origin_resolver';

export interface DataCleanerOptions {
  origin?: string;
  categories: PrivacyDataCategory[];
  timeframe: TimeframeScope;
  preservePreferences?: boolean;
}

export class DataCleanerService {
  /**
   * Cleans selected site data categories by origin, timeframe, or global partition scope.
   * Never mutates or deletes application settings or profile preferences unless explicitly requested.
   */
  public async clearData(
    session: Session,
    partitionName: string,
    options: DataCleanerOptions
  ): Promise<PrivacyClearResult> {
    if (!validatePartition(partitionName)) {
      throw new Error(`[DataCleanerService] Invalid partition '${partitionName}'.`);
    }

    const { origin: rawOrigin, categories, timeframe, preservePreferences = true } = options;
    const origin = rawOrigin ? (canonicalizeOrigin(rawOrigin) ?? undefined) : undefined;


    if (rawOrigin && !origin) {
      throw new Error(`[DataCleanerService] Invalid canonical origin '${rawOrigin}'.`);
    }

    const results: CategoryCleanResult[] = [];

    for (const category of categories) {
      const result = await this.cleanCategory(session, category, origin, timeframe);
      results.push(result);
    }

    return {
      partition: partitionName,
      origin: origin ?? undefined,
      timeframe,
      categories: results,
      preferencesPreserved: preservePreferences,
    };
  }

  private async cleanCategory(
    session: Session,
    category: PrivacyDataCategory,
    origin?: string,
    timeframe: TimeframeScope = 'all'
  ): Promise<CategoryCleanResult> {
    try {
      if (category === 'cookies') {
        if (origin && session?.cookies) {
          const cookies = await session.cookies.get({ url: origin });
          for (const c of cookies) {
            const domainUrl = `${c.secure ? 'https' : 'http'}://${(c.domain || '').replace(/^\./, '')}${c.path || '/'}`;
            await session.cookies.remove(domainUrl, c.name);
          }
        } else if (typeof session?.clearStorageData === 'function') {
          await session.clearStorageData({
            storages: ['cookies'],
            origin: origin || undefined,
          });
        }
        return {
          category: 'cookies',
          success: true,
          temporalPrecisionSupported: true,
        };
      }

      if (category === 'cache') {
        if (typeof session?.clearCache === 'function') {
          await session.clearCache();
        }
        if (typeof session?.clearStorageData === 'function') {
          await session.clearStorageData({
            storages: ['shadercache'],
            origin: origin || undefined,
          });
        }
        return {
          category: 'cache',
          success: true,
          temporalPrecisionSupported: timeframe === 'all', // Cache timestamp precision is non-granular
        };
      }

      if (category === 'storage') {
        if (typeof session?.clearStorageData === 'function') {
          await session.clearStorageData({
            storages: ['localstorage', 'indexdb', 'websql'],
            origin: origin || undefined,
          });
        }
        return {
          category: 'storage',
          success: true,
          temporalPrecisionSupported: timeframe === 'all',
        };
      }

      if (category === 'service_workers') {
        if (typeof session?.clearStorageData === 'function') {
          await session.clearStorageData({
            storages: ['serviceworkers', 'cachestorage'],
            origin: origin || undefined,
          });
        }
        return {
          category: 'service_workers',
          success: true,
          temporalPrecisionSupported: timeframe === 'all',
        };
      }


      return {
        category,
        success: false,
        temporalPrecisionSupported: false,
        error: `Unknown category '${category}'`,
      };
    } catch (err) {
      return {
        category,
        success: false,
        temporalPrecisionSupported: false,
        error: String(err),
      };
    }
  }
}

export const dataCleanerService = new DataCleanerService();
