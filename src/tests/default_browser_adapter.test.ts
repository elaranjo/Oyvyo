import { describe, it, expect } from 'vitest';
import { DefaultBrowserAdapter, type PlatformDefaultBrowserHook } from '../profiles/default_browser_adapter';

describe('Task 2.4: Default Browser Platform Adapter', () => {
  it('detects when browser is already default', async () => {
    const mockHook: PlatformDefaultBrowserHook = {
      isDefaultProtocolClient: () => true,
      setAsDefaultProtocolClient: () => true,
      platform: 'darwin',
    };

    const adapter = new DefaultBrowserAdapter(mockHook);
    const status = await adapter.checkStatus();
    expect(status.isDefault).toBe(true);
    expect(status.status).toBe('is-default');

    const req = await adapter.requestSetDefault();
    expect(req.success).toBe(true);
    expect(req.status).toBe('is-default');
  });

  it('handles macOS external confirmation state when not yet default', async () => {
    const isDefault = false;
    const mockHook: PlatformDefaultBrowserHook = {
      isDefaultProtocolClient: () => isDefault,
      setAsDefaultProtocolClient: () => {
        // macOS prompts system dialog, does not immediately set default
        return true;
      },
      platform: 'darwin',
    };

    const adapter = new DefaultBrowserAdapter(mockHook);
    const status = await adapter.checkStatus();
    expect(status.isDefault).toBe(false);
    expect(status.status).toBe('not-default');

    const req = await adapter.requestSetDefault();
    expect(req.success).toBe(true);
    expect(req.status).toBe('requires-external-confirmation');
    expect(req.message).toContain('macOS system prompt');
  });

  it('handles Windows external confirmation state', async () => {
    const mockHook: PlatformDefaultBrowserHook = {
      isDefaultProtocolClient: () => false,
      setAsDefaultProtocolClient: () => true,
      platform: 'win32',
    };

    const adapter = new DefaultBrowserAdapter(mockHook);
    const req = await adapter.requestSetDefault();
    expect(req.status).toBe('requires-external-confirmation');
    expect(req.message).toContain('System Settings');
  });

  it('handles platform error/unsupported gracefully without throwing', async () => {
    const mockHook: PlatformDefaultBrowserHook = {
      isDefaultProtocolClient: () => {
        throw new Error('OS error');
      },
      setAsDefaultProtocolClient: () => {
        throw new Error('OS error');
      },
      platform: 'linux',
    };

    const adapter = new DefaultBrowserAdapter(mockHook);
    const status = await adapter.checkStatus();
    expect(status.isDefault).toBe(false);
    expect(status.status).toBe('unsupported');

    const req = await adapter.requestSetDefault();
    expect(req.success).toBe(false);
    expect(req.status).toBe('unsupported');
  });
});
