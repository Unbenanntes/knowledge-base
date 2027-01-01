// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Allowlist {
  /** SPDX expressions, compared as written in the package. See isAllowed(). */
  licenses: string[];
  /** Image references exactly as used, tag included. */
  images: Record<string, { license: string; source: string }>;
}

/** All parts of `A AND B` must be on the list. Anything more complex must be listed as written. */
export function isAllowed(license: string, licenses: string[]): boolean {
  return (
    licenses.includes(license) || license.split(' AND ').every((part) => licenses.includes(part))
  );
}

export function readAllowlist(): Allowlist {
  return JSON.parse(readFileSync(join(import.meta.dirname, 'allowlist.json'), 'utf8')) as Allowlist;
}

/** Tracked files and new files that are not ignored. */
export function listFiles(root: string): string[] {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file !== '' && existsSync(join(root, file)));
}
