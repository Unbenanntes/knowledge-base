// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Auth, Session } from '@kb/auth';
import {
  findActor,
  findDocument,
  findSpaceAccess,
  mayDo,
  mayInSpace,
  mayWithDocument,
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
 * may do in a space is checked for the space or the document in the address, `:spaceId` or
 * `:documentId`.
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

const isSpaceAction = (access: string): access is SpaceAction => access in SPACE_ACTIONS;
const isWorkspaceAction = (access: string): access is WorkspaceAction =>
  access in WORKSPACE_ACTIONS;

/** Whether somebody may do it in the space or with the document in the address. */
async function checkTarget(
  db: Database,
  userId: string,
  { spaceId, documentId }: { spaceId?: string; documentId?: string },
  action: SpaceAction,
): Promise<'allowed' | 'forbidden' | 'not_found'> {
  if (documentId === undefined) {
    const space = await findSpaceAccess(db, userId, spaceId ?? '');
    if (!space) return 'not_found';
    return mayInSpace(space, action) ? 'allowed' : 'forbidden';
  }
  const document = await findDocument(db, userId, documentId);
  if (!document) return 'not_found';
  if (mayWithDocument(document, action)) return 'allowed';
  // For the readers of the space, a document in the recycle bin is gone.
  return document.isDeleted && mayInSpace(document, 'documents.read') ? 'not_found' : 'forbidden';
}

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
        (isSpaceAction(access) && /\/:(?:space|document)Id(?:\/|$)/.test(url))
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
      const result = await checkTarget(db, actor.userId, request.params as object, config.access);
      if (result === 'not_found') return refuseMissing(reply);
      if (result === 'forbidden') return forbid(reply);
    } else if (!mayDo(actor.role, config.access)) return forbid(reply);
    request.currentActor = actor;
  });
}
