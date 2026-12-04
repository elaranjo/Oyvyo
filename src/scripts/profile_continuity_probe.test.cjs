const assert = require('node:assert/strict');
const test = require('node:test');
const { ensureContinuityBookmark, rendererProbeExpression } = require('./profile_continuity_probe.cjs');

const url = 'http://127.0.0.1:19414/complete-agent-architecture-session';
const title = 'Oyvyo installation continuity fixture';

test('seeds the continuity bookmark only for an initial clean profile', async () => {
  let added;
  const api = {
    async findBookmarkByUrl() { return { success: true, isBookmarked: false }; },
    async addBookmark(input) { added = input; return { success: true, node: input }; },
  };
  assert.equal(await ensureContinuityBookmark(api, url, title, false), true);
  assert.deepEqual(added, { title, url });
});

test('fails when a bookmark from an earlier package is missing instead of recreating it', async () => {
  let addCalls = 0;
  const api = {
    async findBookmarkByUrl() { return { success: true, isBookmarked: false }; },
    async addBookmark() { addCalls += 1; return { success: true, node: { title, url } }; },
  };
  assert.equal(await ensureContinuityBookmark(api, url, title, true), false);
  assert.equal(addCalls, 0);
});

test('accepts the exact bookmark restored from a prior install without mutating it', async () => {
  let addCalls = 0;
  const api = {
    async findBookmarkByUrl() { return { success: true, isBookmarked: true, bookmark: { title, url } }; },
    async addBookmark() { addCalls += 1; },
  };
  assert.equal(await ensureContinuityBookmark(api, url, title, true), true);
  assert.equal(addCalls, 0);
});

test('rejects changed bookmark metadata and emits a renderer-safe probe expression', async () => {
  const api = { async findBookmarkByUrl() { return { success: true, isBookmarked: true, bookmark: { title: 'changed' } }; } };
  assert.equal(await ensureContinuityBookmark(api, url, title, false), false);
  assert.match(rendererProbeExpression(url, title, true), /window\.electronBrowser/);
  assert.match(rendererProbeExpression(url, title, true), /true\)$/);
});
