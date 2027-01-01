// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Throwaway PostgreSQL for the experiments, in the image the product uses.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const root = join(import.meta.dirname, '../../..');
const { images } = JSON.parse(
  readFileSync(join(root, 'scripts/policy/allowlist.json'), 'utf8'),
) as { images: Record<string, unknown> };

export function image(prefix: string): string {
  const found = Object.keys(images).find((name) => name.startsWith(prefix));
  if (!found) throw new Error(`no image ${prefix}`);
  return found;
}

export const docker = (...args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8' }).trim();

export async function startPostgres() {
  const password = randomBytes(12).toString('hex');
  const id = docker(
    'run',
    '--detach',
    '--rm',
    '--label',
    'kb-m1',
    '--publish',
    '127.0.0.1::5432',
    '--env',
    `POSTGRES_PASSWORD=${password}`,
    image('postgres:'),
  );
  const port = docker('port', id, '5432').split(':').at(-1) ?? '';
  const connectionString = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
  for (let i = 0; ; i++) {
    const client = new pg.Client({ connectionString });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await client.end();
      break;
    } catch (error) {
      if (i > 100) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  return { id, connectionString, stop: () => docker('stop', '--time', '1', id) };
}
