import { describe, expect, it } from 'vitest';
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
  it('imports Chromium bookmarks and history from a fake profile fixture', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ybytu-importer-'));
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

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Database = require('better-sqlite3');
    const db = new Database(path.join(profilePath, 'History'));
    db.exec(
      'CREATE TABLE urls (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT, title TEXT, visit_count INTEGER DEFAULT 0, last_visit_time INTEGER DEFAULT 0)'
    );
    // 2024-01-01T00:00:00Z in FILETIME microseconds (~1601 epoch).
    const filetimeUs = 13348540800000000;
    db.prepare(
      'INSERT INTO urls (url, title, visit_count, last_visit_time) VALUES (?, ?, ?, ?)'
    ).run('https://history.example.com', 'History Example', 5, filetimeUs);
    db.close();

    const data = await importBrowserData({
      browser: 'Chrome',
      profileName: 'Default',
      profilePath,
    });

    expect(data.bookmarks.length).toBe(1);
    expect(data.bookmarks[0].url).toBe('https://example.com');

    expect(data.history.length).toBe(1);
    expect(data.history[0].url).toBe('https://history.example.com');
    expect(data.history[0].visitCount).toBe(5);
    // Converted FILETIME -> Unix epoch ms (2024-01-01T00:00:00Z == 1704067200000 ms).
    expect(data.history[0].lastVisitTime).toBe(1704067200000);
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
