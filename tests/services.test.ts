// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Starts the real processes, the way the containers do.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { temporaryDirectory } from '@kb/service/testing';
import { describe, expect, it } from 'vitest';

const root = dirname(import.meta.dirname);

function start(script: string, env: Record<string, string>, args: string[] = []) {
  const child = spawn(process.execPath, [join(root, script), ...args], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return { child, exit: once(child, 'exit'), lines: createInterface({ input: child.stdout }) };
}

// Nothing connects to the database before the first request that needs it.
const settings: Record<string, string> = {
  DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none',
  AUTH_SECRET: 'x'.repeat(32),
  PUBLIC_URL: 'http://localhost:3000',
};

describe.each(['api', 'collab', 'worker'])('%s', (name) => {
  it('serves /healthz and stops cleanly on SIGTERM', async () => {
    const { child, exit, lines } = start(`apps/${name}/src/main.ts`, { ...settings, PORT: '0' });
    try {
      const entries: { service: string; msg: string }[] = [];
      for await (const line of lines) {
        const entry = JSON.parse(line) as (typeof entries)[number];
        entries.push(entry);
        const address = /http:\/\/127\.0\.0\.1:\d+/.exec(entry.msg)?.[0];
        if (!address) continue;
        const response = await fetch(`${address}/healthz`);
        expect(await response.json()).toEqual({ status: 'ok' });
        child.kill('SIGTERM');
      }
      expect(await exit).toEqual([0, null]);
      expect(new Set(entries.map((entry) => entry.service))).toEqual(new Set([name]));
      expect(entries.at(-1)?.msg).toBe('stopped');
    } finally {
      child.kill('SIGKILL');
    }
  });

  it('exits with an error when it cannot start', async () => {
    const { exit } = start(`apps/${name}/src/main.ts`, settings);
    expect(await exit).toEqual([1, null]);
  });
});

describe('create-env', () => {
  it('writes random passwords only the owner can read, and never changes them', async () => {
    await using directory = await temporaryDirectory();
    const files = ['one', 'two'].map((name) => join(directory.path, name));
    for (const file of files) {
      expect(await start('scripts/create-env.ts', {}, [file]).exit).toEqual([0, null]);
    }
    const [one = '', two = ''] = files.map((file) => readFileSync(file, 'utf8'));
    expect(one).toMatch(/^(?:[A-Z\d_]+=[\da-f]{20,}\n){6}$/);
    expect(one).not.toBe(two);

    expect(await start('scripts/create-env.ts', {}, [files[0] ?? '']).exit).toEqual([0, null]);
    expect(readFileSync(files[0] ?? '', 'utf8')).toBe(one);
    expect(statSync(files[0] ?? '').mode & 0o777).toBe(0o600);
  });

  it('adds only what an existing file lacks', async () => {
    await using directory = await temporaryDirectory();
    const file = join(directory.path, 'env');
    writeFileSync(file, 'PUBLIC_URL=https://kb.example.org\nPOSTGRES_PASSWORD=kept');
    expect(await start('scripts/create-env.ts', {}, [file]).exit).toEqual([0, null]);
    const lines = readFileSync(file, 'utf8').trimEnd().split('\n');
    expect(lines.slice(0, 2)).toEqual([
      'PUBLIC_URL=https://kb.example.org',
      'POSTGRES_PASSWORD=kept',
    ]);
    expect(lines.slice(2).map((line) => line.split('=')[0])).toEqual([
      'DATABASE_APP_PASSWORD',
      'AUTH_SECRET',
      'MEILI_MASTER_KEY',
      'S3_ACCESS_KEY',
      'S3_SECRET_KEY',
    ]);
  });
});
