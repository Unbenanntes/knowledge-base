// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { startService } from '@kb/service';
import { addApi } from './app.ts';
import { readConfig } from './config.ts';

await startService('api', (app) => {
  addApi(app, readConfig(process.env));
});
