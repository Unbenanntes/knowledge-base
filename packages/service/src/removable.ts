// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** The repository this file belongs to. */
function repository(): string {
  let directory = import.meta.dirname;
  while (!existsSync(join(directory, 'pnpm-workspace.yaml'))) {
    const parent = dirname(directory);
    if (parent === directory) return import.meta.dirname;
    directory = parent;
  }
  return directory;
}

/** Whether `path` is `directory` or lies below it. */
function isWithin(path: string, directory: string): boolean {
  const way = relative(directory, path);
  return way === '' || (way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way));
}

/**
 * Decides whether a path may be deleted, and deletes nothing itself, so that dangerous paths can be
 * tested without risk. Returns the real path, or null if there is nothing at the path's parent.
 *
 * Only paths below the system's temporary directory are allowed. Empty and relative paths, the
 * temporary directory itself, and anything that touches the repository, the working directory or
 * the home directory are refused, also when a symbolic link leads there.
 */
export async function findRemovable(path: string): Promise<string | null> {
  const refusal = (reason: string): Error =>
    new Error(`refusing to delete ${JSON.stringify(path)}: ${reason}`);
  if (path.trim() === '') throw refusal('the path is empty');
  if (!isAbsolute(path)) throw refusal('the path is relative');

  const absolute = resolve(path);
  if (dirname(absolute) === absolute) throw refusal('it is the root directory');
  let parent: string;
  try {
    // Only the parent: a link at the end is deleted itself, not followed.
    parent = await realpath(dirname(absolute));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  const target = join(parent, basename(absolute));

  const temporary = await realpath(tmpdir());
  if (target === temporary || !isWithin(target, temporary)) {
    throw refusal(`it is not below ${temporary}`);
  }
  const source = await realpath(repository());
  if (isWithin(target, source) || isWithin(source, target)) {
    throw refusal('it touches the repository');
  }
  for (const kept of [process.cwd(), homedir()]) {
    if (isWithin(await realpath(kept), target)) throw refusal(`it contains ${kept}`);
  }
  return target;
}
