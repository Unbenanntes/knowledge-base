// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Auth, Session } from '@kb/auth';
import {
  findActor,
  findSpaceAccess,
  mayDo,
  mayInSpace,
  SPACE_ACTIONS,
  WORKSPACE_ACTIONS,
  type Actor,
  type SpaceAction,
  type WorkspaceAction,
} from '@kb/authz';
import type { Database } from '@kb/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

/**
 * Who may call a route: anyone, people who are signed in, or people who may do this. What somebody
 * may do in a space is checked for the space in the address, `:spaceId`.
 */
export type Access = 'public' | 'session' | WorkspaceAction | SpaceAction;

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
  }
  interface FastifyRequest {
    /** Read it with sessionOf(). */
    currentSession: Session | null;
    /** Read it with actorOf(). */
    currentActor: Actor | null;
  }
}

export function refuse(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
): FastifyReply {
  return reply.code(statusCode).send({ statusCode, code, message });
}

export const refuseMissing = (reply: FastifyReply) => refuse(reply, 404, 'not_found', 'Not Found');

export const forbid = (reply: FastifyReply) =>
  refuse(reply, 403, 'forbidden', 'You are not allowed to do this');

/** The session of a request to a route that is not public. */
export function sessionOf(request: FastifyRequest): Session {
  if (!request.currentSession) throw new Error('this route does not require a session');
  return request.currentSession;
}

/** Who makes a request to a route that requires a role. */
export function actorOf(request: FastifyRequest): Actor {
  if (!request.currentActor) throw new Error('this route does not require a role');
  return request.currentActor;
}

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const isSpaceAction = (access: string): access is SpaceAction => access in SPACE_ACTIONS;
const isWorkspaceAction = (access: string): access is WorkspaceAction =>
  access in WORKSPACE_ACTIONS;

/** Checks every request, and that every route added afterwards says who may call it. */
export function addAccess(app: FastifyInstance, auth: Auth, db: Database, publicUrl: string): void {
  app.decorateRequest('currentSession', null);
  app.decorateRequest('currentActor', null);

  app.addHook('onRoute', ({ method, url, config }) => {
    const access = config?.access;
    if (
      !access ||
      !(
        ['public', 'session'].includes(access) ||
        isWorkspaceAction(access) ||
        (isSpaceAction(access) && url.includes('/:spaceId'))
      )
    ) {
      throw new Error(`${String(method)} ${url} does not say who may call it`);
    }
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    // Browsers send `Origin` with every request that can change something, and pages cannot
    // forge it. So another site cannot act for somebody who is signed in here.
    const isSafe = request.method === 'GET' || request.method === 'HEAD';
    if (!isSafe && request.headers.origin !== publicUrl) {
      return refuse(reply, 403, 'wrong_origin', 'The request must come from this site');
    }
    // createServer() added the health check before. It must not depend on the database.
    const { url, config } = request.routeOptions;
    if (request.is404 || url === '/healthz' || config.access === 'public') return;
    const { session, cookies } = await auth.getSession(request.headers.cookie);
    if (cookies.length > 0) reply.header('set-cookie', cookies);
    if (!session) return refuse(reply, 401, 'signed_out', 'Sign in first');
    request.currentSession = session;
    if (config.access === 'session') return;
    const actor = await findActor(db, session.user.id);
    if (!actor || !config.access) return forbid(reply);
    if (isSpaceAction(config.access)) {
      const { spaceId = '' } = request.params as { spaceId?: string };
      const space = UUID.test(spaceId) ? await findSpaceAccess(db, actor.userId, spaceId) : null;
      if (!space) return refuseMissing(reply);
      if (!mayInSpace(space, config.access)) return forbid(reply);
    } else if (!mayDo(actor.role, config.access)) return forbid(reply);
    request.currentActor = actor;
  });
}
