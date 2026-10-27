import { describe, it, expect } from 'vitest';
import {
  createSecureWebPreferences,
  createSecureBrowserWindowOptions,
  createSecureWebContentsViewOptions,
  isExplicitInsecureDevModeAllowed,
} from '../security/web_content_config';
import { internalPageRegistry, INTERNAL_SCHEME } from '../security/internal_page_registry';
import { registerCertificateErrorPage, sanitizeTlsDiagnostics } from '../security/tls_handler';
import { validateChatPayload, validateIpcSender } from '../security/ipc_contracts';
import { WebContentsDebuggerAdapter } from '../core/debugger_adapter';

describe('Security Regression Gate (Negative Attack & Boundary Verification)', () => {
  describe('1. Cross-Origin Storage & SOP Isolation', () => {
    it('denies all attempts to disable SOP or enable Node in browser tabs', () => {
      const maliciousPrefs = {
        webSecurity: false as any,
        nodeIntegration: true as any,
        contextIsolation: false as any,
        allowRunningInsecureContent: true as any,
      };

      const result = createSecureWebPreferences('browser_tab', maliciousPrefs, { isPackaged: true });
      expect(result.webSecurity).toBe(true);
      expect(result.nodeIntegration).toBe(false);
      expect(result.contextIsolation).toBe(true);
      expect(result.allowRunningInsecureContent).toBe(false);
      expect(result.sandbox).toBe(true);
    });

    it('denies activation of insecure development mode in packaged builds', () => {
      const allowed = isExplicitInsecureDevModeAllowed({
        isPackaged: true,
        env: { OYVYO_INSECURE_DEV_MODE: '1' },
      });
      expect(allowed).toBe(false);
    });
  });

  describe('2. Node / Electron Access Boundary & Popup Inheritance', () => {
    it('ensures child popups inherit sandboxed, isolated webPreferences', () => {
      const popupOptions = createSecureBrowserWindowOptions('browser_popup', {
        webPreferences: {
          nodeIntegration: true as any,
          contextIsolation: false as any,
        },
      }, { isPackaged: true });

      expect(popupOptions.webPreferences?.nodeIntegration).toBe(false);
      expect(popupOptions.webPreferences?.contextIsolation).toBe(true);
      expect(popupOptions.webPreferences?.sandbox).toBe(true);
      expect(popupOptions.webPreferences?.webSecurity).toBe(true);
    });

    it('ensures overlay views have JavaScript disabled and sandboxing enabled', () => {
      const overlayOptions = createSecureWebContentsViewOptions('overlay', {}, { isPackaged: true });
      expect(overlayOptions.webPreferences?.sandbox).toBe(true);
      expect(overlayOptions.webPreferences?.javascript).toBe(false);
      expect(overlayOptions.webPreferences?.nodeIntegration).toBe(false);
    });
  });

  describe('3. Arbitrary IPC & Oversized Payload Attacks', () => {
    it('denies IPC requests from unauthorized sender webContents', () => {
      const authorizedId = 10;
      const attackerSender = { id: 99, isDestroyed: () => false } as any;
      expect(validateIpcSender(attackerSender, authorizedId)).toBe(false);
    });

    it('denies IPC requests with oversized (>64KB) or malformed payload', () => {
      const oversized = 'X'.repeat(70000);
      expect(validateChatPayload(oversized).valid).toBe(false);
      expect(validateChatPayload(oversized).error).toBe('PAYLOAD_OVERSIZED');

      expect(validateChatPayload(12345).valid).toBe(false);
      expect(validateChatPayload({}).valid).toBe(false);
    });
  });

  describe('4. TLS & Certificate Failure Protection', () => {
    it('sanitizes TLS diagnostics and prevents leaking authentication tokens or credentials', () => {
      const attackUrl = 'https://victim-user:secret-token-pass@evil.badssl.com:8443/private/account?token=bearer123#private-hash';
      const diagnostic = sanitizeTlsDiagnostics(attackUrl, 'ERR_CERT_AUTHORITY_INVALID');

      expect(diagnostic.host).toBe('evil.badssl.com');
      expect(diagnostic.errorCategory).toBe('CERT_AUTHORITY_INVALID');
      expect(diagnostic.sanitizedUrl).toBe('https://evil.badssl.com:8443/');
      expect(diagnostic.sanitizedUrl).not.toContain('victim-user');
      expect(diagnostic.sanitizedUrl).not.toContain('secret-token-pass');
      expect(diagnostic.sanitizedUrl).not.toContain('bearer123');
      expect(diagnostic.sanitizedUrl).not.toContain('private-hash');
    });

    it('renders certificate error surface as a safe internal page with strict CSP and no remote scripts', async () => {
      internalPageRegistry.reset();
      registerCertificateErrorPage();

      const res = internalPageRegistry.handleRequest(`${INTERNAL_SCHEME}://cert-error?host=badssl.com&error=CERT_REVOKED`);
      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");

      const html = await res.text();
      expect(html).toContain('badssl.com');
      expect(html).toContain('CERT_REVOKED');
      expect(html).not.toMatch(/<script\b[^>]*src=/i);
    });
  });

  describe('5. Internal Route Traversal & Protocol Attacks', () => {
    it('denies all traversal and invalid path requests to internal scheme', () => {
      internalPageRegistry.reset();
      registerCertificateErrorPage();

      const attacks = [
        `${INTERNAL_SCHEME}://cert-error/../../../../etc/shadow`,
        `${INTERNAL_SCHEME}://cert-error/%2e%2e/%2e%2e/file`,
        `${INTERNAL_SCHEME}://cert-error/..\\..\\windows\\system32`,
        `http://cert-error`,
        `file:///etc/passwd`,
      ];

      for (const attack of attacks) {
        const response = internalPageRegistry.handleRequest(attack);
        expect(response.status).toBeGreaterThanOrEqual(400);
      }
    });
  });

  describe('6. Unauthorized Debugger Control', () => {
    it('rejects commands when debugger is not attached (fail-closed)', async () => {
      const adapter = new WebContentsDebuggerAdapter();
      expect(adapter.isAttached()).toBe(false);

      await expect(adapter.Runtime.evaluate({ expression: 'window.location.href' })).rejects.toThrow(
        /No active or alive debugger attached/
      );
    });
  });
});
