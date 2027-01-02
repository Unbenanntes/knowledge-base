// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';

const SWEEP_MS = 2000;
const QUERY_MS = 1000;
const RETRY_MS = 200;
/** With the second that closing a connection can take, this stays below 5 seconds. */
const MAX_UNCHECKED_MS = 3500;

export interface SessionWatchOptions {
  databaseUrl: string;
  /** The IDs of the sessions in use. */
  openSessions: () => Iterable<string>;
  onRevoked: (sessionIds: ReadonlySet<string>) => void;
  /** Runs each time all sessions have been checked. If it fails, nobody can say what is valid. */
  alsoCheck?: () => Promise<void>;
  /** Nobody can say any more which sessions are valid. Treat all of them as revoked. */
  onUnknown: () => void;
  /** Called once when the database stops answering, not for every attempt. */
  onError: (error: unknown) => void;
}

export interface SessionWatch {
  /** Whether revocations arrive at the moment. Accept nobody otherwise. */
  isCurrent: () => boolean;
  close: () => Promise<void>;
}

/**
 * Reports sessions that end while they are in use. The database announces each one that is
 * deleted. Asking for all of them every two seconds also finds the ones that expired, and the ones
 * whose announcement was lost. What else has to stay valid can be checked at the same time.
 */
export function watchSessions(options: SessionWatchOptions): SessionWatch {
  const { databaseUrl, openSessions, onRevoked, alsoCheck, onUnknown, onError } = options;
  const stop = new AbortController();
  const pause = (ms: number) => wait(ms, undefined, { signal: stop.signal }).catch(() => undefined);
  const inTime = (check: Promise<void>) =>
    Promise.race([
      check,
      wait(QUERY_MS, undefined, { ref: false }).then(() => {
        throw new Error('the check takes too long');
      }),
    ]);
  let isCurrent = false;
  let isFailing = false;
  let deadline: NodeJS.Timeout | undefined;

  const sweep = async (client: pg.Client) => {
    const startedAt = performance.now();
    const ids = [...new Set(openSessions())];
    const { rows } = await client.query<{ id: string }>(
      'select id from sessions where id = any($1::uuid[]) and expires_at > now()',
      [ids],
    );
    const valid = new Set(rows.map(({ id }) => id));
    const ended = new Set(ids.filter((id) => !valid.has(id)));
    if (ended.size > 0) onRevoked(ended);
    if (alsoCheck) await inTime(alsoCheck());
    isCurrent = true;
    isFailing = false;
    clearTimeout(deadline);
    deadline = setTimeout(
      () => {
        isCurrent = false;
        onUnknown();
      },
      MAX_UNCHECKED_MS - (performance.now() - startedAt),
    );
  };

  /** Listens and sweeps on one connection until something fails. */
  const watch = async () => {
    const client = new pg.Client({
      connectionString: databaseUrl,
      connectionTimeoutMillis: QUERY_MS,
      query_timeout: QUERY_MS,
    });
    // The next query fails as well. Without a listener the process would end.
    client.on('error', () => undefined);
    client.on('notification', ({ payload }) => {
      if (payload) onRevoked(new Set([payload]));
    });
    try {
      await client.connect();
      await client.query('listen session_revoked');
      while (!stop.signal.aborted) {
        await sweep(client);
        await pause(SWEEP_MS);
      }
    } finally {
      await client.end();
    }
  };

  const run = async () => {
    while (!stop.signal.aborted) {
      try {
        await watch();
      } catch (error) {
        if (!isFailing) onError(error);
        isFailing = true;
        await pause(RETRY_MS);
      }
    }
  };
  const running = run();

  return {
    isCurrent: () => isCurrent,
    async close() {
      stop.abort();
      await running;
      clearTimeout(deadline);
    },
  };
}
