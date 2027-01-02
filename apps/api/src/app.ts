// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { createAuth } from '@kb/auth';
import { connect } from '@kb/db';
import type { FastifyInstance } from 'fastify';
import { addAccess } from './access.ts';
import type { Config } from './config.ts';
import { createDocuments } from './documents.ts';
import { createMailer } from './mail.ts';
import { addAuthRoutes } from './routes/auth.ts';
import { addDocumentRoutes } from './routes/documents.ts';
import { addMemberRoutes } from './routes/members.ts';
import { addSpaceRoutes } from './routes/spaces.ts';
import { createSpaces } from './spaces.ts';

/** Adds everything the API does to a server. */
export function addApi(app: FastifyInstance, config: Config): void {
  const db = connect(config.databaseUrl, (error) => {
    app.log.error({ err: error }, 'lost a database connection');
  });
  app.addHook('onClose', () => db.destroy());
  const auth = createAuth({
    db,
    secret: config.authSecret,
    publicUrl: config.publicUrl,
    allowPublicSignup: config.allowPublicSignup,
    onError: (message) => {
      app.log.error({ reason: message }, 'session library');
    },
  });
  const mailer = createMailer(config.mail, app.log);
  app.addHook('onClose', () => mailer.close());
  const { publicUrl } = config;
  addAccess(app, auth, db, publicUrl);
  addAuthRoutes(app, { auth, db, mailer, publicUrl });
  addMemberRoutes(app, { auth, mailer, publicUrl });
  addSpaceRoutes(app, createSpaces(db));
  addDocumentRoutes(app, createDocuments(db));
}
