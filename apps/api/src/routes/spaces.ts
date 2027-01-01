// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { SpaceRole } from '@kb/db';
import { audit, type AuditEvent } from '@kb/service';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { actorOf, forbid, refuse, refuseMissing } from '../access.ts';
import { isEmoji, object, singleLine, text, uuid } from '../schemas.ts';
import type { SpaceChange, Spaces, SpaceSettings } from '../spaces.ts';

interface InSpace {
  Params: { spaceId: string };
}
interface OfMember {
  Params: { spaceId: string; userId: string };
}

const settings = {
  name: singleLine(50),
  icon: { type: ['string', 'null'], maxLength: 20 },
  description: { anyOf: [text(500), { type: 'null' }] },
  visibility: { enum: ['public', 'private'] },
  defaultRole: { enum: ['viewer', 'editor'] },
};
const role = { enum: ['admin', 'editor', 'commenter', 'viewer'] };
const inSpace = object({ spaceId: uuid });
const ofMember = object({ spaceId: uuid, userId: uuid });

function refuseChange(reply: FastifyReply, status: Exclude<SpaceChange['status'], 'done'>) {
  switch (status) {
    case 'forbidden':
      return forbid(reply);
    case 'not_found':
      return refuseMissing(reply);
    case 'deactivated':
      return refuse(reply, 409, 'deactivated', 'This account is deactivated');
    case 'last_admin':
      return refuse(reply, 409, 'last_admin', 'The space needs another administrator first');
    case 'has_admin':
      return refuse(reply, 409, 'has_admin', 'The space has an administrator');
  }
}

/** Trims the texts. Null: the icon is something else than one emoji. */
function clean<T extends Partial<SpaceSettings>>(input: T): T | null {
  if (typeof input.icon === 'string' && !isEmoji(input.icon)) return null;
  return {
    ...input,
    ...(input.name !== undefined && { name: input.name.trim() }),
    ...(input.description && { description: input.description.trim() }),
  };
}

const refuseIcon = (reply: FastifyReply) =>
  refuse(reply, 400, 'bad_request', 'The icon must be one emoji');

export function addSpaceRoutes(app: FastifyInstance, spaces: Spaces): void {
  /** Answers a change, and records it if it was made. */
  const finish = (
    request: FastifyRequest<InSpace>,
    reply: FastifyReply,
    { status }: SpaceChange,
    event: AuditEvent,
    fields: Record<string, string | boolean> = {},
  ) => {
    if (status !== 'done') return refuseChange(reply, status);
    audit(request.log, event, {
      userId: actorOf(request).userId,
      spaceId: request.params.spaceId,
      ...fields,
    });
    return reply.code(204).send();
  };

  app.get('/api/people', { config: { access: 'people.read' } }, (request) =>
    spaces.people(actorOf(request)),
  );

  app.get('/api/spaces', { config: { access: 'spaces.list' } }, (request) =>
    spaces.list(actorOf(request)),
  );

  app.post<{ Body: Pick<SpaceSettings, 'name'> & Partial<SpaceSettings> }>(
    '/api/spaces',
    {
      config: { access: 'spaces.create' },
      schema: {
        body: object(
          { name: settings.name },
          {
            icon: settings.icon,
            description: settings.description,
            visibility: settings.visibility,
            defaultRole: settings.defaultRole,
          },
        ),
      },
    },
    async (request, reply) => {
      const input = clean(request.body);
      if (!input) return refuseIcon(reply);
      const actor = actorOf(request);
      const all: SpaceSettings = {
        icon: null,
        description: null,
        // Nobody should find out later that everybody could read along.
        visibility: 'private',
        defaultRole: 'viewer',
        ...input,
      };
      const id = await spaces.create(actor, all);
      const { visibility, defaultRole } = all;
      audit(request.log, 'space_created', {
        userId: actor.userId,
        spaceId: id,
        visibility,
        defaultRole,
      });
      return reply.code(201).send(await spaces.get(actor, id));
    },
  );

  app.get<InSpace>(
    '/api/spaces/:spaceId',
    { config: { access: 'documents.read' }, schema: { params: inSpace } },
    async (request, reply) =>
      (await spaces.get(actorOf(request), request.params.spaceId)) ?? refuseMissing(reply),
  );

  app.patch<InSpace & { Body: Partial<SpaceSettings> }>(
    '/api/spaces/:spaceId',
    {
      config: { access: 'space.manage' },
      schema: { params: inSpace, body: object({}, settings) },
    },
    async (request, reply) => {
      const input = clean(request.body);
      if (!input) return refuseIcon(reply);
      const { visibility, defaultRole } = input;
      return finish(
        request,
        reply,
        await spaces.update(actorOf(request), request.params.spaceId, input),
        'space_changed',
        { ...(visibility && { visibility }), ...(defaultRole && { defaultRole }) },
      );
    },
  );

  app.put<InSpace & { Body: { archived: boolean } }>(
    '/api/spaces/:spaceId/archived',
    {
      config: { access: 'space.archive' },
      schema: { params: inSpace, body: object({ archived: { type: 'boolean' } }) },
    },
    async (request, reply) => {
      const { archived } = request.body;
      const change = await spaces.setArchived(actorOf(request), request.params.spaceId, archived);
      return finish(request, reply, change, 'space_archived', { archived });
    },
  );

  app.put<InSpace & { Body: { pinned: boolean } }>(
    '/api/spaces/:spaceId/pinned',
    {
      config: { access: 'documents.read' },
      schema: { params: inSpace, body: object({ pinned: { type: 'boolean' } }) },
    },
    async (request, reply) => {
      const { spaceId } = request.params;
      await spaces.setPinned(actorOf(request), spaceId, request.body.pinned);
      return reply.code(204).send();
    },
  );

  app.post<InSpace>(
    '/api/spaces/:spaceId/join',
    { config: { access: 'documents.read' }, schema: { params: inSpace } },
    async (request, reply) =>
      finish(
        request,
        reply,
        await spaces.join(actorOf(request), request.params.spaceId),
        'space_joined',
      ),
  );

  app.post<InSpace>(
    '/api/spaces/:spaceId/leave',
    { config: { access: 'documents.read' }, schema: { params: inSpace } },
    async (request, reply) =>
      finish(
        request,
        reply,
        await spaces.leave(actorOf(request), request.params.spaceId),
        'space_left',
      ),
  );

  app.get<InSpace>(
    '/api/spaces/:spaceId/members',
    { config: { access: 'space.manage' }, schema: { params: inSpace } },
    (request) => spaces.members(request.params.spaceId),
  );

  app.put<OfMember & { Body: { role: SpaceRole } }>(
    '/api/spaces/:spaceId/members/:userId',
    {
      config: { access: 'space.manage' },
      schema: { params: ofMember, body: object({ role }) },
    },
    async (request, reply) => {
      const { spaceId, userId } = request.params;
      const change = await spaces.setMember(actorOf(request), spaceId, userId, request.body.role);
      return finish(request, reply, change, 'space_member_set', {
        targetId: userId,
        role: request.body.role,
      });
    },
  );

  app.delete<OfMember>(
    '/api/spaces/:spaceId/members/:userId',
    { config: { access: 'space.manage' }, schema: { params: ofMember } },
    async (request, reply) => {
      const { spaceId, userId } = request.params;
      const change = await spaces.removeMember(actorOf(request), spaceId, userId);
      return finish(request, reply, change, 'space_member_removed', { targetId: userId });
    },
  );

  app.get('/api/orphaned-spaces', { config: { access: 'spaces.assign_admin' } }, (request) =>
    spaces.listOrphaned(actorOf(request)),
  );

  app.post<InSpace & { Body: { userId: string } }>(
    '/api/orphaned-spaces/:spaceId/admin',
    {
      config: { access: 'spaces.assign_admin' },
      schema: { params: inSpace, body: object({ userId: uuid }) },
    },
    async (request, reply) => {
      const { userId } = request.body;
      const change = await spaces.assignAdmin(actorOf(request), request.params.spaceId, userId);
      return finish(request, reply, change, 'space_admin_assigned', { targetId: userId });
    },
  );
}
