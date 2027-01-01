// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { expect, it } from 'vitest';
import { readConfig } from '../src/config.ts';

const env = {
  DATABASE_URL: 'postgres://kb_app:hidden@db/kb',
  AUTH_SECRET: 's'.repeat(32),
  PUBLIC_URL: 'https://kb.example.org/',
};

it('reads the settings and keeps sign-up closed by default', () => {
  expect(readConfig(env)).toEqual({
    databaseUrl: env.DATABASE_URL,
    authSecret: env.AUTH_SECRET,
    publicUrl: 'https://kb.example.org',
    allowPublicSignup: false,
  });
  expect(readConfig({ ...env, ALLOW_PUBLIC_SIGNUP: 'true' }).allowPublicSignup).toBe(true);
  expect(readConfig({ ...env, PUBLIC_URL: 'http://localhost:3000' }).publicUrl).toBe(
    'http://localhost:3000',
  );
});

it.each([
  ['DATABASE_URL', ''],
  ['AUTH_SECRET', 'too short'],
  ['PUBLIC_URL', 'http://kb.example.org'],
  ['PUBLIC_URL', 'http://localhost.evil.example'],
  ['PUBLIC_URL', 'kb.example.org'],
  ['ALLOW_PUBLIC_SIGNUP', 'yes'],
])('refuses %s=%j', (name, value) => {
  const read = () => readConfig({ ...env, [name]: value });
  expect(read).toThrow(name);
  if (value) expect(read).not.toThrow(value);
});
