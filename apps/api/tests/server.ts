// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { hashPassword } from '@kb/auth';
import type { SpaceRole, WorkspaceRole } from '@kb/db';
import { testDatabase } from '@kb/db/testing';
import { createLog, createServer } from '@kb/service';
import { addApi } from '../src/app.ts';
import type { Config } from '../src/config.ts';

export const ORIGIN = 'https://kb.example.org';
export const PASSWORD = 'correct horse 1';
const HASH = await hashPassword(PASSWORD);

export interface Person {
  id: string;
  email: string;
  cookie: string;
}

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
    mail: null,
    ...options,
  });

  /** Calls the API as the browser does on our own pages. */
  const call = async (
    method: 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT',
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
    /** Creates an account with a role and signs in. The first call must be for the owner. */
    async person(role: WorkspaceRole): Promise<Person> {
      const email = `${role}-${randomUUID()}@example.org`;
      if (role === 'ws_owner') {
        const { status } = await this.signUp(email);
        if (status !== 201) throw new Error('there is an owner already');
      } else {
        const { id } = await database.db
          .insertInto('users')
          .values({ name: 'Test', email })
          .returning('id')
          .executeTakeFirstOrThrow();
        await database.db
          .insertInto('accounts')
          .values({ user_id: id, account_id: id, provider_id: 'credential', password: HASH })
          .execute();
        const workspace = await database.db
          .selectFrom('workspaces')
          .select('id')
          .executeTakeFirstOrThrow();
        await database.db
          .insertInto('workspace_members')
          .values({ workspace_id: workspace.id, user_id: id, role })
          .execute();
      }
      const { id } = await database.db
        .selectFrom('users')
        .select('id')
        .where('email', '=', email)
        .executeTakeFirstOrThrow();
      return { id, email, cookie: await this.cookieOf(email) };
    },
    /** Creates a space that is private unless `fields` say otherwise, and returns its ID. */
    async space(cookie: string, fields: object = {}): Promise<string> {
      const { body } = await call('POST', '/api/spaces', {
        cookie,
        body: { name: 'Space', ...fields },
      });
      return String(body?.id);
    },
    /** Creates a document and returns its ID. */
    async document(
      cookie: string,
      spaceId: string,
      title = 'Document',
      parentId: string | null = null,
    ): Promise<string> {
      const { status, body } = await call('POST', `/api/spaces/${spaceId}/documents`, {
        cookie,
        body: { title, parentId },
      });
      if (status !== 201) throw new Error(`could not create a document: ${String(status)}`);
      return String(body?.id);
    },
    setSpaceRole: (space_id: string, user_id: string, role: SpaceRole | null) =>
      database.db
        .insertInto('space_members')
        .values({ space_id, user_id, role })
        .onConflict((conflict) => conflict.columns(['space_id', 'user_id']).doUpdateSet({ role }))
        .execute(),
    async userOf(cookie: string): Promise<{ id: string }> {
      const { body } = await call('GET', '/api/auth/session', { cookie });
      return body?.user as { id: string };
    },
    roleOf: async (id: string) =>
      (
        await database.db
          .selectFrom('workspace_members')
          .select('role')
          .where('user_id', '=', id)
          .executeTakeFirstOrThrow()
      ).role,
    async [Symbol.asyncDispose]() {
      await app.close();
      await database[Symbol.asyncDispose]();
    },
  };
}
