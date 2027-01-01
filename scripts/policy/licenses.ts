// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAllDocuments } from 'yaml';
import { isAllowed, type Allowlist } from './common.ts';

export type Lookup = (name: string, version: string) => Promise<string>;

const SEMVER = /^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/;

/** Every package in the lockfile, for all platforms, as `name@version`. */
export function lockedPackages(lockfile: string): string[] {
  return parseAllDocuments(lockfile).flatMap((document) => {
    if (document.errors[0]) throw document.errors[0];
    const { packages } = document.toJS() as { packages?: Record<string, unknown> };
    return Object.keys(packages ?? {});
  });
}

/** Licences of the installed packages. Without `-r` pnpm leaves out the workspace packages. */
function installedLicenses(root: string): Map<string, string> {
  const output = execFileSync('pnpm', ['-r', 'licenses', 'list', '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const groups = JSON.parse(output) as Record<string, { name: string; versions: string[] }[]>;
  return new Map(
    Object.entries(groups).flatMap(([license, packages]) =>
      packages.flatMap(({ name, versions }) =>
        versions.map((version) => [`${name}@${version}`, license] as const),
      ),
    ),
  );
}

export const askRegistry: Lookup = async (name, version) => {
  const response = await fetch(`https://registry.npmjs.org/${name}/${version}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`the npm registry answered ${String(response.status)}`);
  const { license } = (await response.json()) as { license?: unknown };
  return typeof license === 'string' ? license : 'Unknown';
};

/**
 * Checks every package in the lockfile. pnpm reports only what is installed on this platform, so the
 * registry is asked about the rest. A licence that cannot be determined is a problem.
 */
export async function checkLicenses(
  root: string,
  { licenses }: Pick<Allowlist, 'licenses'>,
  lookup: Lookup = askRegistry,
): Promise<string[]> {
  const installed = installedLicenses(root);
  const locked = lockedPackages(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'));
  const ids = [...new Set([...locked, ...installed.keys()])].sort();

  const problems = await Promise.all(
    ids.map(async (id) => {
      let license = installed.get(id);
      if (license === undefined) {
        const at = id.lastIndexOf('@');
        const version = id.slice(at + 1);
        if (!SEMVER.test(version)) return `${id}: not from the npm registry, licence unknown`;
        try {
          license = await lookup(id.slice(0, at), version);
        } catch (error) {
          return `${id}: licence lookup failed, ${String(error)}`;
        }
      }
      return isAllowed(license, licenses) ? null : `${id}: licence ${license} is not allowed`;
    }),
  );
  return problems.filter((problem) => problem !== null);
}
