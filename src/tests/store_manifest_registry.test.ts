import { beforeEach, describe, expect, it } from 'vitest';
import { StoreManifestRegistry } from '../profiles/store_manifest_registry';

describe('Profile Foundation - StoreManifestRegistry (Task 3.1)', () => {
  let registry: StoreManifestRegistry;

  beforeEach(() => {
    registry = new StoreManifestRegistry();
  });

  it('registers store manifests with schema versions and metadata', () => {
    registry.registerStore({
      kind: 'history',
      version: 1,
      description: 'Browser history',
    });

    expect(registry.hasStore('history')).toBe(true);
    expect(registry.getManifest('history')?.version).toBe(1);
    expect(registry.listManifests()).toHaveLength(1);
  });

  it('rejects duplicate store kinds', () => {
    registry.registerStore({ kind: 'bookmarks', version: 1 });
    expect(() => registry.registerStore({ kind: 'bookmarks', version: 2 })).toThrow(
      /Duplicate store kind registered/
    );
  });

  it('rejects invalid store kinds and invalid versions', () => {
    expect(() => registry.registerStore({ kind: 'invalid/kind', version: 1 })).toThrow(/Invalid store kind/);
    expect(() => registry.registerStore({ kind: '', version: 1 })).toThrow(/Invalid store kind/);
    expect(() => registry.registerStore({ kind: 'history', version: 0 })).toThrow(/positive version/);
    expect(() => registry.registerStore({ kind: 'history', version: 1, minSupportedVersion: 2 })).toThrow(
      /cannot exceed current version/
    );
  });

  it('locks registry and rejects late registration', () => {
    registry.registerStore({ kind: 'settings', version: 1 });
    registry.lock();

    expect(() => registry.registerStore({ kind: 'downloads', version: 1 })).toThrow(
      /Registration is locked/
    );
  });
});
