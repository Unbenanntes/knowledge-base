// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { pino, type DestinationStream, type Logger } from 'pino';

export type Log = Logger;

const SENSITIVE_KEY =
  /password|passphrase|secret|token|authorization|cookie|signature|signedurl|(?:api|access|master|private)key|^(?:body|content|html|markdown|text)$/;
const REDACTED = '[redacted]';

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Hides values by the name of their key. Class instances are left to the serializers. */
function redactKeys(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.map((item) => redactKeys(item, depth + 1));
  if (!isPlain(value)) return value;
  if (depth > 8) return REDACTED;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      SENSITIVE_KEY.test(key.toLowerCase().replace(/[-_]/g, ''))
        ? REDACTED
        : redactKeys(child, depth + 1),
    ]),
  );
}

/** Hides the query and the credentials of every URL in a finished line: signed links, tokens, DSNs. */
function redactUrls(line: string): string {
  return line
    .replace(/(\b[a-z][\w+.-]*:\/\/)[^\s/"'\\@]+@/gi, `$1${REDACTED}@`)
    .replace(/(\b[a-z][\w+.-]*:\/\/[^\s"'\\?#]*)[?#][^\s"'\\]*/gi, `$1?${REDACTED}`);
}

interface RequestLike {
  id?: unknown;
  method?: unknown;
  routeOptions?: { url?: string | undefined };
}

interface ErrorLike extends Error {
  code?: unknown;
  statusCode?: unknown;
}

/**
 * One JSON object per line: `time`, `level`, `service`, `msg` and the fields of the call.
 *
 * Lines never hold passwords, tokens, signed links or document text. Requests are logged with the
 * pattern of their route, because the real path and query can hold one-time tokens.
 */
export function createLog(service: string, destination?: DestinationStream): Log {
  const log = pino(
    {
      level: process.env.LOG_LEVEL ?? 'info',
      base: { service },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        level: (label) => ({ level: label }),
        log: (fields) => redactKeys(fields) as Record<string, unknown>,
      },
      serializers: {
        req: ({ id, method, routeOptions }: RequestLike) => ({
          id,
          method,
          route: routeOptions?.url ?? null,
        }),
        res: ({ statusCode }: { statusCode?: unknown }) => ({ statusCode }),
        // Other properties are dropped: database drivers put row values there.
        err: ({ name, message, code, statusCode, stack }: ErrorLike) => ({
          name,
          message,
          code,
          statusCode,
          stack,
        }),
      },
      hooks: { streamWrite: redactUrls },
    },
    destination ?? pino.destination(1),
  );
  // pino does not pass the fields of a child logger to `formatters.log`. Children inherit this.
  const child = Reflect.get(log as object, 'child') as (fields: object, options?: object) => Log;
  return Object.assign(log, {
    child(this: Log, fields: object, options?: object) {
      return Reflect.apply(child, this, [redactKeys(fields), options]) as Log;
    },
  });
}
