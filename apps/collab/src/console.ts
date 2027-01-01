// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { FastifyBaseLogger } from 'fastify';

/** The collaboration library prints its problems. This brings them into the format of the log. */
export function captureConsole(log: FastifyBaseLogger): void {
  const write = (...parts: unknown[]) => {
    const err = parts.find((part) => part instanceof Error);
    const reason = parts.find((part) => typeof part === 'string');
    log.warn({ err, reason }, 'collaboration library');
  };
  Object.assign(console, { error: write, warn: write });
}
