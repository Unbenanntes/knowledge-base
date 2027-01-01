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
    mail: null,
  });
  expect(readConfig({ ...env, ALLOW_PUBLIC_SIGNUP: 'true' }).allowPublicSignup).toBe(true);
  expect(readConfig({ ...env, PUBLIC_URL: 'http://localhost:3000' }).publicUrl).toBe(
    'http://localhost:3000',
  );
});

it('reads the mail settings', () => {
  const mail = { SMTP_URL: 'smtps://user:pw@mail.example.org', MAIL_FROM: 'kb@example.org' };
  expect(readConfig({ ...env, ...mail }).mail).toEqual({
    url: mail.SMTP_URL,
    from: mail.MAIL_FROM,
  });
  expect(readConfig({ ...env, SMTP_URL: '', MAIL_FROM: '' }).mail).toBeNull();
  expect(() => readConfig({ ...env, SMTP_URL: mail.SMTP_URL })).toThrow('MAIL_FROM');
  expect(() => readConfig({ ...env, ...mail, MAIL_FROM: 'KB <kb@example.org>' })).toThrow(
    'MAIL_FROM',
  );
});

it.each([
  ['DATABASE_URL', ''],
  ['AUTH_SECRET', 'too short'],
  ['PUBLIC_URL', 'http://kb.example.org'],
  ['PUBLIC_URL', 'http://localhost.evil.example'],
  ['PUBLIC_URL', 'kb.example.org'],
  ['ALLOW_PUBLIC_SIGNUP', 'yes'],
  ['SMTP_URL', 'https://mail.example.org'],
  ['SMTP_URL', 'mail.example.org'],
  ['SMTP_URL', 'smtp://mail.example.org?requireTLS=false'],
])('refuses %s=%j', (name, value) => {
  const read = () => readConfig({ ...env, [name]: value });
  expect(read).toThrow(name);
  if (value) expect(read).not.toThrow(value);
});
