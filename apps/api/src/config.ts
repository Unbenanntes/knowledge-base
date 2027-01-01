// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

export interface Config {
  databaseUrl: string;
  authSecret: string;
  publicUrl: string;
  allowPublicSignup: boolean;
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
  };
}
