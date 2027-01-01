// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { Writable } from 'node:stream';
import { testDatabase } from '@kb/db/testing';
import { createLog, createServer } from '@kb/service';
import { addApi } from '../src/app.ts';
import type { Config } from '../src/config.ts';

export const ORIGIN = 'https://kb.example.org';
export const PASSWORD = 'correct horse 1';

/** The API with its own empty database. `log` collects everything it prints. */
export async function testServer(options: Partial<Config> = {}) {
  const database = await testDatabase();
  const log: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      log.push(...chunk.toString().trimEnd().split('\n'));
      done();
    },
  });
  const app = createServer(createLog('api', destination));
  addApi(app, {
    databaseUrl: database.url,
    authSecret: 'x'.repeat(32),
    publicUrl: ORIGIN,
    allowPublicSignup: false,
    ...options,
  });

  /** Calls the API as the browser does on our own pages. */
  const call = async (
    method: 'GET' | 'POST',
    url: string,
    { cookie, body, origin = ORIGIN }: { cookie?: string; body?: object; origin?: string } = {},
  ) => {
    const response = await app.inject({
      method,
      url,
      headers: { ...(origin && { origin }), ...(cookie && { cookie }) },
      ...(body && { payload: body }),
    });
    return {
      status: response.statusCode,
      headers: response.headers,
      setCookie: [response.headers['set-cookie'] ?? []].flat(),
      body: response.body ? response.json<Record<string, unknown>>() : null,
    };
  };

  return {
    app,
    database,
    db: database.db,
    log,
    call,
    signUp: (email: string, password = PASSWORD) =>
      call('POST', '/api/auth/sign-up', { body: { name: 'Test', email, password } }),
    signIn: (email: string, password = PASSWORD) =>
      call('POST', '/api/auth/sign-in', { body: { email, password } }),
    /** The `Cookie` header after signing in. */
    async cookieOf(email: string, password = PASSWORD) {
      const { status, setCookie } = await this.signIn(email, password);
      if (status !== 200) throw new Error(`could not sign in: ${String(status)}`);
      return setCookie.map((cookie) => cookie.split(';')[0]).join('; ');
    },
    async [Symbol.asyncDispose]() {
      await app.close();
      await database[Symbol.asyncDispose]();
    },
  };
}
