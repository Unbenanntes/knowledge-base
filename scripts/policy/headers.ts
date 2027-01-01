// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles } from './common.ts';

const CODE = /\.(?:[cm]?[jt]sx?|s?css|sql|sh)$|^\.githooks\//;
const HEADER =
  /^(?:#!.*\n)?(?:\/\/|\/\*|#|--) Copyright \(c\) 20\d\d Unbenanntes n\.e\.V\.\n(?:\/\/|[ ]\*|#|--) SPDX-License-Identifier: MIT(?: \*\/)?\n/;

export function needsHeader(file: string): boolean {
  return CODE.test(file);
}

export function hasHeader(text: string): boolean {
  return HEADER.test(text);
}

export function checkHeaders(root: string): string[] {
  return listFiles(root)
    .filter((file) => needsHeader(file) && !hasHeader(readFileSync(join(root, file), 'utf8')))
    .map((file) => `${file}: the copyright and SPDX header is missing`);
}
