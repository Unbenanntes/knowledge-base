// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Database } from '@kb/db';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { sql } from 'kysely';
import { beginAttempt, clearAttempts } from './attempts.ts';
import { hashPassword, MAX_PASSWORD_LENGTH, verifyPassword } from './password.ts';

export interface AuthOptions {
  db: Database;
  /** Signs the session cookies. */
  secret: string;
  /** Where people open the site. */
  publicUrl: string;
  allowPublicSignup: boolean;
  onError: (message: string) => void;
}

/**
 * An address that the library accepts at sign-in. Anything else could sign up, but never sign in.
 * Only ASCII, so that lower case means the same here and in the database.
 */
export const EMAIL_PATTERN =
  "^(?!\\.)(?!.*\\.\\.)[A-Za-z0-9_'+\\-.]*[A-Za-z0-9_+\\-]@([A-Za-z0-9][A-Za-z0-9\\-]*\\.)+[A-Za-z]{2,}$";

const timestamps = { createdAt: 'created_at', updatedAt: 'updated_at' };

function createLibrary({ db, secret, publicUrl, onError }: AuthOptions) {
  // Its HTTP handler is not used: every route of ours is written out in apps/api.
  return betterAuth({
    database: { db, type: 'postgres', transaction: true },
    secret,
    baseURL: publicUrl,
    emailAndPassword: {
      enabled: true,
      // signUp() below creates accounts, in one transaction with the workspace.
      disableSignUp: true,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      revokeSessionsOnPasswordReset: true,
      password: { hash: hashPassword, verify: verifyPassword },
    },
    user: {
      modelName: 'users',
      fields: { emailVerified: 'email_verified', ...timestamps },
    },
    session: {
      modelName: 'sessions',
      fields: {
        userId: 'user_id',
        expiresAt: 'expires_at',
        ipAddress: 'ip_address',
        userAgent: 'user_agent',
        ...timestamps,
      },
      // A cached session would outlive its revocation.
      cookieCache: { enabled: false },
    },
    account: {
      modelName: 'accounts',
      fields: {
        userId: 'user_id',
        providerId: 'provider_id',
        accountId: 'account_id',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        ...timestamps,
      },
    },
    verification: {
      modelName: 'verifications',
      fields: { expiresAt: 'expires_at', ...timestamps },
    },
    advanced: {
      cookiePrefix: 'kb',
      useSecureCookies: true,
      database: { generateId: 'uuid' },
      ipAddress: { disableIpTracking: true },
    },
    telemetry: { enabled: false },
    logger: {
      level: 'error',
      // Further arguments can hold rows.
      log: (_level, message) => {
        onError(message);
      },
    },
  });
}

export interface Session {
  id: string;
  expiresAt: Date;
  user: { id: string; name: string; email: string };
}

/** `cookies` are `Set-Cookie` headers for the answer: a session can be extended or expired. */
export interface SessionResult {
  session: Session | null;
  cookies: string[];
}

export type SignUpResult =
  | { status: 'created'; userId: string; firstUser: boolean }
  | { status: 'closed' }
  | { status: 'email_taken' };

export type SignInResult =
  | { status: 'ok'; userId: string; cookies: string[] }
  /** `userId` is for the audit log only. The answer must not show whether the account exists. */
  | { status: 'invalid'; userId: string | null }
  | { status: 'locked'; retryAfter: number };

export type Auth = ReturnType<typeof createAuth>;

export function createAuth(options: AuthOptions) {
  const { db, allowPublicSignup } = options;
  const library = createLibrary(options);
  const cookieHeader = (cookie: string | undefined) => new Headers(cookie ? { cookie } : {});

  return {
    /**
     * Creates an account. The first one also creates the workspace and owns it. `password` must
     * have passed isStrongPassword().
     */
    async signUp(input: { name: string; email: string; password: string }): Promise<SignUpResult> {
      const email = input.email.toLowerCase();
      const isOpen = (workspace: object | undefined) => !workspace || allowPublicSignup;
      const findWorkspace = (connection: Database) =>
        connection.selectFrom('workspaces').select('id').orderBy('created_at').executeTakeFirst();
      // Before the hash, which is slow on purpose.
      if (!isOpen(await findWorkspace(db))) return { status: 'closed' };
      const password = await hashPassword(input.password);
      return db.transaction().execute(async (transaction) => {
        // One at a time, or two people could both be the first.
        await sql`select pg_advisory_xact_lock(hashtext('sign-up'))`.execute(transaction);
        const existing = await findWorkspace(transaction);
        if (!isOpen(existing)) return { status: 'closed' };
        const user = await transaction
          .insertInto('users')
          .values({ name: input.name, email })
          .onConflict((conflict) => conflict.column('email').doNothing())
          .returning('id')
          .executeTakeFirst();
        if (!user) return { status: 'email_taken' };
        await transaction
          .insertInto('accounts')
          .values({ user_id: user.id, provider_id: 'credential', account_id: user.id, password })
          .execute();
        const workspace =
          existing ??
          (await transaction
            .insertInto('workspaces')
            .values({ name: 'Workspace' })
            .returning('id')
            .executeTakeFirstOrThrow());
        await transaction
          .insertInto('workspace_members')
          .values({
            workspace_id: workspace.id,
            user_id: user.id,
            role: existing ? 'ws_member' : 'ws_owner',
          })
          .execute();
        return { status: 'created', userId: user.id, firstUser: !existing };
      });
    },

    async signIn(input: { email: string; password: string }): Promise<SignInResult> {
      const email = input.email.toLowerCase();
      const retryAfter = await beginAttempt(db, email);
      if (retryAfter > 0) return { status: 'locked', retryAfter };
      try {
        const { headers, response } = await library.api.signInEmail({
          body: { email, password: input.password },
          returnHeaders: true,
        });
        await clearAttempts(db, email);
        return { status: 'ok', userId: response.user.id, cookies: headers.getSetCookie() };
      } catch (error) {
        if (!(error instanceof APIError) || error.statusCode !== 401) throw error;
        const user = await db
          .selectFrom('users')
          .select('id')
          .where('email', '=', email)
          .executeTakeFirst();
        return { status: 'invalid', userId: user?.id ?? null };
      }
    },

    /** The session of a `Cookie` header. Fails if the database does not answer. */
    async getSession(cookie: string | undefined): Promise<SessionResult> {
      const { headers, response } = await library.api.getSession({
        headers: cookieHeader(cookie),
        returnHeaders: true,
      });
      if (!response) return { session: null, cookies: headers.getSetCookie() };
      const { session, user } = response;
      return {
        session: {
          id: session.id,
          expiresAt: session.expiresAt,
          user: { id: user.id, name: user.name, email: user.email },
        },
        cookies: headers.getSetCookie(),
      };
    },

    /** Deletes the session and returns the headers that delete its cookies. */
    async signOut(sessionId: string): Promise<string[]> {
      // The library reports success even if it could not delete the session.
      await db.deleteFrom('sessions').where('id', '=', sessionId).execute();
      const { headers } = await library.api.signOut({
        headers: cookieHeader(undefined),
        returnHeaders: true,
      });
      return headers.getSetCookie();
    },
  };
}
