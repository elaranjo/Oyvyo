import { ipcMain } from 'electron';
import {
  type PermissionCapability,
  type PermissionDecision,
  isSupportedCapability,
} from './types';
import { canonicalizeOrigin, validatePartition } from './origin_resolver';
import type { SitePermissionBroker } from './permission_broker';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import {
  validateSitePermissionMutation,
  validateSitePermissionOriginQuery,
  validateSitePermissionPromptResolution,
} from '../security/ipc_payload_schemas';

export interface SitePermissionIpcDeps {
  broker: SitePermissionBroker;
  /** @deprecated Registered window ownership is authoritative; retained for source compatibility. */
  getMainWindowWebContentsId?: () => number | undefined;
  onActiveStreamRevoked?: (origin: string, capability: PermissionCapability, partition: string) => void;
}

/**
 * Registers secure, sender-validated IPC handlers for site permission queries, prompt resolution, and revocation.
 */
export function registerSitePermissionIpc(deps: SitePermissionIpcDeps): void {
  const { broker, onActiveStreamRevoked } = deps;
  const resolveCallerPartition = (event: Electron.IpcMainInvokeEvent, requested?: unknown) => {
    const caller = resolveTrustedBrowserCaller(event);
    if (!caller) return null;
    const { context } = caller;
    if (requested !== undefined && requested !== context.partition && !(requested === 'default' && context.isDefault)) return null;
    return { caller, partition: context.partition };
  };

  // 1. Resolve pending permission prompt from chrome UI
  ipcMain.handle(
    'site-permission-prompt-resolve',
    async (
      event,
      payload: { requestId?: string; decision?: PermissionDecision }
    ) => {
      if (!validateSitePermissionPromptResolution(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
      const resolved = resolveCallerPartition(event);
      if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const { caller, partition } = resolved;

      const validDecisions = ['allow-once', 'allow-always', 'deny'];
      const decision = payload.decision as PermissionDecision;
      if (!validDecisions.includes(decision)) return { success: false, error: 'INVALID_DECISION' };

      const success = await broker.resolvePrompt(payload.requestId!, decision, partition);
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success };
    }
  );

  // 2. Get permissions for a specific origin and partition
  ipcMain.handle(
    'site-permission-get-for-origin',
    async (
      event,
      payload: { origin?: string; partition?: string }
    ) => {
      if (!validateSitePermissionOriginQuery(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
      const resolved = resolveCallerPartition(event, payload?.partition);
      if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const { caller, partition } = resolved;
      if (!validatePartition(partition)) {
        return { success: false, error: 'INVALID_PARTITION' };
      }

      const origin = canonicalizeOrigin(payload?.origin || '');
      if (!origin) {
        return { success: false, error: 'INVALID_ORIGIN' };
      }

      const store = broker.getStore();
      const records = await store.listDecisions(partition, origin);
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, origin, partition, permissions: records };
    }
  );

  // 3. Set permission decision for an origin
  ipcMain.handle(
    'site-permission-set-for-origin',
    async (
      event,
      payload: {
        origin?: string;
        partition?: string;
        capability?: string;
        decision?: PermissionDecision;
      }
    ) => {
      if (!validateSitePermissionMutation(payload, true)) return { success: false, error: 'INVALID_ARGUMENT' };
      const resolved = resolveCallerPartition(event, payload?.partition);
      if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const { caller, partition } = resolved;
      if (!validatePartition(partition)) {
        return { success: false, error: 'INVALID_PARTITION' };
      }

      const origin = canonicalizeOrigin(payload?.origin || '');
      if (!origin) {
        return { success: false, error: 'INVALID_ORIGIN' };
      }

      if (!payload?.capability || !isSupportedCapability(payload.capability)) {
        return { success: false, error: 'UNSUPPORTED_CAPABILITY' };
      }

      const validDecisions = ['allow-once', 'allow-always', 'deny'];
      if (!payload?.decision || !validDecisions.includes(payload.decision)) {
        return { success: false, error: 'INVALID_DECISION' };
      }

      const store = broker.getStore();
      await store.setDecision(partition, origin, payload.capability, payload.decision);

      if (payload.decision === 'deny' && (payload.capability === 'camera' || payload.capability === 'microphone')) {
        onActiveStreamRevoked?.(origin, payload.capability, partition);
      }

      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true };
    }
  );

  // 4. Revoke a permission for an origin
  ipcMain.handle(
    'site-permission-revoke',
    async (
      event,
      payload: { origin?: string; partition?: string; capability?: string }
    ) => {
      if (!validateSitePermissionMutation(payload, false)) return { success: false, error: 'INVALID_ARGUMENT' };
      const resolved = resolveCallerPartition(event, payload?.partition);
      if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const { caller, partition } = resolved;
      if (!validatePartition(partition)) {
        return { success: false, error: 'INVALID_PARTITION' };
      }

      const origin = canonicalizeOrigin(payload?.origin || '');
      if (!origin) {
        return { success: false, error: 'INVALID_ORIGIN' };
      }

      if (!payload?.capability || !isSupportedCapability(payload.capability)) {
        return { success: false, error: 'UNSUPPORTED_CAPABILITY' };
      }

      const store = broker.getStore();
      const revoked = await store.revokeDecision(partition, origin, payload.capability);

      if (payload.capability === 'camera' || payload.capability === 'microphone') {
        onActiveStreamRevoked?.(origin, payload.capability, partition);
      }

      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, revoked };
    }
  );

  // 5. List all permissions for a partition
  ipcMain.handle(
    'site-permission-list-all',
    async (
      event,
      payload: { partition?: string }
    ) => {
      if (payload !== undefined && !validateSitePermissionOriginQuery(payload, false)) return { success: false, error: 'INVALID_ARGUMENT' };
      const resolved = resolveCallerPartition(event, payload?.partition);
      if (!resolved) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      const { caller, partition } = resolved;
      if (!validatePartition(partition)) {
        return { success: false, error: 'INVALID_PARTITION' };
      }

      const store = broker.getStore();
      const records = await store.listDecisions(partition);
      if (!isTrustedBrowserCallerCurrent(event, caller)) return { success: false, error: 'UNAUTHORIZED_CONTEXT' };
      return { success: true, partition, permissions: records };
    }
  );
}
