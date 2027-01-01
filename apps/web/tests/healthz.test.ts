// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { expect, it } from 'vitest';
import { GET } from '../app/healthz/route.ts';

it('answers /healthz and reveals only the status', async () => {
  const response = GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});
