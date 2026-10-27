/* eslint-disable @typescript-eslint/no-var-requires */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '../..');

function parseJson(output, tool) {
  try {
    return JSON.parse(output);
  } catch {
    throw new Error(tool + ' audit was inconclusive: no valid JSON report was returned.');
  }
}

function evaluateNpmReport(report, policy = { npmAdvisoryExceptions: [] }, now = new Date()) {
  const counts = report?.metadata?.vulnerabilities;
  if (!counts || !report.vulnerabilities || report.error) {
    throw new Error('npm audit was inconclusive: the registry or advisory service did not return a complete report.');
  }
  for (const field of ['info', 'low', 'moderate', 'high', 'critical', 'total']) {
    if (!Number.isInteger(counts[field]) || counts[field] < 0) {
      throw new Error('npm audit was inconclusive: severity counts were incomplete.');
    }
  }
  const unclassified = Object.entries(report.vulnerabilities)
    .filter(([, finding]) => !['info', 'low', 'moderate', 'high', 'critical'].includes(finding.severity));
  if (unclassified.length > 0) {
    throw new Error('npm audit found ' + unclassified.length + ' advisories with an unclassified severity.');
  }
  const blocked = counts.high + counts.critical;
  if (blocked > 0) {
    throw new Error('npm audit found ' + counts.high + ' high and ' + counts.critical + ' critical advisories.');
  }
  const lock = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package-lock.json'), 'utf8'));
  const accepted = policy.npmAdvisoryExceptions ?? [];
  const reviewedAdvisories = [];
  const usedExceptions = new Set();
  for (const [findingName, finding] of Object.entries(report.vulnerabilities)) {
    for (const advisory of finding.via ?? []) {
      if (typeof advisory !== 'object' || !['moderate', 'low'].includes(advisory.severity)) continue;
      const advisoryUrl = advisory.url;
      const packagePaths = finding.nodes ?? [];
      const exception = accepted.find((entry) =>
        entry.advisorySource === advisory.source &&
        entry.advisoryUrl === advisoryUrl &&
        entry.package === (advisory.name ?? findingName) &&
        entry.severity === advisory.severity &&
        packagePaths.includes(entry.packagePath));
      if (!exception) {
        throw new Error('npm audit found an unreviewed ' + advisory.severity + ' advisory for ' +
          (advisory.name ?? findingName) + ' (' + advisoryUrl + ').');
      }
      usedExceptions.add(exception);
      const lockedPackage = lock.packages?.[exception.packagePath];
      const reviewDate = new Date(exception.reviewBy);
      if (!lockedPackage || lockedPackage.version !== exception.version || lockedPackage.dev !== true ||
          !exception.owner || !exception.rationale || !exception.condition ||
          !/^\d{4}-\d{2}-\d{2}$/.test(exception.reviewBy ?? '') ||
          Number.isNaN(reviewDate.valueOf()) ||
          reviewDate.toISOString().slice(0, 10) !== exception.reviewBy ||
          exception.reviewBy < now.toISOString().slice(0, 10)) {
        throw new Error('npm audit exception for ' + advisoryUrl + ' is expired, incomplete, or no longer matches the locked development package.');
      }
      reviewedAdvisories.push({
        advisorySource: advisory.source,
        advisoryUrl,
        package: exception.package,
        packagePath: exception.packagePath,
        version: exception.version,
        severity: exception.severity,
        owner: exception.owner,
        reviewBy: exception.reviewBy,
        condition: exception.condition,
        rationale: exception.rationale,
      });
    }
  }
  for (const exception of accepted) {
    if (!usedExceptions.has(exception)) {
      throw new Error('npm audit exception is stale and no longer matches an advisory: ' + exception.advisoryUrl);
    }
  }
  return {
    info: counts.info,
    low: counts.low,
    moderate: counts.moderate,
    high: counts.high,
    critical: counts.critical,
    total: counts.total,
    reviewedAdvisories,
    findings: Object.entries(report.vulnerabilities).map(([name, finding]) => ({
      name,
      severity: finding.severity,
      direct: finding.isDirect,
      range: finding.range,
      effects: finding.effects ?? [],
      nodes: finding.nodes ?? [],
      fixAvailable: finding.fixAvailable ?? false,
      via: finding.via ?? [],
    })),
  };
}

function evaluateCargoReport(report, policy = { cargoUnmaintainedExceptions: [] }, now = new Date()) {
  const list = report?.vulnerabilities?.list;
  if (!Array.isArray(list) || !report.warnings || report.error) {
    throw new Error('cargo audit was inconclusive: the advisory database did not return a complete report.');
  }

  const findings = list.map((finding) => ({
    id: finding.advisory?.id,
    package: finding.package?.name,
    version: finding.package?.version,
    cvss: finding.advisory?.cvss ?? null,
    title: finding.advisory?.title,
    url: finding.advisory?.url,
  }));
  if (findings.length > 0) {
    throw new Error('cargo audit found ' + findings.length + ' advisories requiring disposition.');
  }

  const unmaintained = report.warnings.unmaintained ?? [];
  const yanked = report.warnings.yanked ?? [];
  if (yanked.length > 0) throw new Error('cargo audit found ' + yanked.length + ' yanked crates.');
  const exceptions = [];
  const acceptedPolicy = policy.cargoUnmaintainedExceptions ?? [];
  for (const warning of unmaintained) {
    const advisoryId = warning.advisory?.id;
    const packageName = warning.package?.name;
    const packageVersion = warning.package?.version;
    const exception = acceptedPolicy.find((entry) =>
      entry.advisoryId === advisoryId &&
      entry.package === packageName &&
      entry.version === packageVersion);
    if (!exception) {
      throw new Error('cargo audit found an unmaintained crate without an exact exception: ' +
        packageName + '@' + packageVersion + ' (' + advisoryId + ').');
    }
    const reviewDate = new Date(exception.reviewBy);
    if (!exception.owner || !exception.rationale || !exception.condition ||
        !/^\d{4}-\d{2}-\d{2}$/.test(exception.reviewBy ?? '') ||
        Number.isNaN(reviewDate.valueOf()) ||
        reviewDate.toISOString().slice(0, 10) !== exception.reviewBy) {
      throw new Error('cargo audit exception ' + advisoryId + ' is missing valid ownership or review details.');
    }
    if (exception.reviewBy < now.toISOString().slice(0, 10)) {
      throw new Error('cargo audit exception ' + advisoryId + ' expired on ' + exception.reviewBy + '.');
    }
    exceptions.push({
      advisoryId,
      package: packageName,
      version: packageVersion,
      owner: exception.owner,
      reviewBy: exception.reviewBy,
      condition: exception.condition,
      rationale: exception.rationale,
    });
  }
  for (const [warningName, warningList] of Object.entries(report.warnings)) {
    if (warningName === 'unmaintained' || warningName === 'yanked') continue;
    if (Array.isArray(warningList) && warningList.length === 0) continue;
    if (warningList == null || warningList === false) continue;
    throw new Error('cargo audit returned an unclassified ' + warningName + ' warning that requires disposition.');
  }
  return { findings, warnings: report.warnings, exceptions };
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw new Error(command + ' could not run: ' + result.error.message);
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function toolVersion(command, args) {
  try {
    const result = run(command, args);
    return result.status === 0 ? (result.stdout.trim() || 'unknown') : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

function loadAuditPolicy() {
  const policyPath = path.join(projectRoot, 'dependency-audit-policy.json');
  const policy = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
  if (policy.schemaVersion !== 1 || !Array.isArray(policy.npmAdvisoryExceptions) ||
      !Array.isArray(policy.cargoUnmaintainedExceptions)) {
    throw new Error('Dependency audit policy is invalid or has an unsupported schema.');
  }
  return policy;
}

function outputPathFromArgs(args) {
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--output' && args[index + 1]) return args[index + 1];
    if (args[index].startsWith('--output=')) return args[index].slice('--output='.length);
  }
  return 'release/dependency-audit.json';
}

function main() {
  const args = process.argv.slice(2);
  const outputPath = path.resolve(projectRoot, outputPathFromArgs(args));
  const report = {
    generatedAt: new Date().toISOString(),
    tools: {
      node: process.version,
      npm: toolVersion('npm', ['--version']),
      cargoAudit: toolVersion('cargo', ['audit', '--version']),
    },
    policy: 'Block high, critical, unclassified, yanked, unexpected unmaintained, and inconclusive results. Apply only dated exact Cargo exceptions from dependency-audit-policy.json.',
    status: 'inconclusive',
  };

  const errors = [];
  try {
    const npmResult = run('npm', ['audit', '--json']);
    const npmReport = parseJson(npmResult.stdout, 'npm');
    report.npm = evaluateNpmReport(npmReport, loadAuditPolicy());
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  try {
    const cargoResult = run('cargo', ['audit', '--json']);
    const cargoReport = parseJson(cargoResult.stdout, 'cargo');
    report.cargo = evaluateCargoReport(cargoReport, loadAuditPolicy());
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  if (errors.length > 0) {
    report.error = errors.join(' ');
    console.error(report.error);
    process.exitCode = 1;
  } else {
    report.status = 'passed';
    console.log('Dependency audit passed: npm ' + report.npm.high + ' high/' + report.npm.critical +
      ' critical; Cargo ' + report.cargo.findings.length + ' advisories and ' +
      report.cargo.exceptions.length + ' dated exceptions.');
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');
  console.log('Dependency audit report: ' + outputPath);
}

module.exports = { evaluateCargoReport, evaluateNpmReport, loadAuditPolicy };
if (require.main === module) main();
