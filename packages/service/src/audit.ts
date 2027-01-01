// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { FastifyBaseLogger } from 'fastify';

export type AuditEvent =
  'account_created' | 'sign_in' | 'sign_in_failed' | 'sign_in_locked' | 'sign_out';

/**
 * Records who did what, as a line with the field `audit`. People appear as their user ID: the log
 * is kept longer and read by more people than the accounts.
 */
export function audit(
  log: FastifyBaseLogger,
  event: AuditEvent,
  fields: Record<string, string | boolean | null>,
): void {
  log.info({ ...fields, audit: event }, 'audit');
}
