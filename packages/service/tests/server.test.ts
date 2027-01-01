// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { Writable } from 'node:stream';
import { expect, it } from 'vitest';
import { createLog, createServer } from '../src/index.ts';

function server() {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { app: createServer(createLog('test', destination)), lines };
}

it('logs an unexpected error, but does not send its message', async () => {
  const { app, lines } = server();
  app.get('/fail', () => {
    throw new Error('relation "users" does not exist');
  });
  const response = await app.inject('/fail');
  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({
    statusCode: 500,
    code: 'internal',
    message: 'Internal Server Error',
  });
  expect(lines.join('')).toContain('relation');
});

it('refuses input of the wrong type or with unknown fields instead of changing it', async () => {
  const { app } = server();
  const schema = {
    body: {
      type: 'object',
      properties: { count: { type: 'integer' } },
      additionalProperties: false,
    },
  };
  app.post('/', { schema }, () => ({ accepted: true }));
  const send = async (payload: object) =>
    (await app.inject({ method: 'POST', url: '/', payload })).statusCode;
  expect(await send({ count: 1 })).toBe(200);
  expect(await send({ count: '1' })).toBe(400);
  expect(await send({ count: 1, admin: true })).toBe(400);
});
