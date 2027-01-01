// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: 'tests/postgres.ts',
    projects: [
      'apps/*',
      'packages/*',
      { test: { name: 'toolchain', include: ['tests/**/*.test.ts'], testTimeout: 60_000 } },
    ],
  },
});
