import { describe, expect, it } from 'vitest';
import {
  isValidProfileId,
  isValidStatusTransition,
  validateProfileMetadata,
  validateProfileRegistry,
  createProfileContext,
  CURRENT_PROFILE_SCHEMA_VERSION,
  CURRENT_REGISTRY_SCHEMA_VERSION,
} from '../profiles/schemas';

describe('Profile Foundation - Schemas & Validation (Task 1.2)', () => {
  describe('isValidProfileId', () => {
    it('accepts valid alphanumeric opaque IDs', () => {
      expect(isValidProfileId('prof_12345678abcdef01')).toBe(true);
      expect(isValidProfileId('default-profile-01')).toBe(true);
      expect(isValidProfileId('12345678')).toBe(true);
    });

    it('rejects path traversal, slashes, colons, dots, and malformed strings', () => {
      expect(isValidProfileId('../etc/passwd')).toBe(false);
      expect(isValidProfileId('profiles/sub')).toBe(false);
      expect(isValidProfileId('prof\\name')).toBe(false);
      expect(isValidProfileId('persist:profile-123')).toBe(false);
      expect(isValidProfileId('short')).toBe(false); // < 8 chars
      expect(isValidProfileId('')).toBe(false);
      expect(isValidProfileId(null)).toBe(false);
      expect(isValidProfileId(undefined)).toBe(false);
      expect(isValidProfileId(12345678)).toBe(false);
    });
  });

  describe('isValidStatusTransition', () => {
    it('allows active -> pending-deletion -> deleted', () => {
      expect(isValidStatusTransition('active', 'pending-deletion')).toBe(true);
      expect(isValidStatusTransition('pending-deletion', 'deleted')).toBe(true);
      expect(isValidStatusTransition('pending-deletion', 'active')).toBe(true);
      expect(isValidStatusTransition('active', 'active')).toBe(true);
    });

    it('rejects invalid status transitions like deleted -> active', () => {
      expect(isValidStatusTransition('deleted', 'active')).toBe(false);
      expect(isValidStatusTransition('deleted', 'pending-deletion')).toBe(false);
      expect(isValidStatusTransition('active', 'deleted')).toBe(false);
    });
  });

  describe('validateProfileMetadata', () => {
    const validMeta = {
      id: 'prof_12345678abcdef01',
      name: 'Work Profile',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
    };

    it('accepts valid metadata object', () => {
      const res = validateProfileMetadata(validMeta);
      expect(res.id).toBe(validMeta.id);
      expect(res.name).toBe(validMeta.name);
      expect(res.status).toBe('active');
    });

    it('rejects future unsupported schema versions', () => {
      expect(() =>
        validateProfileMetadata({ ...validMeta, schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION + 1 })
      ).toThrow(/Unsupported profile schema version/);
    });

    it('rejects empty name or oversized name', () => {
      expect(() => validateProfileMetadata({ ...validMeta, name: '' })).toThrow(/name must be a non-empty/);
      expect(() => validateProfileMetadata({ ...validMeta, name: 'a'.repeat(101) })).toThrow(/under 100 chars/);
    });

    it('rejects invalid dates or statuses', () => {
      expect(() => validateProfileMetadata({ ...validMeta, createdAt: 'invalid-date' })).toThrow(/createdAt must be a valid ISO date/);
      expect(() => validateProfileMetadata({ ...validMeta, status: 'unknown-status' })).toThrow(/status 'unknown-status' is not recognized/);
    });
  });

  describe('validateProfileRegistry', () => {
    const now = new Date().toISOString();
    const validRegistry = {
      version: CURRENT_REGISTRY_SCHEMA_VERSION,
      defaultProfileId: 'prof_default12345678',
      activeProfileId: 'prof_default12345678',
      profiles: {
        prof_default12345678: {
          id: 'prof_default12345678',
          name: 'Default',
          createdAt: now,
          updatedAt: now,
          status: 'active',
          schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
        },
      },
      lastUpdated: now,
    };

    it('accepts valid registry data', () => {
      const res = validateProfileRegistry(validRegistry);
      expect(res.defaultProfileId).toBe(validRegistry.defaultProfileId);
      expect(res.profiles[validRegistry.defaultProfileId].name).toBe('Default');
    });

    it('rejects future registry schema version', () => {
      expect(() =>
        validateProfileRegistry({ ...validRegistry, version: CURRENT_REGISTRY_SCHEMA_VERSION + 1 })
      ).toThrow(/Unsupported registry version/);
    });

    it('rejects when defaultProfileId does not exist in profiles map', () => {
      expect(() =>
        validateProfileRegistry({ ...validRegistry, defaultProfileId: 'prof_nonexistent12345' })
      ).toThrow(/defaultProfileId 'prof_nonexistent12345' does not exist/);
    });
  });

  describe('createProfileContext', () => {
    it('creates an immutable frozen ProfileContext object', () => {
      const now = new Date().toISOString();
      const meta = validateProfileMetadata({
        id: 'prof_testcontext1234',
        name: 'Personal',
        createdAt: now,
        updatedAt: now,
        status: 'active',
        schemaVersion: CURRENT_PROFILE_SCHEMA_VERSION,
      });

      const ctx = createProfileContext(meta, 'persist:profile-prof_testcontext1234', true);
      expect(Object.isFrozen(ctx)).toBe(true);
      expect(ctx.id).toBe('prof_testcontext1234');
      expect(ctx.name).toBe('Personal');
      expect(ctx.partition).toBe('persist:profile-prof_testcontext1234');
      expect(ctx.isDefault).toBe(true);
    });
  });
});
