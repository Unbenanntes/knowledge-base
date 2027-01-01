// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { EMAIL_PATTERN } from '@kb/auth';
import type { MailConfig } from './mail.ts';

export interface Config {
  databaseUrl: string;
  authSecret: string;
  publicUrl: string;
  allowPublicSignup: boolean;
  /** Null: no mail, administrators pass links on by hand. */
  mail: MailConfig | null;
}

/** Reads the settings from the environment. Error messages never repeat a value. */
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const read = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`${name} must be set`);
    return value;
  };
  const authSecret = read('AUTH_SECRET');
  if (authSecret.length < 32) throw new Error('AUTH_SECRET must have at least 32 characters');

  const url = URL.parse(read('PUBLIC_URL'));
  const isLocal = url?.protocol === 'http:' && url.hostname === 'localhost';
  if (!url || (url.protocol !== 'https:' && !isLocal)) {
    throw new Error('PUBLIC_URL must start with https://, or with http://localhost');
  }

  const signup = env.ALLOW_PUBLIC_SIGNUP ?? 'false';
  if (signup !== 'true' && signup !== 'false') {
    throw new Error('ALLOW_PUBLIC_SIGNUP must be true or false');
  }
  return {
    databaseUrl: read('DATABASE_URL'),
    authSecret,
    publicUrl: url.origin,
    allowPublicSignup: signup === 'true',
    mail: readMail(env),
  };
}

function readMail({ SMTP_URL, MAIL_FROM }: NodeJS.ProcessEnv): MailConfig | null {
  if (!SMTP_URL) return null;
  const url = URL.parse(SMTP_URL);
  if (!url?.hostname || !['smtp:', 'smtps:'].includes(url.protocol)) {
    throw new Error('SMTP_URL must start with smtp:// or smtps://');
  }
  // Parameters could turn off what createMailer() sets.
  if (url.search || url.hash) throw new Error('SMTP_URL must not have parameters');
  if (!MAIL_FROM || !new RegExp(EMAIL_PATTERN, 'u').test(MAIL_FROM)) {
    throw new Error('MAIL_FROM must be a plain address if SMTP_URL is set');
  }
  return { url: SMTP_URL, from: MAIL_FROM };
}
