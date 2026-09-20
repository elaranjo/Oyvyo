import { describe, it, expect, beforeEach } from 'vitest';
import { windowContextRegistry } from '../profiles/window_context_registry';
import { internalPageRegistry } from '../security/internal_page_registry';
import { ProfileRegistry } from '../profiles/profile_registry';
import { storeManifestRegistry } from '../profiles/store_manifest_registry';
import path from 'path';
import fs from 'fs';
import os from 'os';

describe('Bookmarks & NewTab Prerequisites and Contracts (Task 1.1)', () => {
  let tempBaseDir: string;
  let profileRegistry: ProfileRegistry;

  beforeEach(async () => {
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-bookmarks-prereq-'));
    storeManifestRegistry.unlockForTesting();
    storeManifestRegistry.clear();

    profileRegistry = new ProfileRegistry({ storageDir: tempBaseDir });
    await profileRegistry.initialize('Default');
    windowContextRegistry.clear();
    internalPageRegistry.reset();
  });

  it('resolves sender window/tab to exactly one ProfileContext', async () => {
    const defaultCtx = profileRegistry.getDefaultProfileContext();
    const mockWebContents1 = { id: 101 } as any;
    const mockWebContents2 = { id: 102 } as any;

    windowContextRegistry.bindWebContents(mockWebContents1, defaultCtx);

    const resolved = windowContextRegistry.getContextForSender(mockWebContents1);
    expect(resolved).toBeDefined();
    expect(resolved?.id).toBe(defaultCtx.id);
    expect(resolved?.partition).toBe(defaultCtx.partition);

    // Unregistered sender fails
    const unregistered = windowContextRegistry.getContextForSender(mockWebContents2);
    expect(unregistered).toBeUndefined();
  });

  it('allows registering newtab route on internal-page-registry without secondary scheme', () => {
    internalPageRegistry.setAllowLateRegistration(true);

    internalPageRegistry.registerPage({
      id: 'newtab',
      route: 'newtab',
      csp: "default-src 'none'; style-src 'unsafe-inline'; script-src 'self';",
      renderHtml: () => '<!DOCTYPE html><html><head><title>New Tab</title></head><body><h1>New Tab</h1></body></html>',
    });

    const page = internalPageRegistry.getPage('aether://newtab');
    expect(page).toBeDefined();
    expect(page?.id).toBe('newtab');

    // Request handling
    const response = internalPageRegistry.handleRequest('aether://newtab');
    expect(response.status).toBe(200);

    // Unknown route returns 404
    const unknownRes = internalPageRegistry.handleRequest('aether://unknown');
    expect(unknownRes.status).toBe(404);
  });
});
