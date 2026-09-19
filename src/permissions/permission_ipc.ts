import { ipcMain, type WebContents } from 'electron';
import {
  type PermissionCapability,
  type PermissionDecision,
  isSupportedCapability,
} from './types';
import { canonicalizeOrigin, validatePartition } from './origin_resolver';
import type { SitePermissionBroker } from './permission_broker';
import { validateIpcSender } from '../security/ipc_contracts';

export interface SitePermissionIpcDeps {
  broker: SitePermissionBroker;
  getMainWindowWebContentsId?: () => number | undefined;
  onActiveStreamRevoked?: (origin: string, capability: PermissionCapability) => void;
}

/**
 * Registers secure, sender-validated IPC handlers for site permission queries, prompt resolution, and revocation.
 */
export function registerSitePermissionIpc(deps: SitePermissionIpcDeps): void {
  const { broker, getMainWindowWebContentsId, onActiveStreamRevoked } = deps;

  // 1. Resolve pending permission prompt from chrome UI
  ipcMain.handle(
    'site-permission-prompt-resolve',
    async (
      event,
      payload: { requestId?: string; decision?: PermissionDecision }
    ) => {
      const authorizedId = getMainWindowWebContentsId?.();
      if (!validateIpcSender(event.sender, authorizedId)) {
        return { success: false, error: 'UNAUTHORIZED_SENDER' };
      }

      if (!payload?.requestId || !payload?.decision) {
        return { success: false, error: 'INVALID_PARAMETERS' };
      }

      const validDecisions = ['allow-once', 'allow-always', 'deny'];
      if (!validDecisions.includes(payload.decision)) {
        return { success: false, error: 'INVALID_DECISION' };
      }

      const success = await broker.resolvePrompt(payload.requestId, payload.decision);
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
      const authorizedId = getMainWindowWebContentsId?.();
      if (!validateIpcSender(event.sender, authorizedId)) {
        return { success: false, error: 'UNAUTHORIZED_SENDER' };
      }

      const partition = payload?.partition || 'default';
      if (!validatePartition(partition)) {
        return { success: false, error: 'INVALID_PARTITION' };
      }

      const origin = canonicalizeOrigin(payload?.origin || '');
      if (!origin) {
        return { success: false, error: 'INVALID_ORIGIN' };
      }

      const store = broker.getStore();
      const records = await store.listDecisions(partition, origin);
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
      const authorizedId = getMainWindowWebContentsId?.();
      if (!validateIpcSender(event.sender, authorizedId)) {
        return { success: false, error: 'UNAUTHORIZED_SENDER' };
      }

      const partition = payload?.partition || 'default';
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
        onActiveStreamRevoked?.(origin, payload.capability);
      }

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
      const authorizedId = getMainWindowWebContentsId?.();
      if (!validateIpcSender(event.sender, authorizedId)) {
        return { success: false, error: 'UNAUTHORIZED_SENDER' };
      }

      const partition = payload?.partition || 'default';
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
        onActiveStreamRevoked?.(origin, payload.capability);
      }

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
      const authorizedId = getMainWindowWebContentsId?.();
      if (!validateIpcSender(event.sender, authorizedId)) {
        return { success: false, error: 'UNAUTHORIZED_SENDER' };
      }

      const partition = payload?.partition || 'default';
      if (!validatePartition(partition)) {
        return { success: false, error: 'INVALID_PARTITION' };
      }

      const store = broker.getStore();
      const records = await store.listDecisions(partition);
      return { success: true, partition, permissions: records };
    }
  );
}
