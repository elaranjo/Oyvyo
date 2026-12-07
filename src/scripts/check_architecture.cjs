#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const root = path.resolve(argument('--root') ?? path.resolve(__dirname, '../..'));
const rulesPath = path.resolve(root, argument('--rules') ?? 'openspec/changes/consolidate-browser-architecture-boundaries/architecture-boundaries.json');
const configPath = path.resolve(root, argument('--tsconfig') ?? 'tsconfig.json');

function fail(message) {
  console.error(`[architecture] ${message}`);
  process.exitCode = 1;
}

function loadRules() {
  try {
    return JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
  } catch (error) {
    fail(`cannot read rules ${path.relative(root, rulesPath)}: ${error.message}`);
    return undefined;
  }
}

function loadCompilerOptions() {
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) {
    fail(`cannot read tsconfig.json: ${ts.flattenDiagnosticMessageText(config.error.messageText, '\n')}`);
    return undefined;
  }
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root, undefined, configPath);
  if (parsed.errors.length) {
    for (const diagnostic of parsed.errors) fail(`tsconfig.json: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`);
    return undefined;
  }
  return parsed.options;
}

function relative(file) {
  return path.relative(root, file).split(path.sep).join('/');
}

function isInsideRoot(file) {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel);
}

function moduleText(node) {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

function isTypeOnlyImport(node) {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    return Boolean(clause?.isTypeOnly || (clause?.namedBindings && ts.isNamedImports(clause.namedBindings) &&
      clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every(item => item.isTypeOnly)));
  }
  if (ts.isExportDeclaration(node)) {
    return Boolean(node.isTypeOnly || (node.exportClause && ts.isNamedExports(node.exportClause) &&
      node.exportClause.elements.length > 0 && node.exportClause.elements.every(item => item.isTypeOnly)));
  }
  if (ts.isImportEqualsDeclaration(node)) return Boolean(node.isTypeOnly);
  return false;
}

function collectImports(sourceFile) {
  const result = [];
  const add = (specifier, typeOnly, node) => {
    if (specifier) result.push({ specifier, typeOnly, node });
  };
  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(moduleText(node.moduleSpecifier), isTypeOnlyImport(node), node);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      add(moduleText(node.moduleReference.expression), isTypeOnlyImport(node), node);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      add(moduleText(node.arguments[0]), false, node);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.Identifier && node.expression.text === 'require') {
      add(moduleText(node.arguments[0]), false, node);
    } else if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      add(ts.isLiteralTypeNode(argument) ? moduleText(argument.literal) : undefined, true, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return result;
}

function resolveImport(importer, specifier, compilerOptions) {
  const resolved = ts.resolveModuleName(specifier, importer, compilerOptions, ts.sys).resolvedModule;
  return resolved?.resolvedFileName ? path.resolve(resolved.resolvedFileName) : undefined;
}

function isLocalSpecifier(specifier) {
  return specifier.startsWith('.') || specifier.startsWith('@core/') || specifier.startsWith('@agents/') ||
    specifier.startsWith('@ai/') || specifier.startsWith('@ui/');
}

function targetName(specifier, resolved) {
  if (specifier === 'electron' || specifier.startsWith('electron/')) return 'electron';
  if (!resolved) return specifier;
  return relative(resolved);
}

function isForbiddenTarget(target, patterns) {
  if (target === 'electron') return patterns.includes('electron');
  return patterns.some(pattern => {
    const prefix = pattern.endsWith('/**') ? pattern.slice(0, -3) : undefined;
    return prefix ? target === prefix || target.startsWith(`${prefix}/`) : target === pattern;
  });
}

function lineOf(sourceFile, node) {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

function buildGraph(compilerOptions) {
  const cache = new Map();
  const read = file => {
    if (cache.has(file)) return cache.get(file);
    if (!/\.tsx?$/.test(file)) { cache.set(file, []); return []; }
    let sourceFile;
    try {
      sourceFile = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
        file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    } catch (error) {
      fail(`cannot read ${relative(file)}: ${error.message}`);
      cache.set(file, []);
      return [];
    }
    for (const diagnostic of sourceFile.parseDiagnostics) {
      fail(`${relative(file)}:${diagnostic.start === undefined ? 1 : sourceFile.getLineAndCharacterOfPosition(diagnostic.start).line + 1} parse error: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`);
    }
    const edges = collectImports(sourceFile).map(entry => {
      const resolved = resolveImport(file, entry.specifier, compilerOptions);
      const local = resolved && isInsideRoot(resolved) ? resolved : undefined;
      return { ...entry, importer: file, sourceFile, resolved: local, unresolvedLocal: !resolved && isLocalSpecifier(entry.specifier),
        target: targetName(entry.specifier, local) };
    });
    cache.set(file, edges);
    return edges;
  };
  return { read, cache };
}

function main() {
  const rules = loadRules();
  const compilerOptions = loadCompilerOptions();
  if (!rules || !compilerOptions) return;
  const protectedRules = rules.typescript?.protectedModules ?? [];
  const graph = buildGraph(compilerOptions);
  const visited = new Set();
  const violations = new Set();

  for (const rule of protectedRules) {
    const start = path.resolve(root, rule.path);
    if (!fs.existsSync(start)) {
      fail(`protected module is missing: ${rule.path}`);
      continue;
    }
    const queue = [{ file: start, chain: [start], runtimeChain: [] }];
    while (queue.length) {
      const current = queue.shift();
      const stateKey = `${current.file}|${current.runtimeChain.length > 0}`;
      if (visited.has(`${start}|${stateKey}`)) continue;
      visited.add(`${start}|${stateKey}`);
      for (const edge of graph.read(current.file)) {
        if (edge.unresolvedLocal) fail(`${rule.path}: unresolved local import at ${relative(edge.importer)}:${lineOf(edge.sourceFile, edge.node)}: "${edge.specifier}"`);
        if (current.file === start && edge.typeOnly) {
          const allowed = (rule.allowedTypeImports ?? []).some(target => edge.resolved && relative(edge.resolved) === target);
          if (!allowed) fail(`${rule.path}: type-only import is not listed as allowed: ${relative(edge.importer)}:${lineOf(edge.sourceFile, edge.node)} -> ${edge.target}`);
        }
        const chain = [...current.chain, edge.resolved ?? edge.target];
        const runtimeChain = edge.typeOnly ? current.runtimeChain : [...current.runtimeChain, edge];
        if (rule.runtimeImports === 'deny' && runtimeChain.length) {
          const first = runtimeChain[0];
          const names = [start, ...runtimeChain.map(item => item.resolved ?? item.target)];
          const key = `${rule.path}|${names.map(item => typeof item === 'string' ? item : item).join(' -> ')}`;
          if (!violations.has(key)) {
            violations.add(key);
            fail(`${rule.path}: runtime dependency is forbidden: ${names.map(item => typeof item === 'string' ? relative(item) : item).join(' -> ')} (introduced at ${relative(first.importer)}:${lineOf(first.sourceFile, first.node)})`);
          }
        }
        if (isForbiddenTarget(edge.target, rule.forbiddenTargets ?? [])) {
          const names = chain.map(item => item === start || (typeof item === 'string' && path.isAbsolute(item)) ? relative(item) : item);
          const key = `${rule.path}|forbidden|${names.join(' -> ')}`;
          if (!violations.has(key)) { violations.add(key); fail(`${rule.path}: forbidden dependency path: ${names.join(' -> ')}`); }
        }
        if (edge.resolved && !edge.typeOnly) queue.push({ file: edge.resolved, chain, runtimeChain });
      }
    }
  }

  const boundary = rules.typescript?.tabDispatcherBoundary;
  if (boundary) {
    const tabs = path.resolve(root, boundary.prohibitedRuntimeEdge.split(' -> ')[0]);
    const dispatcher = path.resolve(root, boundary.dispatcher);
    const queue = [{ file: tabs, chain: [tabs] }];
    const seen = new Set();
    while (queue.length) {
      const current = queue.shift();
      if (seen.has(current.file)) continue;
      seen.add(current.file);
      for (const edge of graph.read(current.file)) {
        if (edge.typeOnly || !edge.resolved) continue;
        const chain = [...current.chain, edge.resolved];
        if (edge.resolved === dispatcher) {
          fail(`${boundary.prohibitedRuntimeEdge}: runtime cycle path ${chain.map(relative).join(' -> ')}; dispatcher returns to ${relative(tabs)}`);
          continue;
        }
        if (chain.length < 32) queue.push({ file: edge.resolved, chain });
      }
    }
  }

  if (process.exitCode) return;
  console.log(`[architecture] ${protectedRules.length} protected modules checked; no prohibited runtime path or tabs/dispatcher cycle found.`);
}

main();
