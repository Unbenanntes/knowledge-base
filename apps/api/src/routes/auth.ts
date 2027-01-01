// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { EMAIL_PATTERN, isStrongPassword, MAX_PASSWORD_LENGTH, type Auth } from '@kb/auth';
import { audit } from '@kb/service';
import type { FastifyInstance } from 'fastify';
import { refuse, sessionOf } from '../access.ts';

const email = { type: 'string', maxLength: 254, pattern: EMAIL_PATTERN };
const password = { type: 'string', minLength: 1, maxLength: MAX_PASSWORD_LENGTH };
// At least one visible character, and no control characters.
const name = { type: 'string', maxLength: 100, pattern: '^[^\\p{Cc}]*[^\\p{Cc}\\s][^\\p{Cc}]*$' };

const body = (properties: Record<string, object>) => ({
  body: {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  },
});

interface Credentials {
  email: string;
  password: string;
}

export function addAuthRoutes(app: FastifyInstance, auth: Auth): void {
  app.post<{ Body: Credentials & { name: string } }>(
    '/api/auth/sign-up',
    { config: { access: 'public' }, schema: body({ name, email, password }) },
    async (request, reply) => {
      const { body: input } = request;
      if (!isStrongPassword(input.password)) {
        return refuse(
          reply,
          400,
          'weak_password',
          'The password needs at least 8 characters, with a letter and a digit',
        );
      }
      const result = await auth.signUp({ ...input, name: input.name.trim() });
      if (result.status === 'closed') {
        return refuse(reply, 403, 'sign_up_closed', 'You need an invitation to sign up');
      }
      if (result.status === 'email_taken') {
        return refuse(reply, 409, 'email_taken', 'This address already has an account');
      }
      const { userId, firstUser } = result;
      audit(request.log, 'account_created', { userId, firstUser });
      return reply.code(201).send({ userId });
    },
  );

  app.post<{ Body: Credentials }>(
    '/api/auth/sign-in',
    { config: { access: 'public' }, schema: body({ email, password }) },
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

  app.get('/api/auth/session', { config: { access: 'session' } }, (request) => {
    const { user, expiresAt } = sessionOf(request);
    return { user, expiresAt };
  });
}
