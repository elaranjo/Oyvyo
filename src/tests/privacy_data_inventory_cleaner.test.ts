import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DataInventoryService } from '../privacy/data_inventory';
import { DataCleanerService } from '../privacy/data_cleaner';

describe('Privacy Data Inventory & Cleaner (Group 5)', () => {
  let inventoryService: DataInventoryService;
  let cleanerService: DataCleanerService;
  let mockCookies: any[];
  let mockSession: any;

  beforeEach(() => {
    inventoryService = new DataInventoryService();
    cleanerService = new DataCleanerService();

    mockCookies = [
      { name: 'session_id', value: 'secret123', domain: 'example.com', path: '/', secure: true },
      { name: 'theme', value: 'dark', domain: 'example.com', path: '/', secure: true },
      { name: 'ad_track', value: 'tracker99', domain: '.adnetwork.net', path: '/', secure: false },
    ];

    mockSession = {
      cookies: {
        get: vi.fn(async () => mockCookies),
        remove: vi.fn(async (url: string, name: string) => {
          mockCookies = mockCookies.filter(c => c.name !== name);
        }),
      },
      getCacheSize: vi.fn(async () => 1024 * 1024 * 15), // 15 MB
      clearCache: vi.fn(async () => {}),
      clearStorageData: vi.fn(async () => {}),
    };
  });

  describe('Inventory Enumeration', () => {
    it('aggregates cookies by canonical origin with metrics without loading pages', async () => {
      const inventory = await inventoryService.buildInventory(mockSession, 'default');
      expect(inventory.partition).toBe('default');
      expect(inventory.totalCookiesCount).toBe(3);
      expect(inventory.totalCacheSizeBytes).toBe(15 * 1024 * 1024);

      const origins = inventory.origins.map(o => o.origin);
      expect(origins).toContain('https://example.com');
      expect(origins).toContain('http://adnetwork.net');

      const exampleSummary = inventory.origins.find(o => o.origin === 'https://example.com');
      expect(exampleSummary?.cookieCount).toBe(2);
      expect(exampleSummary?.categories).toContain('cookies');
    });

    it('does not log raw cookie API errors that may contain private data', async () => {
      const marker = 'SYNTHETIC_COOKIE_URL_TOKEN_592';
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      mockSession.cookies.get.mockRejectedValueOnce(new Error(`cookie failure https://private.test/?token=${marker}`));

      await inventoryService.buildInventory(mockSession, 'default');

      expect(warn).toHaveBeenCalledWith('[DataInventoryService] Failed to read cookies:', 'Error');
      expect(JSON.stringify(warn.mock.calls)).not.toContain(marker);
      warn.mockRestore();
    });
  });

  describe('Data Cleaning', () => {
    it('cleans cookies for a specific canonical origin', async () => {
      const cleanResult = await cleanerService.clearData(mockSession, 'default', {
        origin: 'https://example.com',
        categories: ['cookies'],
        timeframe: 'all',
      });

      expect(cleanResult.origin).toBe('https://example.com');
      expect(cleanResult.preferencesPreserved).toBe(true);
      expect(cleanResult.categories[0].category).toBe('cookies');
      expect(cleanResult.categories[0].success).toBe(true);
      expect(cleanResult.categories[0].temporalPrecisionSupported).toBe(true);

      expect(mockSession.cookies.remove).toHaveBeenCalled();
    });

    it('cleans cache and reports temporal precision limitation when timeframe is not all', async () => {
      const cleanResult = await cleanerService.clearData(mockSession, 'default', {
        categories: ['cache', 'storage'],
        timeframe: 'last-hour',
      });

      expect(cleanResult.categories.length).toBe(2);
      const cacheRes = cleanResult.categories.find(c => c.category === 'cache');
      const storageRes = cleanResult.categories.find(c => c.category === 'storage');

      expect(cacheRes?.success).toBe(true);
      expect(cacheRes?.temporalPrecisionSupported).toBe(false); // Cache doesn't support 1-hour precision
      expect(storageRes?.success).toBe(true);
      expect(storageRes?.temporalPrecisionSupported).toBe(false);
    });

    it('never removes global application settings and reports explicit preserved flag', async () => {
      const cleanResult = await cleanerService.clearData(mockSession, 'default', {
        categories: ['cookies', 'cache', 'storage', 'service_workers'],
        timeframe: 'all',
        preservePreferences: true,
      });

      expect(cleanResult.preferencesPreserved).toBe(true);
      expect(cleanResult.categories.every(c => c.success)).toBe(true);
    });
  });
});
