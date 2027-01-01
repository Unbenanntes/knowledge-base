// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { join } from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  // Attachments need authorization, which the built-in optimizer does not forward.
  images: { unoptimized: true },
  output: 'standalone',
  outputFileTracingRoot: join(import.meta.dirname, '../..'),
  typedRoutes: true,
};

export default config;
