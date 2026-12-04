'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { diagnoseAuditDrift } = require('./diagnose_agent_audit_drift.cjs');
const digest = value => createHash('sha256').update(value).digest('hex');

test('reports all drift and ambiguous or missing anchors without claiming acceptance', () => {
  const files = { source: Buffer.from('first\nanchor\nanchor'), criterion: Buffer.from('same') };
  const audit = { sourceSnapshot: { source: digest('old') }, activePath: [{ path: 'source', line: 1, anchor: 'anchor', sha256: digest('old') },
    { path: 'missing', line: 1, anchor: 'gone', sha256: digest('old') }],
    evidenceRegistry: { proof: { paths: ['source', 'missing'], sourceSha256: { source: digest('old'), missing: digest('old') } } },
    items: [{ source: 'x', sourceFile: 'criterion', sourceSha256: digest('same') }] };
  const result = diagnoseAuditDrift(audit, file => { if (!files[file]) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return files[file]; });
  assert.equal(result.acceptance, 'not-attested');
  assert.deepEqual(result.summary, { sources: 1, changedSources: 1, anchors: 2, changedAnchors: 2, staleAnchorLines: 2,
    evidenceReferenceChanges: 2, affectedEvidenceEntries: 1, changedCriteria: 0 });
  assert.deepEqual(result.anchors[0].matchingLines, [2, 3]);
  assert.deepEqual(result.anchors[1].matchingLines, []);
  assert.equal(result.evidence[1].currentSha256, null);
});

test('does not hide unexpected read failures', () => {
  const audit = { sourceSnapshot: { file: digest('x') }, activePath: [], evidenceRegistry: {}, items: [] };
  assert.throws(() => diagnoseAuditDrift(audit, () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); }), /denied/);
});

test('unchanged references produce no drift but never grant acceptance', () => {
  const content = Buffer.from('anchor');
  const audit = { sourceSnapshot: { file: digest(content) },
    activePath: [{ path: 'file', line: 1, anchor: 'anchor', sha256: digest(content) }],
    evidenceRegistry: { proof: { paths: ['file'], sourceSha256: { file: digest(content) } } },
    items: [{ source: 'criterion', sourceFile: 'file', sourceSha256: digest(content) }] };
  const result = diagnoseAuditDrift(audit, () => content);
  assert.equal(result.summary.changedSources + result.summary.changedAnchors + result.summary.evidenceReferenceChanges + result.summary.changedCriteria, 0);
  assert.equal(result.acceptance, 'not-attested');
});
