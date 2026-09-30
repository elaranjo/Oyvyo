import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  sanitizeFilename,
  isPathContained,
  resolveNonCollidingPath,
  evaluateDownloadDanger,
  sanitizeDownloadUrl,
} from '../downloads/safety';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('Destination and File Safety (Group 2)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-safety-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch { /* Best-effort cleanup: deliberately ignore teardown errors. */ }
  });

  describe('2.1 Filename Sanitization and Directory Containment', () => {
    it('sanitizes traversal sequences and directory separators', () => {
      expect(sanitizeFilename('../../../etc/passwd')).toBe('etc_passwd');
      expect(sanitizeFilename('..\\..\\windows\\system32\\calc.exe')).toBe('windows_system32_calc.exe');
      expect(sanitizeFilename('/root/file.txt')).toBe('root_file.txt');
    });

    it('sanitizes invalid characters across OS file systems', () => {
      expect(sanitizeFilename('file<test>:name"with?stars*and|pipes.pdf')).toBe(
        'file_test_name_with_stars_and_pipes.pdf'
      );
    });

    it('prepends underscore for DOS reserved device names', () => {
      expect(sanitizeFilename('CON.txt')).toBe('_CON.txt');
      expect(sanitizeFilename('aux.png')).toBe('_aux.png');
      expect(sanitizeFilename('NUL')).toBe('_NUL');
      expect(sanitizeFilename('com1.zip')).toBe('_com1.zip');
    });

    it('truncates overlong names while preserving extension', () => {
      const longBase = 'a'.repeat(300);
      const sanitized = sanitizeFilename(`${longBase}.tar.gz`);
      expect(sanitized.length).toBeLessThanOrEqual(210);
      expect(sanitized.endsWith('.tar.gz') || sanitized.endsWith('.gz')).toBe(true);
    });

    it('correctly checks directory containment', () => {
      const baseDir = path.resolve(tmpDir, 'downloads');
      fs.mkdirSync(baseDir, { recursive: true });

      const safePath = path.join(baseDir, 'report.pdf');
      const escapePath = path.join(baseDir, '..', 'secret.txt');

      expect(isPathContained(safePath, baseDir)).toBe(true);
      expect(isPathContained(escapePath, baseDir)).toBe(false);
    });
  });

  describe('2.2 Deterministic Collision Resolution', () => {
    it('resolves collision deterministically with index and preserves pre-existing files', () => {
      const file1 = path.join(tmpDir, 'document.pdf');
      fs.writeFileSync(file1, 'original content');

      const targetPath2 = resolveNonCollidingPath(tmpDir, 'document.pdf');
      expect(targetPath2).toBe(path.join(tmpDir, 'document (1).pdf'));
      fs.writeFileSync(targetPath2, 'second content');

      const targetPath3 = resolveNonCollidingPath(tmpDir, 'document.pdf');
      expect(targetPath3).toBe(path.join(tmpDir, 'document (2).pdf'));

      // Ensure original file content is intact
      expect(fs.readFileSync(file1, 'utf-8')).toBe('original content');
    });
  });

  describe('2.4 Danger Signal Evaluation and URL Sanitization', () => {
    it('identifies dangerous executable extensions', () => {
      expect(evaluateDownloadDanger('https://example.com/setup.exe', 'setup.exe')).toBe('dangerous_file');
      expect(evaluateDownloadDanger('https://example.com/script.sh', 'script.sh')).toBe('dangerous_file');
      expect(evaluateDownloadDanger('https://example.com/batch.bat', 'batch.bat')).toBe('dangerous_file');
      expect(evaluateDownloadDanger('https://example.com/doc.pdf', 'doc.pdf')).toBe('safe');
    });

    it('identifies dangerous URL schemes', () => {
      expect(evaluateDownloadDanger('javascript:alert(1)', 'file.txt')).toBe('dangerous_url');
      expect(evaluateDownloadDanger('file:///etc/passwd', 'passwd')).toBe('dangerous_url');
      expect(evaluateDownloadDanger('https://safe.com/file.zip', 'file.zip')).toBe('safe');
    });

    it('identifies dangerous mime types', () => {
      expect(evaluateDownloadDanger('https://example.com/file', 'file', 'application/x-msdownload')).toBe(
        'dangerous_content'
      );
      expect(evaluateDownloadDanger('https://example.com/file', 'file', 'application/pdf')).toBe('safe');
    });

    it('sanitizes URL stripping username, password, hash and sensitive credentials/tokens', () => {
      const sensitive = 'https://alice:secret123@example.com/file.zip?token=xyz123&api_key=key456&normal_param=ok#heading';
      const sanitized = sanitizeDownloadUrl(sensitive);
      expect(sanitized.url).toBe('https://example.com/file.zip?normal_param=ok');
      expect(sanitized.origin).toBe('https://example.com');
      expect(sanitized.url).not.toContain('alice');
      expect(sanitized.url).not.toContain('secret123');
      expect(sanitized.url).not.toContain('xyz123');
      expect(sanitized.url).not.toContain('key456');
    });
  });
});
