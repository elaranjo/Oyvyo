import { app } from 'electron';
import { isExplicitInsecureDevModeAllowed, createSecureWebPreferences } from '../security/web_content_config';

export interface SecurityPrerequisitesResult {
  passed: boolean;
  violations: string[];
}

export interface SecurityPrerequisitesOptions {
  isPackaged?: boolean;
  env?: NodeJS.ProcessEnv;
  allowInsecureDev?: boolean;
}

/**
 * Asserts and verifies that all security boundaries from restore-browser-security-boundaries
 * are strictly active before any profile foundation / multi-profile features can initialize.
 */
export function verifySecurityPrerequisites(
  options: SecurityPrerequisitesOptions = {}
): SecurityPrerequisitesResult {
  const violations: string[] = [];
  const env = options.env ?? process.env;
  const isPackaged = options.isPackaged ?? (typeof app !== 'undefined' && app?.isPackaged);

  // 1. Packaged hard-stop: Insecure dev mode must NEVER be active in packaged build
  if (isPackaged && isExplicitInsecureDevModeAllowed({ isPackaged: true, env })) {
    violations.push('Insecure development mode is not permitted in packaged builds.');
  }

  // 2. WebPreferences invariants check
  const tabPrefs = createSecureWebPreferences('browser_tab', {}, { isPackaged, env });
  if (tabPrefs.contextIsolation !== true) {
    violations.push('contextIsolation invariant must be true.');
  }
  if (tabPrefs.nodeIntegration !== false) {
    violations.push('nodeIntegration invariant must be false.');
  }
  if (tabPrefs.sandbox !== true) {
    violations.push('sandbox invariant must be true for browser content.');
  }

  // 3. Web security invariant in production or unless explicitly exempted
  if (tabPrefs.webSecurity !== true && !isExplicitInsecureDevModeAllowed({ isPackaged, env })) {
    violations.push('webSecurity must be enabled in production.');
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}

/**
 * Enforces the security prerequisite check, throwing an error if any invariant is violated.
 */
export function assertSecurityPrerequisites(options: SecurityPrerequisitesOptions = {}): void {
  const result = verifySecurityPrerequisites(options);
  if (!result.passed) {
    throw new Error(
      `[ProfileFoundation] Security prerequisites failed: ${result.violations.join('; ')}`
    );
  }
}
