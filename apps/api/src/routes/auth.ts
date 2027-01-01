// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { isStrongPassword, type Auth } from '@kb/auth';
import { findActor } from '@kb/authz';
import type { Database } from '@kb/db';
import { audit } from '@kb/service';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { refuse, sessionOf } from '../access.ts';
import { resetLink } from '../links.ts';
import { resetMail, type Mailer } from '../mail.ts';
import { email, name, object, password, token } from '../schemas.ts';

interface Credentials {
  email: string;
  password: string;
}

const refuseWeakPassword = (reply: FastifyReply) =>
  refuse(
    reply,
    400,
    'weak_password',
    'The password needs at least 8 characters, with a letter and a digit',
  );

const refuseLink = (reply: FastifyReply) =>
  refuse(reply, 410, 'link_invalid', 'The link or code is wrong, used or too old');

export function addAuthRoutes(
  app: FastifyInstance,
  { auth, db, mailer, publicUrl }: { auth: Auth; db: Database; mailer: Mailer; publicUrl: string },
): void {
  app.get('/api/auth/options', { config: { access: 'public' } }, async () => ({
    signUp: await auth.getSignUpOptions(),
    mail: mailer.enabled,
  }));

  app.post<{ Body: { token: string } }>(
    '/api/auth/invitation',
    { config: { access: 'public' }, schema: { body: object({ token }) } },
    async (request, reply) => (await auth.readInvitation(request.body.token)) ?? refuseLink(reply),
  );

  app.post<{ Body: Credentials & { name: string; invitation?: string; inviteCode?: string } }>(
    '/api/auth/sign-up',
    {
      config: { access: 'public' },
      schema: {
        body: object({ name, email, password }, { invitation: token, inviteCode: token }),
      },
    },
    async (request, reply) => {
      const { body: input } = request;
      if (!isStrongPassword(input.password)) return refuseWeakPassword(reply);
      const result = await auth.signUp({ ...input, name: input.name.trim() });
      switch (result.status) {
        case 'closed':
          return refuse(reply, 403, 'sign_up_closed', 'You need an invitation to sign up');
        case 'invitation_invalid':
          return refuseLink(reply);
        case 'email_taken':
          return refuse(reply, 409, 'email_taken', 'This address already has an account');
        case 'created': {
          const { userId, role } = result;
          audit(request.log, 'account_created', { userId, role });
          return reply.code(201).send({ userId });
        }
      }
    },
  );

  app.post<{ Body: Credentials }>(
    '/api/auth/sign-in',
    { config: { access: 'public' }, schema: { body: object({ email, password }) } },
    async (request, reply) => {
      const result = await auth.signIn(request.body);
      switch (result.status) {
        case 'locked':
          audit(request.log, 'sign_in_locked', {});
          reply.header('retry-after', result.retryAfter);
          return refuse(reply, 429, 'locked', 'Too many wrong passwords. Try again later');
        case 'invalid':
          audit(request.log, 'sign_in_failed', { userId: result.userId });
          return refuse(reply, 401, 'wrong_credentials', 'The address or the password is wrong');
        case 'deactivated':
          audit(request.log, 'sign_in_failed', { userId: result.userId, deactivated: true });
          return refuse(reply, 403, 'deactivated', 'This account is deactivated');
        case 'ok':
          audit(request.log, 'sign_in', { userId: result.userId });
          return reply.header('set-cookie', result.cookies).send({ userId: result.userId });
      }
    },
  );

  app.post('/api/auth/sign-out', { config: { access: 'session' } }, async (request, reply) => {
    const { id, user } = sessionOf(request);
    const cookies = await auth.signOut(id);
    audit(request.log, 'sign_out', { userId: user.id });
    return reply.code(204).header('set-cookie', cookies).send();
  });

  app.get('/api/auth/session', { config: { access: 'session' } }, async (request) => {
    const { user, expiresAt } = sessionOf(request);
    const actor = await findActor(db, user.id);
    return { user: { ...user, role: actor?.role ?? null }, expiresAt };
  });

  app.post<{ Body: { email: string } }>(
    '/api/auth/request-password-reset',
    { config: { access: 'public' }, schema: { body: object({ email }) } },
    (request, reply) => {
      if (!mailer.enabled) {
        return refuse(reply, 409, 'no_mail', 'Ask an administrator for a link');
      }
      // Not awaited: neither the answer nor its timing shows whether the address has an account.
      auth.requestReset(request.body.email).then(
        (reset) => {
          if (!reset) return;
          mailer.send(resetMail(reset.email, resetLink(publicUrl, reset.token)));
          audit(request.log, 'password_reset_requested', { userId: reset.userId });
        },
        (error: unknown) => {
          request.log.error({ err: error }, 'could not create a reset link');
        },
      );
      return reply.code(202).send({});
    },
  );

  app.post<{ Body: { token: string; password: string } }>(
    '/api/auth/reset-password',
    { config: { access: 'public' }, schema: { body: object({ token, password }) } },
    async (request, reply) => {
      const { body: input } = request;
      if (!isStrongPassword(input.password)) return refuseWeakPassword(reply);
      const userId = await auth.resetPassword(input.token, input.password);
      if (!userId) return refuseLink(reply);
      audit(request.log, 'password_reset', { userId });
      return reply.code(204).send();
    },
  );
}
