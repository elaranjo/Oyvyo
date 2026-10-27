import { describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { detectBrowsers, importBrowserData } from '../browserImporter';

describe('detectBrowsers', () => {
  it('returns an array (may be empty in CI without browsers installed)', () => {
    const profiles = detectBrowsers();
    expect(Array.isArray(profiles)).toBe(true);
  });
});

describe('importBrowserData', () => {
  it('imports Chromium bookmarks locally and history through the Rust sidecar', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-importer-'));
    const profilePath = path.join(tmpDir, 'Default');
    fs.mkdirSync(profilePath, { recursive: true });

    fs.writeFileSync(
      path.join(profilePath, 'Bookmarks'),
      JSON.stringify({
        roots: {
          bookmark_bar: {
            type: 'folder',
            name: 'Bookmarks bar',
            children: [
              { type: 'url', name: 'Example', url: 'https://example.com', date_added: '13300000000000000' },
            ],
          },
        },
      })
    );

    fs.writeFileSync(path.join(profilePath, 'History'), 'fixture');
    const sidecar = {
      readBrowserImport: vi.fn().mockResolvedValue({
        bookmarks: [],
        history: [{
          title: 'History Example',
          url: 'https://history.example.com',
          visitCount: 5,
          lastVisitTime: 1704067200000,
        }],
      }),
    } as any;

    const data = await importBrowserData({
      browser: 'Chrome',
      profileName: 'Default',
      profilePath,
    }, sidecar);

    expect(data.bookmarks.length).toBe(1);
    expect(data.bookmarks[0].url).toBe('https://example.com');

    expect(data.history.length).toBe(1);
    expect(data.history[0].url).toBe('https://history.example.com');
    expect(data.history[0].visitCount).toBe(5);
    expect(data.history[0].lastVisitTime).toBe(1704067200000);
    expect(sidecar.readBrowserImport).toHaveBeenCalledWith('Chrome', profilePath);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('imports Firefox bookmarks through the Rust sidecar', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-firefox-importer-'));
    fs.writeFileSync(path.join(tmpDir, 'places.sqlite'), 'fixture');
    const sidecar = {
      readBrowserImport: vi.fn().mockResolvedValue({ bookmarks: [{ title: 'Firefox', url: 'https://firefox.example' }], history: [] }),
    } as any;

    const data = await importBrowserData({ browser: 'Firefox', profileName: 'default', profilePath: tmpDir }, sidecar);
    expect(data.bookmarks).toEqual([{ title: 'Firefox', url: 'https://firefox.example' }]);
    expect(sidecar.readBrowserImport).toHaveBeenCalledWith('Firefox', tmpDir);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns empty bookmarks/history when the profile directory is missing', async () => {
    const data = await importBrowserData({
      browser: 'Chrome',
      profileName: 'Default',
      profilePath: '/nonexistent/profile/path',
    });
    expect(data.bookmarks).toEqual([]);
    expect(data.history).toEqual([]);
  });
});
