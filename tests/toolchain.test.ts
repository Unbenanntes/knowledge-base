// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Proves that the checks catch what they are meant to catch, and that no workspace package escapes them.
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ESLint } from 'eslint';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = dirname(import.meta.dirname);
const packages = globSync('{apps,packages}/*/package.json', { cwd: root }).map(dirname).sort();

function readOptions(dir: string): ts.CompilerOptions {
  const file = join(root, dir, 'tsconfig.json');
  const { config, error } = ts.readConfigFile(file, (path) => ts.sys.readFile(path)) as {
    config: unknown;
    error?: ts.Diagnostic;
  };
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  return ts.parseJsonConfigFileContent(config, ts.sys, join(root, dir)).options;
}

function typeErrors(source: string): number[] {
  const file = join(root, 'packages/authz/src/sample.ts');
  const options = readOptions('packages/authz');
  const host = ts.createCompilerHost(options);
  const fileExists = host.fileExists.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  host.fileExists = (path) => path === file || fileExists(path);
  host.getSourceFile = (path, languageVersion, ...rest) =>
    path === file
      ? ts.createSourceFile(path, source, languageVersion)
      : getSourceFile(path, languageVersion, ...rest);
  const program = ts.createProgram([file], options, host);
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => diagnostic.code);
}

async function lintErrors(file: string, source: string): Promise<(string | null)[]> {
  const results = await new ESLint({ cwd: root }).lintText(source, { filePath: join(root, file) });
  return results.flatMap((result) => result.messages.map((message) => message.ruleId));
}

describe('workspace packages', () => {
  it('are found', () => {
    expect(packages).toContain('apps/web');
    expect(packages).toContain('packages/authz');
  });

  it.each(packages)('%s is type-checked in strict mode', (dir) => {
    const manifest = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
    };
    expect(manifest.scripts?.typecheck).toMatch(/\btsc$/);
    expect(existsSync(join(root, dir, 'tsconfig.json'))).toBe(true);
    expect(readOptions(dir)).toMatchObject({
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
    });
  });
});

describe('type check', () => {
  it('accepts sound code', () => {
    expect(typeErrors('export const first = (list: string[]) => list[0]?.length;')).toEqual([]);
  });

  it.each([
    ['implicit any', 'export const id = (value) => value;', 7006],
    ['unchecked index access', 'export const first = (l: string[]) => l[0].length;', 2532],
    ['syntax Node.js cannot strip', 'export enum Role { Viewer }', 1294],
  ])('rejects %s', (_, source, code) => {
    expect(typeErrors(source)).toContain(code);
  });
});

describe('lint', () => {
  it('accepts sound code', async () => {
    expect(await lintErrors('packages/authz/src/index.ts', 'export const a = 1;\n')).toEqual([]);
  });

  it.each([
    [
      'a promise nobody waits for',
      'packages/authz/src/index.ts',
      'export function run(job: () => Promise<void>) { job(); }',
      '@typescript-eslint/no-floating-promises',
    ],
    [
      'any',
      'packages/authz/src/index.ts',
      'export const read = (value: any): string => String(value);',
      '@typescript-eslint/no-explicit-any',
    ],
    [
      'a conditional React hook',
      'apps/web/app/page.tsx',
      `import { useState } from 'react';
       export default function Page(props: { on: boolean }) {
         if (props.on) useState(0);
         return null;
       }`,
      'react-hooks/rules-of-hooks',
    ],
    [
      'a script that blocks rendering',
      'apps/web/app/page.tsx',
      'export default function Page() { return <script src="/x.js" />; }',
      '@next/next/no-sync-scripts',
    ],
  ])('rejects %s', async (_, file, source, rule) => {
    expect(await lintErrors(file, source)).toContain(rule);
  });
});
