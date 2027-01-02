// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// Starts a second copy of the services with an empty database, runs the browser tests against it
// and deletes it again. Arguments go to Playwright. It takes three ports from E2E_PORT on: Docker
// Desktop says nothing if another program has one, and then the pages cannot be reached.
import { spawnSync } from 'node:child_process';

const port = Number(process.env.E2E_PORT ?? 3100);
const env = {
  ...process.env,
  WEB_PORT: String(port),
  API_PORT: String(port + 1),
  COLLAB_PORT: String(port + 2),
  PUBLIC_URL: `http://localhost:${String(port)}`,
  // Whatever `.env` says, these tests start without mail and with sign-up by invitation.
  ALLOW_PUBLIC_SIGNUP: 'false',
  SMTP_URL: '',
  MAIL_FROM: '',
};
const run = (command: string, ...args: string[]) =>
  spawnSync(command, args, { env, stdio: 'inherit' }).status === 0;
const compose = (...args: string[]) =>
  run('docker', 'compose', '--project-name', 'kb-e2e', ...args);
const deleteAll = () => compose('down', '--volumes', '--timeout', '1');

const isStarted =
  run(process.execPath, 'scripts/create-env.ts') &&
  deleteAll() &&
  compose('up', '--build', '--detach', '--wait', '--wait-timeout', '180', 'web', 'api', 'collab');
const isPassed = isStarted && run('pnpm', 'exec', 'playwright', 'test', ...process.argv.slice(2));
if (!isPassed) compose('logs', '--no-color');
const isDeleted = deleteAll();
process.exitCode = isPassed && isDeleted ? 0 : 1;
