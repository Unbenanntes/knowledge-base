// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Writes `.env` with random passwords for docker-compose.yml. In an existing file it only adds what
// is missing, so that an update can bring new settings.
//
//   node scripts/create-env.ts [file]
import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2] ?? '.env';
const secret = () => randomBytes(24).toString('hex');
const settings: Record<string, string> = {
  POSTGRES_PASSWORD: secret(),
  DATABASE_APP_PASSWORD: secret(),
  AUTH_SECRET: secret(),
  MEILI_MASTER_KEY: secret(),
  S3_ACCESS_KEY: randomBytes(10).toString('hex'),
  S3_SECRET_KEY: secret(),
};
try {
  writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
}
const existing = readFileSync(file, 'utf8');
const missing = Object.entries(settings).filter(
  ([name]) => !RegExp(`^${name}=`, 'm').test(existing),
);
if (missing.length > 0) {
  const start = existing && !existing.endsWith('\n') ? '\n' : '';
  appendFileSync(file, start + missing.map(([name, value]) => `${name}=${value}\n`).join(''));
}
console.log(
  missing.length > 0
    ? `Added to ${file}: ${missing.map(([name]) => name).join(', ')}`
    : `Kept the existing ${file}.`,
);
