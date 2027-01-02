// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { STATUS_CODES, type IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { Hocuspocus, type Connection } from '@hocuspocus/server';
import { createAuth, watchSessions, type AuthConfig, type Session } from '@kb/auth';
import { findDocumentAccess, type FindDocumentAccess } from '@kb/authz';
import { connect } from '@kb/db';
import type { FastifyInstance } from 'fastify';
import { WebSocketServer, type WebSocket } from 'ws';

export const PATH = '/collab';
/** Close codes that tell the client whether trying again makes sense. */
export const SIGNED_OUT = 4401;
const TRY_AGAIN = 1013;
const GOING_AWAY = 1001;

const SESSION_CHECK_MS = 3000;
const CLOSE_MS = 1000;
/** One message: a document that changed while offline, or a large paste. */
const MAX_MESSAGE_BYTES = 16 * 1024 * 1024;

/** Without a message, because the library prints every error that has one. */
const refusal = () => new Error();

/** One WebSocket of somebody who was signed in when it opened. */
interface Guest {
  sessionId: string;
  userId: string;
  isGone: boolean;
  close: (code: number, reason: string) => void;
}

interface Context {
  guest: Guest;
}

/**
 * Adds the WebSocket to a server. Every document that somebody opens is checked on its own, and
 * again every two seconds while it is open.
 */
export function addCollab(
  app: FastifyInstance,
  { databaseUrl, authSecret, publicUrl }: AuthConfig,
  customAccess?: FindDocumentAccess,
): void {
  const db = connect(databaseUrl, (error) => {
    app.log.error({ err: error }, 'lost a database connection');
  });
  const findAccess: FindDocumentAccess =
    customAccess ?? ((requests) => findDocumentAccess(db, requests));
  const auth = createAuth({
    db,
    secret: authSecret,
    publicUrl,
    allowPublicSignup: false,
    onError: (message) => {
      app.log.error({ reason: message }, 'session library');
    },
  });

  const guests = new Set<Guest>();
  const closeAll = (code: number, reason: string, sessionIds?: ReadonlySet<string>) => {
    for (const guest of guests) {
      if (!sessionIds || sessionIds.has(guest.sessionId)) guest.close(code, reason);
    }
  };
  const watch = watchSessions({
    databaseUrl,
    openSessions: () => [...guests].map(({ sessionId }) => sessionId),
    onRevoked: (sessionIds) => {
      closeAll(SIGNED_OUT, 'signed_out', sessionIds);
    },
    alsoCheck: async () => {
      const connections = [...documents.documents.values()].flatMap((document) =>
        document.getConnections(),
      ) as Connection<Context>[];
      const access = await findAccess(
        connections.map(({ context, document }) => ({
          userId: context.guest.userId,
          documentId: document.name,
        })),
      );
      for (const [index, connection] of connections.entries()) {
        if (access[index] === (connection.readOnly ? 'read' : 'edit')) continue;
        // The client can open the document again, and gets what it may have now.
        connection.close({ code: 1000, reason: 'access_changed' });
        const { userId } = connection.context.guest;
        app.log.info({ userId, documentId: connection.document.name }, 'closed a document');
      }
    },
    onUnknown: () => {
      closeAll(TRY_AGAIN, 'sessions_unknown');
    },
    onError: (error) => {
      app.log.error({ err: error }, 'cannot check the open sessions');
    },
  });

  const documents = new Hocuspocus<Context>({
    quiet: true,
    async onAuthenticate({ context: { guest }, documentName, connectionConfig }) {
      const request = { userId: guest.userId, documentId: documentName };
      const [access] = await findAccess([request]).catch((error: unknown) => {
        app.log.error({ err: error }, 'cannot check the access to a document');
        return [];
      });
      if (!access) throw refusal();
      connectionConfig.readOnly = access !== 'edit';
    },
    beforeHandleMessage({ connection, document }) {
      // Messages can still be waiting when the document or the whole socket is closed.
      return document.hasConnection(connection) ? Promise.resolve() : Promise.reject(refusal());
    },
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  let isStopping = false;

  const welcome = (socket: WebSocket, { id, user }: Session) => {
    const guest: Guest = {
      sessionId: id,
      userId: user.id,
      isGone: false,
      close(code, reason) {
        if (guest.isGone) return;
        guest.isGone = true;
        // The library only leaves the documents. It does not close the socket.
        client.handleClose({ code, reason });
        socket.close(code, reason);
        setTimeout(() => {
          socket.terminate();
        }, CLOSE_MS).unref();
        app.log.info({ userId: guest.userId, reason }, 'closed a connection');
      },
    };
    // Without the headers: nothing behind this line needs the cookie.
    const client = documents.handleConnection(socket, new Request(new URL(PATH, publicUrl)), {
      guest,
    });
    guests.add(guest);
    socket.on('message', (data: Buffer, isBinary) => {
      if (isBinary) client.handleMessage(data);
      else guest.close(1003, 'binary_only');
    });
    socket.on('close', (code, reason) => {
      guest.isGone = true;
      guests.delete(guest);
      client.handleClose({ code, reason: reason.toString() });
    });
    socket.on('error', (error) => {
      app.log.info({ err: error }, 'a connection failed');
    });
  };

  /** The session of a handshake, or the HTTP status that refuses it. */
  const admit = async ({ url, headers }: IncomingMessage): Promise<Session | number> => {
    if (url?.split('?')[0] !== PATH) return 404;
    // Other sites can open a WebSocket here, and the browser adds the cookie.
    if (headers.origin !== publicUrl) return 403;
    if (isStopping || !watch.isCurrent()) return 503;
    try {
      const { session } = await Promise.race([
        // This answer has no place for a cookie with a new date.
        auth.getSession(headers.cookie, { extend: false }),
        wait(SESSION_CHECK_MS, undefined, { ref: false }).then(() => {
          throw new Error('the database does not answer');
        }),
      ]);
      if (!session) return 401;
      // It can have changed during the wait, and then nobody would close this connection.
      return watch.isCurrent() ? session : 503;
    } catch (error) {
      app.log.error({ err: error }, 'cannot check a session');
      return 503;
    }
  };

  const onUpgrade = async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const onError = () => socket.destroy();
    socket.on('error', onError);
    const result = await admit(request);
    if (typeof result === 'number' || isStopping) {
      const status = typeof result === 'number' ? result : 503;
      socket.end(
        `HTTP/1.1 ${String(status)} ${STATUS_CODES[status] ?? ''}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
      return;
    }
    socket.off('error', onError);
    sockets.handleUpgrade(request, socket, head, (webSocket) => {
      welcome(webSocket, result);
    });
  };
  app.server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    void onUpgrade(request, socket, head);
  });

  // Before the server waits for its connections to end.
  app.addHook('preClose', async () => {
    isStopping = true;
    closeAll(GOING_AWAY, 'stopping');
    await documents.destroy();
    await watch.close();
  });
  app.addHook('onClose', () => db.destroy());
}
