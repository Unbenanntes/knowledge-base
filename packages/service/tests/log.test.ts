// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { createLog } from '../src/log.ts';
import { createServer } from '../src/server.ts';

function capture() {
  const lines: string[] = [];
  const log = createLog('test', { write: (line) => void lines.push(line) });
  return {
    log,
    text: () => lines.join(''),
    entries: () => lines.map((line) => JSON.parse(line) as object),
  };
}

describe('log format', () => {
  it('is one JSON object per line with time, level, service and message', () => {
    const { log, entries } = capture();
    log.warn({ spaceId: 7 }, 'moved');
    expect(entries()).toEqual([
      {
        time: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) as string,
        level: 'warn',
        service: 'test',
        spaceId: 7,
        msg: 'moved',
      },
    ]);
  });

  it('keeps line breaks inside one line', () => {
    const { log, text } = capture();
    log.info('first\n{"level":"forged"}');
    expect(text().trimEnd().split('\n')).toHaveLength(1);
  });
});

describe('secrets in the log', () => {
  const secret = 'hunter2';

  it.each([
    ['a password', { password: secret }],
    ['a nested token', { user: { resetToken: secret } }],
    ['a token in a list', { links: [{ token: secret }] }],
    ['a header', { headers: { Authorization: secret, 'set-cookie': secret, 'x-api-key': secret } }],
    ['a master key', { MEILI_MASTER_KEY: secret }],
    ['document text', { document: { content: { text: secret } }, body: secret }],
    ['a signed link', { target: `https://s3.local/a/b.png?X-Amz-Signature=${secret}` }],
    ['a token in a fragment', { target: `https://kb.local/reset#${secret}` }],
    ['a database address', { target: `postgres://kb:${secret}@db:5432/kb` }],
    ['a signed link in an error', { err: new Error(`GET https://s3.local/a?sig=${secret}`) }],
    ['row values on an error', { err: Object.assign(new Error('x'), { detail: secret }) }],
  ])('hides %s', (_, fields) => {
    const { log, text } = capture();
    log.info(fields, 'event');
    log.child(fields).info('child event');
    expect(text()).toContain('child event');
    expect(text()).not.toContain(secret);
  });

  it('hides a signed link in the message and leaves valid JSON', () => {
    const { log, entries } = capture();
    log.info(`fetched "https://s3.local/a?sig=${secret}" twice`);
    expect(entries()).toEqual([
      expect.objectContaining({ msg: 'fetched "https://s3.local/a?[redacted]" twice' }),
    ]);
  });
});

describe('server', () => {
  it('answers /healthz to anyone and reveals only the status', async () => {
    const { log, text } = capture();
    await using app = createServer(log);
    const response = await app.inject('/healthz');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(text()).toBe('');
  });

  it('logs requests by route, without path, query, headers or body', async () => {
    const { log, text } = capture();
    await using app = createServer(log);
    app.post('/invites/:token', () => ({}));
    app.post('/fail/:token', () => {
      throw new Error('broken');
    });
    const headers = { cookie: 'hunter2', 'content-type': 'application/json' };
    for (const [url, payload] of [
      ['/invites/hunter2?q=hunter2', '{ "a": "hunter2" }'],
      ['/invites/hunter2', '{ "a": hunter2 }'],
      ['/fail/hunter2', '{}'],
      ['/missing/hunter2', '{}'],
    ] as const) {
      await app.inject({ method: 'POST', url, headers, payload });
    }
    expect(text()).toContain('"/invites/:token"');
    expect(text()).toContain('broken');
    expect(text()).not.toContain('hunter2');
  });
});
