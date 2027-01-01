// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { NextConfig } from 'next';

const config: NextConfig = {
  // Attachments need authorization, which the built-in optimizer does not forward.
  images: { unoptimized: true },
  typedRoutes: true,
};

export default config;
