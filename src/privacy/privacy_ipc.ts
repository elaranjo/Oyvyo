import { ipcMain, type Session } from 'electron';
import { dataInventoryService } from './data_inventory';
import { dataCleanerService, type DataCleanerOptions } from './data_cleaner';
import { cookiePolicyService } from './cookie_policy';
import { validatePartition, canonicalizeOrigin } from '../permissions/origin_resolver';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import {
  hasOnlyIpcKeys,
  isIpcRecord,
  validatePrivacyClearRequest,
  validatePrivacyInventoryRequest,
} from '../security/ipc_payload_schemas';
import type { ProfileContext } from '../profiles/schemas';

export interface PrivacyIpcDeps {
  getSessionForPartition: (partition: string) => Session | undefined;
  getCookiePolicyForProfile?: (context: ProfileContext) => Promise<boolean>;
  setCookiePolicyForProfile?: (context: ProfileContext, enabled: boolean) => Promise<void>;
  getMainWindowWebContentsId?: () => number | undefined;
}

export function registerPrivacyIpc(deps: PrivacyIpcDeps): void {
  const { getSessionForPartition } = deps;
  const resolveCallerContext = (event: Electron.IpcMainInvokeEvent, requested?: unknown) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return null;
    const { context } = caller;
    if (requested !== undefined && requested !== context.partition && !(requested === 'default' && context.isDefault)) return null;
    return { caller, context };
  };

  // 1. Get site data inventory
  ipcMain.handle('privacy-data-inventory', async (event, payload: { partition?: string }) => {
    if (!validatePrivacyInventoryRequest(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
    const resolved = resolveCallerContext(event, payload?.partition);
    if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const { caller, context } = resolved;
    const partition = context.partition;
    if (!validatePartition(partition)) {
      return { success: false, error: 'INVALID_PARTITION' };
    }

    const sess = getSessionForPartition(partition);
    if (!sess) {
      return { success: false, error: 'SESSION_NOT_FOUND' };
    }

    try {
      const inventory = await dataInventoryService.buildInventory(sess, partition);
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, inventory };
    } catch (err) {
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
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
      if (!validatePrivacyClearRequest(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
      const resolved = resolveCallerContext(event, payload?.partition);
      if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const { caller, context } = resolved;
      const partition = context.partition;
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

      const categories = payload.categories! as DataCleanerOptions['categories'];

      const options: DataCleanerOptions = {
        origin: payload.origin,
        categories,
        timeframe: (payload.timeframe as any) || 'all',
        preservePreferences: payload.preservePreferences ?? true,
      };

      try {
        const result = await dataCleanerService.clearData(sess, partition, options);
        if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
        return { success: true, result };
      } catch (err) {
        if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
        return { success: false, error: String(err) };
      }
    }
  );

  // 3. Get Cookie Policy
  ipcMain.handle('privacy-cookie-policy-get', async (event) => {
    const resolved = resolveCallerContext(event);
    if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    const { caller, context } = resolved;

    let blockThirdPartyCookies = cookiePolicyService.isBlockThirdPartyEnabled(context.partition);
    try {
      if (deps.getCookiePolicyForProfile) blockThirdPartyCookies = await deps.getCookiePolicyForProfile(context);
    } catch {
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: false, error: 'SETTINGS_UNAVAILABLE' };
    }
    if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
    cookiePolicyService.setBlockThirdParty(blockThirdPartyCookies, context.partition);

    return {
      success: true,
      blockThirdPartyCookies,
    };
  });

  // 4. Set Cookie Policy
  ipcMain.handle(
    'privacy-cookie-policy-set',
    async (
      event,
      payload: { blockThirdPartyCookies?: boolean; partition?: string }
    ) => {
      if (!isIpcRecord(payload) || !hasOnlyIpcKeys(payload, ['blockThirdPartyCookies', 'partition']) ||
          typeof payload.blockThirdPartyCookies !== 'boolean' ||
          (payload.partition !== undefined && (typeof payload.partition !== 'string' || payload.partition.length > 256))) {
        return { success: false, error: 'INVALID_ARGUMENT' };
      }
      const resolved = resolveCallerContext(event, payload?.partition);
      if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const { caller, context } = resolved;

      try {
        if (deps.setCookiePolicyForProfile) {
          await deps.setCookiePolicyForProfile(context, payload.blockThirdPartyCookies);
        }
      } catch {
        if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
        return { success: false, error: 'SETTINGS_WRITE_FAILED' };
      }
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      cookiePolicyService.setBlockThirdParty(payload.blockThirdPartyCookies, context.partition);
      return {
        success: true,
        blockThirdPartyCookies: cookiePolicyService.isBlockThirdPartyEnabled(context.partition),
      };
    }
  );
}
