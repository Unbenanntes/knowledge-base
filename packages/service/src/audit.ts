// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { FastifyBaseLogger } from 'fastify';

export type AuditEvent =
  | 'account_created'
  | 'document_deleted'
  | 'document_purged'
  | 'document_restored'
  | 'invitation_withdrawn'
  | 'invite_code_changed'
  | 'member_deactivated'
  | 'member_reactivated'
  | 'members_invited'
  | 'ownership_transferred'
  | 'password_reset'
  | 'password_reset_requested'
  | 'reset_link_created'
  | 'role_changed'
  | 'sign_in'
  | 'sign_in_failed'
  | 'sign_in_locked'
  | 'sign_out'
  | 'space_admin_assigned'
  | 'space_archived'
  | 'space_changed'
  | 'space_created'
  | 'space_joined'
  | 'space_left'
  | 'space_member_removed'
  | 'space_member_set'
  | 'trash_emptied';

/**
 * Records who did what, as a line with the field `audit`. People appear as their user ID: the log
 * is kept longer and read by more people than the accounts.
 */
export function audit(
  log: FastifyBaseLogger,
  event: AuditEvent,
  fields: Record<string, string | number | boolean | null>,
): void {
  log.info({ ...fields, audit: event }, 'audit');
}
