// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { rm } from 'node:fs/promises';
import { findRemovable } from './removable.ts';

/**
 * Deletes a file or directory tree below the temporary directory; see findRemovable() for what is
 * refused. The only place that may delete from disk; lint enforces it. A missing path is fine.
 */
export async function remove(path: string): Promise<void> {
  const target = await findRemovable(path);
  if (target !== null) await rm(target, { recursive: true, force: true });
}
