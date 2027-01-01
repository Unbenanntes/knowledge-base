// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Starts one throwaway PostgreSQL for the whole test run, in the image of docker-compose.yml.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createAppRole } from '@kb/db';
import { TEST_APP_PASSWORD } from '@kb/db/testing';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

export default async function setup(): Promise<() => void> {
  const compose = readFileSync(join(dirname(import.meta.dirname), 'docker-compose.yml'), 'utf8');
  const image = /image: (postgres:\S+)/.exec(compose)?.[1];
  if (!image) throw new Error('docker-compose.yml has no PostgreSQL image');
  const password = randomBytes(12).toString('hex');
  const id = docker(
    ...['run', '--detach', '--rm', '--publish', '127.0.0.1::5432'],
    ...['--env', `POSTGRES_PASSWORD=${password}`, '--tmpfs', '/var/lib/postgresql'],
    ...[image, '-c', 'fsync=off', '-c', 'max_connections=300'],
  );
  const stop = () => {
    docker('stop', '--time', '1', id);
  };
  try {
    const port = docker('port', id, '5432').split(':').at(-1) ?? '';
    const url = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
    for (let attempt = 1; ; attempt++) {
      try {
        await createAppRole(url, TEST_APP_PASSWORD);
        break;
      } catch (error) {
        if (attempt === 150) throw error;
        await wait(200);
      }
    }
    process.env.TEST_DATABASE_URL = url;
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
