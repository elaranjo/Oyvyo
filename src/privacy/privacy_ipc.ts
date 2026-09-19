import { ipcMain, type Session } from 'electron';
import { dataInventoryService } from './data_inventory';
import { dataCleanerService, type DataCleanerOptions } from './data_cleaner';
import { cookiePolicyService } from './cookie_policy';
import { validatePartition, canonicalizeOrigin } from '../permissions/origin_resolver';
import { validateIpcSender } from '../security/ipc_contracts';

export interface PrivacyIpcDeps {
  getSessionForPartition: (partition: string) => Session | undefined;
  getMainWindowWebContentsId?: () => number | undefined;
}

export function registerPrivacyIpc(deps: PrivacyIpcDeps): void {
  const { getSessionForPartition, getMainWindowWebContentsId } = deps;

  // 1. Get site data inventory
  ipcMain.handle('privacy-data-inventory', async (event, payload: { partition?: string }) => {
    const authorizedId = getMainWindowWebContentsId?.();
    if (!validateIpcSender(event.sender, authorizedId)) {
      return { success: false, error: 'UNAUTHORIZED_SENDER' };
    }

    const partition = payload?.partition || 'default';
    if (!validatePartition(partition)) {
      return { success: false, error: 'INVALID_PARTITION' };
    }

    const sess = getSessionForPartition(partition);
    if (!sess) {
      return { success: false, error: 'SESSION_NOT_FOUND' };
    }

    try {
      const inventory = await dataInventoryService.buildInventory(sess, partition);
      return { success: true, inventory };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  });

  // 2. Clear site data
  ipcMain.handle(
    'privacy-data-clear',
    async (
      event,
      payload: {
        origin?: string;
        categories?: string[];
        timeframe?: string;
        partition?: string;
        preservePreferences?: boolean;
      }
    ) => {
      const authorizedId = getMainWindowWebContentsId?.();
      if (!validateIpcSender(event.sender, authorizedId)) {
        return { success: false, error: 'UNAUTHORIZED_SENDER' };
      }

      const partition = payload?.partition || 'default';
      if (!validatePartition(partition)) {
        return { success: false, error: 'INVALID_PARTITION' };
      }

      if (payload?.origin) {
        const canonical = canonicalizeOrigin(payload.origin);
        if (!canonical) {
          return { success: false, error: 'INVALID_ORIGIN' };
        }
      }

      const sess = getSessionForPartition(partition);
      if (!sess) {
        return { success: false, error: 'SESSION_NOT_FOUND' };
      }

      const validCategories = ['cookies', 'cache', 'storage', 'service_workers'] as const;
      const categories = (payload?.categories || []).filter((c): c is any =>
        validCategories.includes(c as any)
      );

      if (categories.length === 0) {
        return { success: false, error: 'NO_VALID_CATEGORIES' };
      }

      const options: DataCleanerOptions = {
        origin: payload.origin,
        categories,
        timeframe: (payload.timeframe as any) || 'all',
        preservePreferences: payload.preservePreferences ?? true,
      };

      try {
        const result = await dataCleanerService.clearData(sess, partition, options);
        return { success: true, result };
      } catch (err) {
        return { success: false, error: String(err) };
      }
    }
  );

  // 3. Get Cookie Policy
  ipcMain.handle('privacy-cookie-policy-get', async (event, _payload: { partition?: string }) => {
    const authorizedId = getMainWindowWebContentsId?.();
    if (!validateIpcSender(event.sender, authorizedId)) {
      return { success: false, error: 'UNAUTHORIZED_SENDER' };
    }

    return {
      success: true,
      blockThirdPartyCookies: cookiePolicyService.isBlockThirdPartyEnabled(),
    };
  });

  // 4. Set Cookie Policy
  ipcMain.handle(
    'privacy-cookie-policy-set',
    async (
      event,
      payload: { blockThirdPartyCookies?: boolean; partition?: string }
    ) => {
      const authorizedId = getMainWindowWebContentsId?.();
      if (!validateIpcSender(event.sender, authorizedId)) {
        return { success: false, error: 'UNAUTHORIZED_SENDER' };
      }

      if (typeof payload?.blockThirdPartyCookies !== 'boolean') {
        return { success: false, error: 'INVALID_PARAMETERS' };
      }

      cookiePolicyService.setBlockThirdParty(payload.blockThirdPartyCookies);
      return {
        success: true,
        blockThirdPartyCookies: cookiePolicyService.isBlockThirdPartyEnabled(),
      };
    }
  );
}
