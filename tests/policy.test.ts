// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { temporaryDirectory } from '@kb/service/testing';
import { describe, expect, it } from 'vitest';
import { isAllowed, readAllowlist } from '../scripts/policy/common.ts';
import { hasHeader, needsHeader } from '../scripts/policy/headers.ts';
import { checkImages, imagesInDockerfile, imagesInYaml } from '../scripts/policy/images.ts';
import { checkLicenses, lockedPackages } from '../scripts/policy/licenses.ts';

const root = dirname(import.meta.dirname);

function createRepository(path: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(path, file)), { recursive: true });
    writeFileSync(join(path, file), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: path });
}

describe('allowlist', () => {
  it.each(['GPL', 'AGPL', 'LGPL', 'BSL', 'BUSL', 'SSPL'])('has no %s licence', (family) => {
    const { licenses } = readAllowlist();
    expect(licenses.filter((license) => new RegExp(`\\b${family}\\b`).test(license))).toEqual([]);
  });

  it.each([
    ['MIT', true],
    ['MIT AND ISC', true],
    ['MIT AND LGPL-3.0-or-later', false],
    ['(MIT OR GPL-3.0-only)', false],
    ['MIT AND (ISC OR GPL-3.0-only)', false],
    ['', false],
  ])('judges "%s"', (license, allowed) => {
    expect(isAllowed(license, ['MIT', 'ISC'])).toBe(allowed);
  });
});

describe('licences', () => {
  it('rejects an AGPL package that only a workspace package depends on', async () => {
    await using directory = await temporaryDirectory();
    createRepository(directory.path, {
      '.gitignore': 'node_modules/\n',
      'package.json': '{ "name": "root", "private": true }',
      'pnpm-workspace.yaml': 'packages: [apps/*]\n',
      'apps/one/package.json':
        '{ "name": "one", "private": true, "dependencies": { "copyleft": "file:../../vendor/copyleft" } }',
      'vendor/copyleft/package.json':
        '{ "name": "copyleft", "version": "1.0.0", "license": "AGPL-3.0-only" }',
    });
    execFileSync('pnpm', ['install', '--offline', '--no-frozen-lockfile'], { cwd: directory.path });

    const script = join(root, 'scripts/policy/check.ts');
    const result = spawnSync('node', [script, directory.path], { encoding: 'utf8' });

    expect(result.stderr).toContain('licence AGPL-3.0-only is not allowed');
    expect(result.status).toBe(1);
  });

  it('reads every document of the lockfile', () => {
    const lockfile = 'packages:\n  a@1.0.0: {}\n---\npackages:\n  "@b/c@2.0.0": {}\n';
    expect(lockedPackages(lockfile)).toEqual(['a@1.0.0', '@b/c@2.0.0']);
  });

  it('asks the registry about packages for other platforms and rejects what is not allowed', async () => {
    const asked: string[] = [];
    const problems = await checkLicenses(root, readAllowlist(), (name, version) => {
      asked.push(`${name}@${version}`);
      if (name === 'fsevents') return Promise.resolve('LGPL-3.0-or-later');
      if (name === 'lightningcss-darwin-x64') return Promise.reject(new Error('offline'));
      return Promise.resolve('MIT');
    });
    expect(asked.some((id) => id.includes('musl'))).toBe(true);
    expect(problems).toEqual([
      expect.stringMatching(/^fsevents@.*LGPL-3\.0-or-later is not allowed$/),
      expect.stringMatching(/^lightningcss-darwin-x64@.*lookup failed/),
    ]);
  });
});

describe('container images', () => {
  const allowlist = {
    licenses: ['MIT'],
    images: { 'good:1.0': { license: 'MIT', source: 'https://example.com' } },
  };

  it('finds every image a Dockerfile pulls', () => {
    const text = `# syntax=docker/dockerfile:1
# FROM comment:1
FROM --platform=linux/amd64 base:1 AS build
RUN --mount=type=bind,from=mount:1,target=/x true
FROM build AS second
COPY --from=build /a /a
COPY --from=0 /a /a
COPY --chown=1 \\
  --from=copy:1 /a /a
FROM scratch
FROM \${VARIABLE}
`;
    expect(imagesInDockerfile(text)).toEqual([
      'docker/dockerfile:1',
      'base:1',
      'mount:1',
      'copy:1',
      '${VARIABLE}',
    ]);
  });

  it('finds every image in compose files and workflows', () => {
    const text = `
services:
  a: { image: 'service:1' }
  b:
    build: { dockerfile_inline: 'FROM inline:1', additional_contexts: { x: 'docker-image://context:1' } }
    volumes: [{ type: image, source: 'volume:1', target: /x }]
  c:
    build: { additional_contexts: ['x=docker-image://context:2'] }
jobs:
  c: { container: 'job:1', steps: [{ uses: 'docker://step:1' }, { uses: 'actions/checkout@v7' }] }
`;
    expect(imagesInYaml(text)).toEqual([
      'service:1',
      'inline:1',
      'context:1',
      'volume:1',
      'context:2',
      'job:1',
      'step:1',
    ]);
  });

  it('accepts only the exact reference on the allowlist', async () => {
    await using directory = await temporaryDirectory();
    createRepository(directory.path, {
      'compose.yaml': 'services: { a: { image: "good:1.0" }, b: { image: "good:1.1" } }',
      'deploy/api.Dockerfile': 'FROM other:1\n',
    });
    expect(checkImages(directory.path, allowlist).sort()).toEqual([
      'compose.yaml: image good:1.1 is not on the allowlist',
      'deploy/api.Dockerfile: image other:1 is not on the allowlist',
    ]);
  });

  it('rejects an allowlist entry with a licence that is not allowed', async () => {
    await using directory = await temporaryDirectory();
    createRepository(directory.path, {});
    const images = { 'bad:1': { license: 'SSPL-1.0', source: 'https://example.com' } };
    expect(checkImages(directory.path, { ...allowlist, images })).toEqual([
      'bad:1: licence SSPL-1.0 is not allowed',
    ]);
  });
});

describe('file headers', () => {
  const lines = ['Copyright (c) 2027 Unbenanntes n.e.V.', 'SPDX-License-Identifier: MIT'] as const;

  it.each([
    ['TypeScript', `// ${lines[0]}\n// ${lines[1]}\n\nexport {};\n`],
    ['a shell script', `#!/usr/bin/env bash\n# ${lines[0]}\n# ${lines[1]}\n`],
    ['CSS', `/* ${lines[0]}\n * ${lines[1]} */\n`],
  ])('accepts the header in %s', (_, text) => {
    expect(hasHeader(text)).toBe(true);
  });

  it.each([
    ['no header', 'export {};\n'],
    ['another licence', `// ${lines[0]}\n// SPDX-License-Identifier: GPL-3.0-only\n`],
    ['another holder', `// Copyright (c) 2027 Someone\n// ${lines[1]}\n`],
    ['a header below the code', `export {};\n// ${lines[0]}\n// ${lines[1]}\n`],
  ])('rejects %s', (_, text) => {
    expect(hasHeader(text)).toBe(false);
  });

  it('applies to code only', () => {
    const files = ['a.ts', 'a.tsx', 'a.mjs', 'a.css', 'a.sql', 'a.sh', '.githooks/pre-push'];
    expect(files.filter((file) => !needsHeader(file))).toEqual([]);
    expect(['package.json', 'README.md', 'pnpm-lock.yaml'].filter(needsHeader)).toEqual([]);
  });
});
