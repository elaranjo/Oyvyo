import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { ProfileContext } from './schemas';
import { isTrustedBrowserCallerCurrent, resolveTrustedBrowserCaller } from '../security/trusted_browser_caller';
import { safeErrorNameForLog } from '../security/log_redaction';

export type ProfileScopedHandler<TReq = unknown, TRes = unknown> = (
  context: ProfileContext,
  payload: TReq,
  event: IpcMainInvokeEvent,
  isCallerCurrent: () => boolean,
) => Promise<TRes> | TRes;

export type GlobalIpcHandler<TReq = unknown, TRes = unknown> = (
  payload: TReq,
  event: IpcMainInvokeEvent
) => Promise<TRes> | TRes;

export interface IpcClassificationInfo {
  channel: string;
  scope: 'profile' | 'global';
  description?: string;
}

/**
 * Manages profile-scoped IPC handlers, ensuring sender validation and context resolution
 * without trusting any profile IDs submitted in renderer payloads.
 */
export class ProfileIpcManager {
  private classifications = new Map<string, IpcClassificationInfo>();

  /**
   * Registers a profile-scoped IPC handler. The handler receives the verified ProfileContext
   * derived directly from event.sender in WindowContextRegistry.
   */
  public registerProfileScopedHandler<TReq = unknown, TRes = unknown>(
    channel: string,
    handler: ProfileScopedHandler<TReq, TRes>,
    description?: string
  ): void {
    if (!channel || typeof channel !== 'string') {
      throw new Error('[ProfileIpcManager] Channel name must be a non-empty string.');
    }

    this.classifications.set(channel, {
      channel,
      scope: 'profile',
      description,
    });

    ipcMain.handle(channel, async (event, payload: TReq) => {
      // Validate sender context
      const caller = resolveTrustedBrowserCaller(event);
      if (!caller) {
        console.warn(`[ProfileIPC] Unauthorized sender attempted to call profile-scoped channel '${channel}'`);
        return {
          success: false,
          error: 'Unauthorized profile sender or context not found.',
          code: 'UNAUTHORIZED_PROFILE_SENDER',
        };
      }

      try {
        const isCallerCurrent = () => isTrustedBrowserCallerCurrent(event, caller);
        const result = await handler(caller.context, payload, event, isCallerCurrent);
        if (!isCallerCurrent()) {
          return {
            success: false,
            error: 'Profile owner closed or changed while the request was running.',
            code: 'UNAUTHORIZED_PROFILE_SENDER',
          };
        }
        return result;
      } catch (error: unknown) {
        console.error(`[ProfileIPC] Error in channel '${channel}':`, safeErrorNameForLog(error));
        return {
          success: false,
          error: 'Profile request failed.',
          code: 'PROFILE_HANDLER_ERROR',
        };
      }
    });
  }

  /**
   * Registers an explicitly global IPC handler (e.g. system info, app quit, global windows).
   */
  public registerGlobalHandler<TReq = unknown, TRes = unknown>(
    channel: string,
    handler: GlobalIpcHandler<TReq, TRes>,
    description?: string
  ): void {
    if (!channel || typeof channel !== 'string') {
      throw new Error('[ProfileIpcManager] Channel name must be a non-empty string.');
    }

    this.classifications.set(channel, {
      channel,
      scope: 'global',
      description,
    });

    ipcMain.handle(channel, async (event, payload: TReq) => {
      try {
        return await handler(payload, event);
      } catch (error: unknown) {
        console.error(`[ProfileIPC] Error in global channel '${channel}':`, safeErrorNameForLog(error));
        return {
          success: false,
          error: 'Global request failed.',
          code: 'GLOBAL_HANDLER_ERROR',
        };
      }
    });
  }

  public getClassification(channel: string): IpcClassificationInfo | undefined {
    return this.classifications.get(channel);
  }

  public listClassifications(): IpcClassificationInfo[] {
    return Array.from(this.classifications.values());
  }

  public clear(): void {
    this.classifications.clear();
  }
}

export const profileIpcManager = new ProfileIpcManager();
