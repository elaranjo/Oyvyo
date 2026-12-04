'use strict';

// Read-only inventory of stale references; never updates the audit or attests
// the meaning, behavior or adequacy of any source or evidence.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function diagnoseAuditDrift(audit, readFile) {
  const cache = new Map();
  function read(file) {
    if (!cache.has(file)) {
      try { cache.set(file, readFile(file)); }
      catch (error) { if (error.code !== 'ENOENT') throw error; cache.set(file, null); }
    }
    return cache.get(file);
  }
  function changed(file, expected) {
    const bytes = read(file);
    const current = bytes === null ? null : sha256(bytes);
    return current === expected ? null : { path: file, expectedSha256: expected, currentSha256: current };
  }
  const sourceChanges = Object.entries(audit.sourceSnapshot).map(([file, hash]) => changed(file, hash)).filter(Boolean);
  const anchors = audit.activePath.flatMap((entry, index) => {
    const bytes = read(entry.path);
    const lines = bytes === null ? [] : bytes.toString('utf8').split('\n');
    const hits = lines.flatMap((line, i) => line.includes(entry.anchor) ? [i + 1] : []);
    const lineCurrent = lines[entry.line - 1]?.includes(entry.anchor) === true;
    const currentHash = bytes === null ? null : sha256(bytes);
    return currentHash === entry.sha256 && lineCurrent ? [] : [{ index, path: entry.path, line: entry.line,
      expectedSha256: entry.sha256, currentSha256: currentHash, lineCurrent, matchingLines: hits }];
  });
  const evidence = Object.entries(audit.evidenceRegistry).flatMap(([id, entry]) => entry.paths.flatMap(file => {
    const delta = changed(file, entry.sourceSha256[file]);
    return delta ? [{ id, ...delta }] : [];
  }));
  const criteria = audit.items.flatMap(item => {
    const delta = changed(item.sourceFile, item.sourceSha256);
    return delta ? [{ source: item.source, ...delta }] : [];
  });
  return { scope: 'read-only-reference-drift', acceptance: 'not-attested',
    summary: { sources: audit.sourceSnapshot && Object.keys(audit.sourceSnapshot).length, changedSources: sourceChanges.length,
      anchors: audit.activePath.length, changedAnchors: anchors.length, staleAnchorLines: anchors.filter(item => !item.lineCurrent).length,
      evidenceReferenceChanges: evidence.length, affectedEvidenceEntries: new Set(evidence.map(item => item.id)).size,
      changedCriteria: criteria.length }, sourceChanges, anchors, evidence, criteria };
}

if (require.main === module) {
  const audit = JSON.parse(fs.readFileSync(path.join(root, 'openspec/changes/complete-agent-architecture/baseline-audit.json'), 'utf8'));
  const result = diagnoseAuditDrift(audit, file => fs.readFileSync(path.resolve(root, file)));
  console.log(JSON.stringify(process.argv.includes('--details') ? result : { scope: result.scope, acceptance: result.acceptance, summary: result.summary }, null, 2));
}
module.exports = { diagnoseAuditDrift };
