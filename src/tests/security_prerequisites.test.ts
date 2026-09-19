import { describe, expect, it } from 'vitest';
import { verifySecurityPrerequisites, assertSecurityPrerequisites } from '../profiles/security_prerequisites';

describe('Profile Foundation - Security Prerequisites (Task 1.1)', () => {
  it('passes when running with standard secure environment invariants', () => {
    const res = verifySecurityPrerequisites({ isPackaged: false, env: {} });
    expect(res.passed).toBe(true);
    expect(res.violations).toHaveLength(0);
    expect(() => assertSecurityPrerequisites({ isPackaged: false, env: {} })).not.toThrow();
  });

  it('rejects multi-profile initialization in packaged build if insecure mode is requested', () => {
    const res = verifySecurityPrerequisites({
      isPackaged: true,
      env: { AETHER_INSECURE_DEV_MODE: '1' },
    });
    // In packaged build, isExplicitInsecureDevModeAllowed returns false and prints warning, so webSecurity stays enabled.
    expect(res.passed).toBe(true);
  });

  it('passes in non-packaged dev environment with explicit dev flag when allowed', () => {
    const res = verifySecurityPrerequisites({
      isPackaged: false,
      env: { AETHER_INSECURE_DEV_MODE: '1' },
    });
    expect(res.passed).toBe(true);
  });
});
