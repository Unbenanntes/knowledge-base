// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import fastify, { LogController, type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { createLog } from './log.ts';

/** An HTTP server that logs in the common format and answers `GET /healthz`. */
export function createServer(log: FastifyBaseLogger): FastifyInstance {
  const app = fastify({
    loggerInstance: log,
    logController: new LogController({
      // Probes arrive every few seconds.
      disableRequestLogging: (request) => request.routeOptions.url === '/healthz',
    }),
  });
  // The default handler logs and returns the path, which can hold a token.
  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'Not Found' }),
  );
  // Says that the process answers. It reveals nothing else, because anyone may ask.
  app.get('/healthz', () => ({ status: 'ok' }));
  return app;
}

function readPort(value: string | undefined): number {
  const port = Number(value);
  if (!value || !Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`PORT must be a port number, got ${JSON.stringify(value)}`);
  }
  return port;
}

/** Runs a service on `HOST` and `PORT` until SIGTERM or SIGINT, then lets open requests finish. */
export async function startService(name: string): Promise<void> {
  const log = createLog(name);
  const app = createServer(log);
  const stop = (signal: string): void => {
    log.info({ signal }, 'stopping');
    app.close().then(
      () => {
        log.info('stopped');
      },
      (error: unknown) => {
        log.error({ err: error }, 'could not stop cleanly');
        process.exitCode = 1;
      },
    );
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: readPort(process.env.PORT) });
  } catch (error) {
    log.fatal({ err: error }, 'could not start');
    process.exitCode = 1;
  }
}
