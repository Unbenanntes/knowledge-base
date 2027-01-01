// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { createAuth } from '@kb/auth';
import { connect } from '@kb/db';
import type { FastifyInstance } from 'fastify';
import { addAccess } from './access.ts';
import type { Config } from './config.ts';
import { addAuthRoutes } from './routes/auth.ts';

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
  addAccess(app, auth, config.publicUrl);
  addAuthRoutes(app, auth);
}
