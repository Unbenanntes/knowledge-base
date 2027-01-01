// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Auth, Change } from '@kb/auth';
import type { InvitableRole } from '@kb/db';
import { audit, type AuditEvent } from '@kb/service';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { actorOf, forbid, refuse } from '../access.ts';
import { invitationLink, resetLink } from '../links.ts';
import { invitationMail, type Mailer } from '../mail.ts';
import { email, idParams, invitableRole, object } from '../schemas.ts';

interface ById {
  Params: { id: string };
}

const MAX_INVITATIONS = 50;

function refuseChange(reply: FastifyReply, status: Exclude<Change['status'], 'done'>) {
  switch (status) {
    case 'forbidden':
      return forbid(reply);
    case 'not_found':
      return refuse(reply, 404, 'not_found', 'Not Found');
    case 'deactivated':
      return refuse(reply, 409, 'deactivated', 'This account is deactivated');
  }
}

export function addMemberRoutes(
  app: FastifyInstance,
  { auth, mailer, publicUrl }: { auth: Auth; mailer: Mailer; publicUrl: string },
): void {
  const { members } = auth;

  /** Answers a change to a person, and records it if it was made. */
  const finish = (
    request: FastifyRequest<ById>,
    reply: FastifyReply,
    { status }: Change,
    event: AuditEvent,
    fields: Record<string, string> = {},
  ) => {
    if (status !== 'done') return refuseChange(reply, status);
    audit(request.log, event, {
      userId: actorOf(request).userId,
      targetId: request.params.id,
      ...fields,
    });
    return reply.code(204).send();
  };

  app.get('/api/members', { config: { access: 'members.read' } }, (request) =>
    members.list(actorOf(request)),
  );

  app.get('/api/invitations', { config: { access: 'members.invite' } }, (request) =>
    members.listInvitations(actorOf(request)),
  );

  app.post<{ Body: { emails: string[]; role: InvitableRole } }>(
    '/api/invitations',
    {
      config: { access: 'members.invite' },
      schema: {
        body: object({
          emails: { type: 'array', items: email, minItems: 1, maxItems: MAX_INVITATIONS },
          role: invitableRole,
        }),
      },
    },
    async (request, reply) => {
      const actor = actorOf(request);
      const { emails, role } = request.body;
      const results = await members.invite(actor, emails, role);
      if (!results) return forbid(reply);
      const count = results.filter(({ status }) => status === 'invited').length;
      audit(request.log, 'members_invited', { userId: actor.userId, role, count });
      // The links are returned as well: without mail, or if a mail is lost, they are passed on
      // by hand.
      return results.map((result) => {
        if (result.status !== 'invited') return result;
        const link = invitationLink(publicUrl, result.token);
        mailer.send(invitationMail(result.email, link));
        return { email: result.email, status: result.status, link };
      });
    },
  );

  app.delete<ById>(
    '/api/invitations/:id',
    { config: { access: 'members.invite' }, schema: { params: idParams } },
    async (request, reply) =>
      finish(
        request,
        reply,
        await members.withdrawInvitation(actorOf(request), request.params.id),
        'invitation_withdrawn',
      ),
  );

  app.get('/api/invite-code', { config: { access: 'members.invite' } }, async (request) => ({
    code: await members.getInviteCode(actorOf(request)),
  }));

  for (const [method, on] of [
    ['POST', true],
    ['DELETE', false],
  ] as const) {
    app.route({
      method,
      url: '/api/invite-code',
      config: { access: 'members.invite' },
      handler: async (request, reply) => {
        const actor = actorOf(request);
        const result = await members.setInviteCode(actor, on);
        if (!result) return forbid(reply);
        audit(request.log, 'invite_code_changed', { userId: actor.userId, on });
        return result;
      },
    });
  }

  app.post<ById>(
    '/api/members/:id/deactivate',
    { config: { access: 'members.deactivate' }, schema: { params: idParams } },
    async (request, reply) =>
      finish(
        request,
        reply,
        await members.deactivate(actorOf(request), request.params.id),
        'member_deactivated',
      ),
  );

  app.post<ById>(
    '/api/members/:id/reactivate',
    { config: { access: 'members.deactivate' }, schema: { params: idParams } },
    async (request, reply) =>
      finish(
        request,
        reply,
        await members.reactivate(actorOf(request), request.params.id),
        'member_reactivated',
      ),
  );

  app.put<ById & { Body: { role: InvitableRole } }>(
    '/api/members/:id/role',
    {
      config: { access: 'members.change_role' },
      schema: { params: idParams, body: object({ role: invitableRole }) },
    },
    async (request, reply) => {
      const { role } = request.body;
      const change = await members.changeRole(actorOf(request), request.params.id, role);
      return finish(request, reply, change, 'role_changed', { role });
    },
  );

  app.post<ById>(
    '/api/members/:id/transfer-ownership',
    { config: { access: 'workspace.transfer' }, schema: { params: idParams } },
    async (request, reply) =>
      finish(
        request,
        reply,
        await members.transfer(actorOf(request), request.params.id),
        'ownership_transferred',
      ),
  );

  app.post<ById>(
    '/api/members/:id/reset-link',
    { config: { access: 'members.reset_password' }, schema: { params: idParams } },
    async (request, reply) => {
      const actor = actorOf(request);
      const { id } = request.params;
      const result = await members.createResetToken(actor, id);
      if (result.status !== 'done') return refuseChange(reply, result.status);
      audit(request.log, 'reset_link_created', { userId: actor.userId, targetId: id });
      return { link: resetLink(publicUrl, result.token) };
    },
  );
}
