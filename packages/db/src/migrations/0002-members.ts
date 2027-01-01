// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table users add column deactivated_at timestamptz`.execute(db);

  // The lock makes a sign-in wait for a deactivation that is not finished, and the other way
  // round. So no session can appear after the sessions of the account were deleted.
  await sql`
    create function refuse_session_if_deactivated() returns trigger language plpgsql as $$
    begin
      perform from users where id = new.user_id and deactivated_at is null for share;
      if not found then
        raise exception 'the account is deactivated';
      end if;
      return new;
    end $$`.execute(db);
  await sql`
    create trigger session_needs_active_user before insert on sessions
    for each row execute function refuse_session_if_deactivated()`.execute(db);

  // Anyone with the code can join. Null: there is none.
  await sql`alter table workspaces add column invite_code text unique`.execute(db);

  // Only open invitations. A used or withdrawn one is deleted; the audit log keeps the record.
  await sql`
    create table invitations (
      id uuid primary key default uuidv7(),
      workspace_id uuid not null references workspaces on delete cascade,
      email text not null check (email = lower(email)),
      role text not null check (role in ('ws_admin', 'ws_member')),
      token_hash text not null unique,
      created_by uuid not null references users on delete cascade,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      unique (workspace_id, email)
    )`.execute(db);
  await sql`create index on invitations (created_by)`.execute(db);

  // One per account, so that a new link replaces the last one.
  await sql`
    create table password_resets (
      user_id uuid primary key references users on delete cascade,
      token_hash text not null unique,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null
    )`.execute(db);
}
