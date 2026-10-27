import { describe, it, expect } from 'vitest';
import {
  SUPPORTED_CAPABILITY_MATRIX,
  isSupportedCapability,
  mapElectronPermissionToCapability,
} from '../permissions/types';
import {
  canonicalizeOrigin,
  isSecureContext,
  validatePartition,
} from '../permissions/origin_resolver';

describe('Site Permissions Capability Matrix & Origin Resolver (Group 1)', () => {
  describe('Capability Matrix', () => {
    it('enumerates all supported capabilities with strict requirements', () => {
      const capabilities = Object.keys(SUPPORTED_CAPABILITY_MATRIX);
      expect(capabilities).toContain('camera');
      expect(capabilities).toContain('microphone');
      expect(capabilities).toContain('geolocation');
      expect(capabilities).toContain('notifications');
      expect(capabilities).toContain('clipboard-read');
      expect(capabilities).toContain('clipboard-sanitized-write');
      expect(capabilities).toContain('midi');
      expect(capabilities).toContain('midi-sysex');
      expect(capabilities).toContain('pointerLock');
      expect(capabilities).toContain('screen-share');
      expect(capabilities).toContain('open-external');

      // Check camera & mic requirements
      expect(SUPPORTED_CAPABILITY_MATRIX.camera.requiresSecureContext).toBe(true);
      expect(SUPPORTED_CAPABILITY_MATRIX.microphone.requiresSecureContext).toBe(true);
      expect(SUPPORTED_CAPABILITY_MATRIX['clipboard-read'].requiresUserGesture).toBe(true);
      expect(SUPPORTED_CAPABILITY_MATRIX['pointerLock'].requiresUserGesture).toBe(true);
    });

    it('denies by default unknown permission types', () => {
      expect(isSupportedCapability('unknown-telepathy')).toBe(false);
      expect(isSupportedCapability('sensors')).toBe(false);
      expect(isSupportedCapability('usb')).toBe(false);
      expect(isSupportedCapability('')).toBe(false);

      expect(mapElectronPermissionToCapability('unknown-telepathy')).toBeNull();
      expect(mapElectronPermissionToCapability('sensors')).toBeNull();
      expect(mapElectronPermissionToCapability('usb')).toBeNull();
    });

    it('maps Electron permission names and details accurately', () => {
      expect(mapElectronPermissionToCapability('media', { mediaType: 'video' })).toBe('camera');
      expect(mapElectronPermissionToCapability('media', { mediaType: 'audio' })).toBe('microphone');
      expect(mapElectronPermissionToCapability('media', { mediaTypes: ['video'] })).toBe('camera');
      expect(mapElectronPermissionToCapability('media', { mediaTypes: ['audio'] })).toBe('microphone');
      expect(mapElectronPermissionToCapability('media', { mediaTypes: ['audio', 'video'] })).toBeNull();
      expect(mapElectronPermissionToCapability('media', {})).toBeNull();
      expect(mapElectronPermissionToCapability('geolocation')).toBe('geolocation');
      expect(mapElectronPermissionToCapability('notifications')).toBe('notifications');
      expect(mapElectronPermissionToCapability('clipboard-read')).toBe('clipboard-read');
      expect(mapElectronPermissionToCapability('display-capture')).toBe('screen-share');
      expect(mapElectronPermissionToCapability('openExternal')).toBe('open-external');
      expect(mapElectronPermissionToCapability('midiSysex')).toBe('midi-sysex');
    });
  });

  describe('Origin Canonicalization', () => {
    it('canonicalizes valid HTTPS origins with default port removal', () => {
      expect(canonicalizeOrigin('https://example.com/path?foo=bar#hash')).toBe('https://example.com');
      expect(canonicalizeOrigin('https://example.com:443/')).toBe('https://example.com');
      expect(canonicalizeOrigin('https://sub.domain.org/index.html')).toBe('https://sub.domain.org');
    });

    it('preserves non-standard ports and normalizes case', () => {
      expect(canonicalizeOrigin('https://EXAMPLE.COM:8443/test')).toBe('https://example.com:8443');
      expect(canonicalizeOrigin('http://localhost:3000/api')).toBe('http://localhost:3000');
    });

    it('handles custom internal oyvyo scheme', () => {
      expect(canonicalizeOrigin('oyvyo://settings')).toBe('oyvyo://settings');
      expect(canonicalizeOrigin('oyvyo://cert-error?host=abc')).toBe('oyvyo://cert-error');
    });

    it('strictly rejects opaque and insecure schemes', () => {
      expect(canonicalizeOrigin('data:text/html,<h1>hi</h1>')).toBeNull();
      expect(canonicalizeOrigin('blob:https://example.com/uuid')).toBeNull();
      expect(canonicalizeOrigin('javascript:alert(1)')).toBeNull();
      expect(canonicalizeOrigin('file:///etc/passwd')).toBeNull();
      expect(canonicalizeOrigin('null')).toBeNull();
      expect(canonicalizeOrigin('about:blank')).toBeNull();
      expect(canonicalizeOrigin('')).toBeNull();
    });
  });

  describe('Secure Context Validation', () => {
    it('identifies HTTPS, WSS, localhost, and oyvyo schemes as secure contexts', () => {
      expect(isSecureContext('https://example.com')).toBe(true);
      expect(isSecureContext('https://sub.bank.com:8443')).toBe(true);
      expect(isSecureContext('http://localhost:3000')).toBe(true);
      expect(isSecureContext('http://127.0.0.1:8080')).toBe(true);
      expect(isSecureContext('oyvyo://settings')).toBe(true);
    });

    it('rejects remote HTTP and invalid schemes as insecure contexts', () => {
      expect(isSecureContext('http://insecure-site.com')).toBe(false);
      expect(isSecureContext('http://192.168.1.50')).toBe(false);
      expect(isSecureContext('data:text/html,<p>hi</p>')).toBe(false);
      expect(isSecureContext('blob:https://example.com/123')).toBe(false);
      expect(isSecureContext('null')).toBe(false);
    });
  });

  describe('Partition Validation', () => {
    it('accepts valid default, persistent profile, and private partitions', () => {
      expect(validatePartition('default')).toBe(true);
      expect(validatePartition('persist:profile-default')).toBe(true);
      expect(validatePartition('persist:profile-work_123')).toBe(true);
      expect(validatePartition('private:session-abc-456')).toBe(true);
      expect(validatePartition('private-session')).toBe(true);
    });

    it('rejects arbitrary, malicious or traversal partition names', () => {
      expect(validatePartition('../../../etc/passwd')).toBe(false);
      expect(validatePartition('custom:inject')).toBe(false);
      expect(validatePartition('')).toBe(false);
      expect(validatePartition('persist:../../bad')).toBe(false);
    });
  });
});
