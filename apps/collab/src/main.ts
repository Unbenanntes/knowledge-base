// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { readAuthConfig } from '@kb/auth';
import { startService } from '@kb/service';
import { addCollab } from './app.ts';
import { captureConsole } from './console.ts';

await startService('collab', (app) => {
  captureConsole(app.log);
  addCollab(app, readAuthConfig(process.env));
});
