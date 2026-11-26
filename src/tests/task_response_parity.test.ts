import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

function rustVariants(source: string, name: string): string[] {
  const body = source.match(new RegExp(`pub enum ${name} \\{([\\s\\S]*?)^\\}`, 'm'))?.[1];
  if (!body) throw new Error(`Missing native enum ${name}`);
  return [...body.matchAll(/^ {4}([A-Z][A-Za-z0-9]+)(?:\s*\{|,)/gm)]
    .map(match => match[1].replace(/[A-Z]/g, (letter, offset) => `${offset ? '_' : ''}${letter.toLowerCase()}`));
}

describe('native task response family coverage', () => {
  it('covers every native acknowledged operation with response variants the Rust producer actually declares', () => {
    const native = fs.readFileSync(path.resolve('crates/oyvyo-agent-sidecar/src/protocol.rs'), 'utf8');
    const ast = ts.createSourceFile('rust_sidecar_client.ts', fs.readFileSync(path.resolve('src/core/rust_sidecar_client.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
    let table: ts.ObjectLiteralExpression | undefined;
    function visit(node: ts.Node): void {
      if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'AGENT_OPERATION_RESPONSES' && node.initializer && ts.isObjectLiteralExpression(node.initializer)) table = node.initializer;
      ts.forEachChild(node, visit);
    }
    visit(ast);
    if (!table) throw new Error('Missing consumer response family contract');
    const operations = rustVariants(native, 'AgentOperation');
    const responses = new Set(rustVariants(native, 'Response'));
    const declared = table.properties.map(property => {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name) || !ts.isArrayLiteralExpression(property.initializer)) throw new Error('Unsupported response family contract');
      return { operation: property.name.text, replies: property.initializer.elements.map(element => {
        if (!ts.isStringLiteral(element)) throw new Error('Response family must declare literal native variants');
        return element.text;
      }) };
    });
    expect(declared.map(row => row.operation).sort()).toEqual(operations.sort());
    for (const row of declared) {
      expect(row.replies.length, row.operation).toBeGreaterThan(0);
      expect(new Set(row.replies).size, row.operation).toBe(row.replies.length);
      for (const reply of row.replies) expect(responses.has(reply), `${row.operation}/${reply}`).toBe(true);
    }
  });
});
