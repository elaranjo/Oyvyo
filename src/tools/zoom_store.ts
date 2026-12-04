import fs from 'fs';
import path from 'path';
import { clampZoomLevel, extractCanonicalOrigin } from './types';
import { ProfileStorageFactory } from '../profiles/storage_factory';
import { safeAgentFailure } from '../security/agent_failure';
import { opaqueDiagnosticReference } from '../security/agent_diagnostics';

export interface OriginZoomMap {
  [origin: string]: number;
}

export class ZoomStore {
  private cache = new Map<string, OriginZoomMap>();
  private storageFactory: ProfileStorageFactory;

  constructor(storageFactory?: ProfileStorageFactory) {
    this.storageFactory = storageFactory ?? new ProfileStorageFactory();
  }

  private getFilePath(profileId: string): string {
    let dir: string;
    try {
      dir = this.storageFactory.getProfileDirectory(profileId);
    } catch {
      dir = path.join(process.cwd(), 'user_data', 'profiles', profileId);
    }
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, 'origin_zoom.json');
  }

  public load(profileId: string): OriginZoomMap {
    if (this.cache.has(profileId)) {
      return this.cache.get(profileId)!;
    }

    const filePath = this.getFilePath(profileId);
    if (!fs.existsSync(filePath)) {
      const empty: OriginZoomMap = {};
      this.cache.set(profileId, empty);
      return empty;
    }

    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const data = JSON.parse(raw);
      if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
        const validated: OriginZoomMap = {};
        for (const [key, val] of Object.entries(data)) {
          if (typeof val === 'number' && !Number.isNaN(val)) {
            validated[key.toLowerCase()] = clampZoomLevel(val);
          }
        }
        this.cache.set(profileId, validated);
        return validated;
      }
    } catch (err) {
      console.warn('[ZoomStore] Failed to parse zoom store, using empty:', { profileId: opaqueDiagnosticReference(profileId), ...safeAgentFailure(err) });
    }

    const fallback: OriginZoomMap = {};
    this.cache.set(profileId, fallback);
    return fallback;
  }

  public save(profileId: string): void {
    const map = this.cache.get(profileId) || {};
    const filePath = this.getFilePath(profileId);
    const tempPath = `${filePath}.tmp.${Date.now()}`;

    try {
      fs.writeFileSync(tempPath, JSON.stringify(map, null, 2), 'utf-8');
      fs.renameSync(tempPath, filePath);
    } catch (err) {
      console.error('[ZoomStore] Failed to save zoom store:', { profileId: opaqueDiagnosticReference(profileId), ...safeAgentFailure(err) });
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // Ignore cleanup failure
      }
    }
  }

  public getOriginZoom(profileId: string, urlOrOrigin: string): number | undefined {
    const origin = extractCanonicalOrigin(urlOrOrigin) || urlOrOrigin.toLowerCase();
    const map = this.load(profileId);
    return map[origin];
  }

  public setOriginZoom(profileId: string, urlOrOrigin: string, zoomLevel: number): number {
    const origin = extractCanonicalOrigin(urlOrOrigin);
    if (!origin) {
      // Don't persist zoom for non-canonical web origins (e.g. internal pages, about:blank)
      return clampZoomLevel(zoomLevel);
    }
    const clamped = clampZoomLevel(zoomLevel);
    const map = this.load(profileId);
    map[origin] = clamped;
    this.save(profileId);
    return clamped;
  }

  public removeOriginZoom(profileId: string, urlOrOrigin: string): void {
    const origin = extractCanonicalOrigin(urlOrOrigin);
    if (!origin) return;
    const map = this.load(profileId);
    if (origin in map) {
      delete map[origin];
      this.save(profileId);
    }
  }

  public resolveEffectiveZoom(
    profileId: string,
    urlOrOrigin: string | null | undefined,
    profileDefaultZoom?: number
  ): { zoomLevel: number; hasOverride: boolean; isDefault: boolean } {
    const defaultLevel = typeof profileDefaultZoom === 'number' && !Number.isNaN(profileDefaultZoom)
      ? clampZoomLevel(profileDefaultZoom)
      : 1.0;

    if (!urlOrOrigin) {
      return { zoomLevel: defaultLevel, hasOverride: false, isDefault: true };
    }

    const origin = extractCanonicalOrigin(urlOrOrigin);
    if (!origin) {
      return { zoomLevel: defaultLevel, hasOverride: false, isDefault: true };
    }

    const override = this.getOriginZoom(profileId, origin);
    if (override !== undefined) {
      return {
        zoomLevel: override,
        hasOverride: true,
        isDefault: override === defaultLevel,
      };
    }

    return { zoomLevel: defaultLevel, hasOverride: false, isDefault: true };
  }

  public clearCache(profileId?: string): void {
    if (profileId) {
      this.cache.delete(profileId);
      try {
        const filePath = this.getFilePath(profileId);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // Ignore cleanup failure
      }
    } else {
      for (const id of Array.from(this.cache.keys())) {
        try {
          const filePath = this.getFilePath(id);
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch {
          // Ignore cleanup failure
        }
      }
      this.cache.clear();
    }
  }
}

export const zoomStore = new ZoomStore();
