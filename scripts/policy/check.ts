// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Fails when a dependency, container image or source file breaks the licence rules.
//
//   node scripts/policy/check.ts [root]
import { resolve } from 'node:path';
import { readAllowlist } from './common.ts';
import { checkHeaders } from './headers.ts';
import { checkImages } from './images.ts';
import { checkLicenses } from './licenses.ts';

const root = resolve(process.argv[2] ?? '.');
const allowlist = readAllowlist();
const problems = [
  ...(await checkLicenses(root, allowlist)),
  ...checkImages(root, allowlist),
  ...checkHeaders(root),
];
for (const problem of problems) console.error(problem);
if (problems.length > 0) {
  console.error(`${String(problems.length)} problem(s). See CONTRIBUTING.md, "Dependencies".`);
  process.exitCode = 1;
} else {
  console.log('Licences, images and headers are in order.');
}
