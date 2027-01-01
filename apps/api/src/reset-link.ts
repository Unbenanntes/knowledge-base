// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Prints a link that sets a new password. For the owner, whom nobody else can help:
//
//   docker compose exec api node apps/api/src/reset-link.ts owner@example.org
import { createReset } from '@kb/auth';
import { connect } from '@kb/db';
import { readConfig } from './config.ts';
import { resetLink } from './links.ts';

const fail = (message: string) => {
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
};

const { databaseUrl, publicUrl } = readConfig(process.env);
const db = connect(databaseUrl, () => undefined);
try {
  const user = await db
    .selectFrom('users')
    .select('id')
    .where('email', '=', (process.argv[2] ?? '').toLowerCase())
    .where('deactivated_at', 'is', null)
    .executeTakeFirst();
  if (!user) fail('There is no active account with this address.');
  // Not through the log, which must not hold usable links.
  else process.stdout.write(`${resetLink(publicUrl, await createReset(db, user.id))}\n`);
} finally {
  await db.destroy();
}
