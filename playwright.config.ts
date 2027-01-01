// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { defineConfig, devices } from '@playwright/test';

// Run it with `pnpm e2e`, which starts the services with an empty database first.
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/build',
  forbidOnly: true,
  reporter: 'list',
  // The tests tell one story: each one continues where the last one stopped.
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.PUBLIC_URL ?? 'http://localhost:3100',
    permissions: ['clipboard-read', 'clipboard-write'],
    trace: 'retain-on-failure',
  },
});
