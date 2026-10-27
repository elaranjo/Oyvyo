export type PrivacyDataCategory =
  | 'cookies'
  | 'cache'
  | 'storage'
  | 'service_workers';

export type TimeframeScope =
  | 'last-hour'
  | 'last-24h'
  | 'last-7d'
  | 'last-4w'
  | 'all';

export interface OriginDataSummary {
  origin: string;
  categories: PrivacyDataCategory[];
  cookieCount: number;
  approximateSizeBytes?: number;
}

export interface PrivacyInventoryResult {
  partition: string;
  origins: OriginDataSummary[];
  totalCacheSizeBytes: number;
  totalCookiesCount: number;
}

export interface CategoryCleanResult {
  category: PrivacyDataCategory;
  success: boolean;
  temporalPrecisionSupported: boolean;
  error?: string;
}

export interface PrivacyClearResult {
  partition: string;
  origin?: string;
  timeframe: TimeframeScope;
  categories: CategoryCleanResult[];
  preferencesPreserved: boolean;
}

export interface CookiePolicyConfig {
  blockThirdPartyCookies: boolean;
}
