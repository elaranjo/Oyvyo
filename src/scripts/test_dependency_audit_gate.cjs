/* eslint-disable @typescript-eslint/no-var-requires */
const assert = require("node:assert/strict");
const {
  evaluateCargoReport,
  evaluateNpmReport,
  loadAuditPolicy
} = require("./dependency_audit_gate.cjs");
const { checkPrereleasePolicy } = require("./check_supported_versions.cjs");

const cleanNpmReport = {
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } },
  vulnerabilities: {}
};
const highNpmReport = {
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 1, critical: 0, total: 1 } },
  vulnerabilities: { example: { severity: "high", isDirect: false, range: "<1.2.3", via: [] } }
};
const moderateNpmReport = {
  metadata: { vulnerabilities: { info: 0, low: 0, moderate: 1, high: 0, critical: 0, total: 1 } },
  vulnerabilities: {
    "sprintf-js": {
      severity: "moderate",
      isDirect: false,
      range: "<=1.1.3",
      nodes: ["node_modules/sprintf-js"],
      via: [
        {
          source: 1241202,
          name: "sprintf-js",
          url: "https://github.com/advisories/GHSA-hp3w-g68c-fv3c",
          severity: "moderate",
          range: "<=1.1.3"
        }
      ]
    }
  }
};
const sprintfExceptionFixture = {
  advisorySource: 1241202,
  advisoryUrl: "https://github.com/advisories/GHSA-hp3w-g68c-fv3c",
  package: "sprintf-js",
  packagePath: "node_modules/sprintf-js",
  version: "1.1.3",
  severity: "moderate",
  owner: "Audit fixture owner",
  reviewBy: "2027-01-21",
  condition: "Simulated build-only test fixture.",
  rationale:
    "Exercises exact advisory exception matching without relying on current production policy."
};
const cleanCargoReport = { vulnerabilities: { count: 0, list: [] }, warnings: {} };
const unmaintainedCargoReport = {
  vulnerabilities: { count: 0, list: [] },
  warnings: {
    unmaintained: [
      {
        kind: "unmaintained",
        package: { name: "paste", version: "1.0.15" },
        advisory: { id: "RUSTSEC-2024-0436", informational: "unmaintained" }
      }
    ]
  }
};
const criticalCargoReport = {
  vulnerabilities: {
    count: 1,
    list: [
      {
        advisory: { id: "RUSTSEC-2099-0001", title: "Simulated critical issue", cvss: "9.8" },
        package: { name: "example", version: "1.0.0" }
      }
    ]
  },
  warnings: {}
};

assert.equal(evaluateNpmReport(cleanNpmReport).critical, 0);
assert.throws(() => evaluateNpmReport(highNpmReport), /high and 0 critical/);
assert.throws(() => evaluateNpmReport(null), /inconclusive/);
loadAuditPolicy();
assert.equal(
  evaluateNpmReport(
    moderateNpmReport,
    {
      npmAdvisoryExceptions: [sprintfExceptionFixture]
    },
    new Date("2026-10-21T00:00:00Z")
  ).reviewedAdvisories.length,
  1
);
assert.throws(
  () => evaluateNpmReport(moderateNpmReport, { npmAdvisoryExceptions: [] }),
  /unreviewed moderate advisory/
);
assert.throws(
  () =>
    evaluateNpmReport(
      moderateNpmReport,
      {
        npmAdvisoryExceptions: [{ ...sprintfExceptionFixture, reviewBy: "2026-10-20" }]
      },
      new Date("2026-10-21T00:00:00Z")
    ),
  /expired/
);
assert.equal(evaluateCargoReport(cleanCargoReport).findings.length, 0);
assert.throws(() => evaluateCargoReport(criticalCargoReport), /advisories requiring disposition/);
const pasteException = {
  advisoryId: "RUSTSEC-2024-0436",
  package: "paste",
  version: "1.0.15",
  owner: "Ernane Laranjo",
  reviewBy: "2027-01-21",
  condition:
    "Compile-time procedural macro only; not linked into or shipped with the desktop application.",
  rationale:
    "RUSTSEC classifies the archived macro as unmaintained and reports no vulnerability. The transitive tokenizers dependency uses the paste crate; pastey is only a source-level replacement and cannot replace this transitive package through Cargo patching without forking tokenizers."
};
assert.equal(
  evaluateCargoReport(
    unmaintainedCargoReport,
    {
      cargoUnmaintainedExceptions: [pasteException]
    },
    new Date("2026-10-21T00:00:00Z")
  ).exceptions.length,
  1
);
assert.throws(
  () =>
    evaluateCargoReport(
      unmaintainedCargoReport,
      {
        cargoUnmaintainedExceptions: [{ ...pasteException, reviewBy: "2026-10-20" }]
      },
      new Date("2026-10-21T00:00:00Z")
    ),
  /expired/
);
assert.throws(() => evaluateCargoReport(unmaintainedCargoReport), /without an exact exception/);
assert.throws(() => evaluateCargoReport(null), /inconclusive/);
const prereleaseExceptions = checkPrereleasePolicy();
assert.equal(prereleaseExceptions.length, 4);
assert(
  prereleaseExceptions.some((entry) => entry.package === "postject" && entry.scope === "build")
);
assert(
  prereleaseExceptions.some((entry) => entry.package === "gensync" && entry.scope === "build-test")
);
assert(prereleaseExceptions.some((entry) => entry.package === "ort" && entry.scope === "runtime"));
console.log(
  "Dependency audit and support fixtures passed: advisory, unavailable report, and exact dated prerelease exceptions."
);
