// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

/** What every service that reads sessions needs. */
export interface AuthConfig {
  databaseUrl: string;
  authSecret: string;
  publicUrl: string;
}

/** Reads the settings from the environment. Error messages never repeat a value. */
export function readAuthConfig(env: NodeJS.ProcessEnv): AuthConfig {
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
  return { databaseUrl: read('DATABASE_URL'), authSecret, publicUrl: url.origin };
}
