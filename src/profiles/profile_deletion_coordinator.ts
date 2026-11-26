import fs from 'fs';
import type { ProfileRegistry } from './profile_registry';
import type { ProfileStorageFactory } from './storage_factory';
import type { WindowContextRegistry } from './window_context_registry';
import { isValidProfileId, type ProfileContext } from './schemas';
export type BeforeProfileStorageRemoval = (context: ProfileContext) => Promise<void>;

export interface ProfileDeletionResult {
  success: boolean;
  profileId: string;
  error?: string;
  code?: 'PROFILE_NOT_FOUND' | 'DEFAULT_PROFILE_PROTECTED' | 'WINDOWS_OPEN' | 'CLEANUP_FAILED' | 'INVALID_PROFILE_ID';
  openWindowCount?: number;
}

/**
 * Orchestrates safe, confirmed deletion of user profiles.
 * Enforces:
 * 1. Open-window guard (blocks deletion if any BrowserWindow is currently using the profile).
 * 2. Default profile protection (Default profile can never be deleted).
 * 3. Safe foundation state transitions: active -> pending-deletion -> deleted.
 * 4. Deterministic resource handle closure and atomic directory cleanup.
 * 5. Failure retention: if cleanup fails, profile remains in 'pending-deletion' state for retry.
 */
export class ProfileDeletionCoordinator {
  private pending = new Map<string, Promise<ProfileDeletionResult>>();
  constructor(
    private registry: ProfileRegistry,
    private storageFactory: ProfileStorageFactory,
    private windowRegistry: WindowContextRegistry,
    private beforeStorageRemoval?: BeforeProfileStorageRemoval
  ) {}

  public deleteProfile(profileId: string): Promise<ProfileDeletionResult> {
    const pending=this.pending.get(profileId);if(pending)return pending;
    const operation=this.performDeletion(profileId).finally(()=>this.pending.delete(profileId));
    this.pending.set(profileId,operation);return operation;
  }

  private async performDeletion(profileId: string): Promise<ProfileDeletionResult> {
    if (!isValidProfileId(profileId)) {
      return {
        success: false,
        profileId,
        code: 'INVALID_PROFILE_ID',
        error: `Invalid profile ID: '${profileId}'.`,
      };
    }

    const meta = this.registry.getProfile(profileId);
    if (!meta || meta.status === 'deleted') {
      return {
        success: false,
        profileId,
        code: 'PROFILE_NOT_FOUND',
        error: `Profile '${profileId}' not found or already deleted.`,
      };
    }

    const regData = this.registry.getRegistryData();
    if (profileId === regData.defaultProfileId) {
      return {
        success: false,
        profileId,
        code: 'DEFAULT_PROFILE_PROTECTED',
        error: 'Default profile cannot be deleted.',
      };
    }

    // 1. Check open-window guard
    const activeWindows = this.windowRegistry.getWindowsForProfile(profileId);
    if (activeWindows.length > 0) {
      return {
        success: false,
        profileId,
        code: 'WINDOWS_OPEN',
        openWindowCount: activeWindows.length,
        error: `Cannot delete profile while ${activeWindows.length} window(s) are open for it. Please close them first.`,
      };
    }

    // 2. Mark profile as pending-deletion in registry
    try {
      this.registry.markPendingDeletion(profileId);
    } catch (err: any) {
      return {
        success: false,
        profileId,
        code: 'CLEANUP_FAILED',
        error: `Failed to transition profile to pending-deletion: ${err?.message || err}`,
      };
    }

    // Revoke and drain asynchronous writers before any directory/handle removal.
    if(this.beforeStorageRemoval){
      try{
        const context=this.registry.getProfileContext(profileId);
        if(!context||context.status!=='pending-deletion')throw new Error();
        await this.beforeStorageRemoval(context);
        if(this.registry.getProfile(profileId)?.status!=='pending-deletion'||this.windowRegistry.getWindowsForProfile(profileId).length>0)throw new Error();
      }catch{
        return {success:false,profileId,code:'CLEANUP_FAILED',error:'Profile writer cleanup was not confirmed. Storage was retained for retry.'};
      }
    }

    // 3. Close all open storage handles for this profile
    try {
      this.storageFactory.closeAllHandlesForProfile(profileId);
    } catch (err: any) {
      return {
        success: false,
        profileId,
        code: 'CLEANUP_FAILED',
        error: `Failed to close storage handles: ${err?.message || err}`,
      };
    }

    // 4. Physical storage cleanup
    try {
      const dirPath = this.storageFactory.getProfileDirectory(profileId);
      if (fs.existsSync(dirPath)) {
        fs.rmSync(dirPath, { recursive: true, force: true });
      }
    } catch (err: any) {
      return {
        success: false,
        profileId,
        code: 'CLEANUP_FAILED',
        error: `Storage directory cleanup failed: ${err?.message || err}. Profile remains pending deletion and can be retried.`,
      };
    }

    // 5. Final transition to deleted
    try {
      this.registry.markDeleted(profileId);
      return {
        success: true,
        profileId,
      };
    } catch (err: any) {
      return {
        success: false,
        profileId,
        code: 'CLEANUP_FAILED',
        error: `Failed to mark profile as deleted: ${err?.message || err}`,
      };
    }
  }
}
