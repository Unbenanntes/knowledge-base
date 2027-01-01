// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { remove } from './remove.ts';

export interface TemporaryDirectory extends AsyncDisposable {
  readonly path: string;
}

/**
 * A new, empty directory for one test, deleted at the end of the block, also when the test fails:
 *
 *   await using directory = await temporaryDirectory();
 *
 * If it cannot be created there is nothing to clean up, and nothing is deleted.
 */
export async function temporaryDirectory(): Promise<TemporaryDirectory> {
  const path = await mkdtemp(join(await realpath(tmpdir()), 'kb-test-'));
  return { path, [Symbol.asyncDispose]: () => remove(path) };
}
