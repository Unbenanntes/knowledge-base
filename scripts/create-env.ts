// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Writes `.env` with random passwords for docker-compose.yml. An existing file is left alone.
//
//   node scripts/create-env.ts [file]
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const file = process.argv[2] ?? '.env';
const secret = () => randomBytes(24).toString('hex');
const lines = [
  `POSTGRES_PASSWORD=${secret()}`,
  `MEILI_MASTER_KEY=${secret()}`,
  `S3_ACCESS_KEY=${randomBytes(10).toString('hex')}`,
  `S3_SECRET_KEY=${secret()}`,
];
try {
  writeFileSync(file, `${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
  console.log(`Created ${file} with new passwords.`);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  console.log(`Kept the existing ${file}.`);
}
