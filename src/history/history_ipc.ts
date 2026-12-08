import { profileIpcManager } from '../profiles/profile_ipc';
import type { HistoryService } from './history_service';
import type { SessionStore } from '../session/session_store';
import type { HistoryQueryOptions, HistoryQueryResult } from './types';
import {
  validateHistoryClearRequest,
  validateHistoryDeleteItemRequest,
  validateHistoryDeleteRangeRequest,
  validateHistoryQueryOptions,
} from '../security/ipc_payload_schemas';

export interface RegisterHistoryIpcOptions {
  historyService: HistoryService;
  getSessionStoreForProfile?: (profileId: string) => Promise<Pick<SessionStore, 'clearRecentlyClosed'> | null> | Pick<SessionStore, 'clearRecentlyClosed'> | null;
}

export function registerHistoryIpc(options: RegisterHistoryIpcOptions): void {
  const { historyService, getSessionStoreForProfile } = options;
  const isPrivateContext = (context: { partition?: string }) => Boolean(
    context.partition?.startsWith('private:') || context.partition?.startsWith('transient:') || context.partition?.includes('persist:private')
  );

  // 1. Query history
  profileIpcManager.registerProfileScopedHandler<
    HistoryQueryOptions | undefined,
    { success: boolean; result: HistoryQueryResult }
  >(
    'history-query',
    async (context, payload) => {
      if (!validateHistoryQueryOptions(payload)) return { success: false, result: { items: [], totalCount: 0, hasMore: false } };
      if (isPrivateContext(context)) return { success: true, result: { items: [], totalCount: 0, hasMore: false } };
      const result = await historyService.queryHistory(context, payload || {});
      return { success: true, result };
    },
    'Queries profile-scoped browsing history with search and pagination'
  );

  // 2. Delete individual item
  profileIpcManager.registerProfileScopedHandler<
    { urlOrId: string },
    { success: boolean; error?: string }
  >(
    'history-delete-item',
    async (context, payload) => {
      if (!validateHistoryDeleteItemRequest(payload)) return { success: false, error: 'INVALID_ARGUMENT' };
      if (isPrivateContext(context)) return { success: false, error: 'PRIVATE_CONTEXT' };
      const success = await historyService.deleteVisit(context, payload.urlOrId);
      return { success };
    },
    'Deletes a single history visit record'
  );

  // 3. Delete time range
  profileIpcManager.registerProfileScopedHandler<
    { startTime: number; endTime: number },
    { success: boolean; deletedCount: number; error?: string }
  >(
    'history-delete-range',
    async (context, payload) => {
      if (!validateHistoryDeleteRangeRequest(payload)) return { success: false, deletedCount: 0, error: 'INVALID_ARGUMENT' };
      if (isPrivateContext(context)) return { success: false, deletedCount: 0, error: 'PRIVATE_CONTEXT' };
      const res = await historyService.deleteRange(context, payload.startTime, payload.endTime);
      return { success: true, deletedCount: res.deletedCount };
    },
    'Deletes history visits within a given time range'
  );

  // 4. Clear all history
  profileIpcManager.registerProfileScopedHandler<
    { clearRelatedData?: boolean } | undefined,
    { success: boolean; clearedCount: number }
  >(
    'history-clear-all',
    async (context, payload) => {
      if (!validateHistoryClearRequest(payload)) return { success: false, clearedCount: 0, error: 'INVALID_ARGUMENT' };
      if (isPrivateContext(context)) return { success: false, clearedCount: 0 };
      const res = await historyService.clearAllHistory(context);

      // If clearRelatedData is requested, also clear recently closed tabs
      if (payload?.clearRelatedData && getSessionStoreForProfile) {
        try {
          const sessionStore = await getSessionStoreForProfile(context.id);
          if (sessionStore) {
            await sessionStore.clearRecentlyClosed();
          }
        } catch {
          // History cleanup must still report the completed clear operation.
        }
      }

      return { success: true, clearedCount: res.clearedCount };
    },
    'Clears all browsing history for the sender profile'
  );
}
