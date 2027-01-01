// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table users (
      id uuid primary key default uuidv7(),
      name text not null check (length(name) between 1 and 100),
      email text not null unique check (email = lower(email)),
      email_verified boolean not null default false,
      image text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`.execute(db);

  await sql`
    create table sessions (
      id uuid primary key default uuidv7(),
      user_id uuid not null references users on delete cascade,
      token text not null unique,
      expires_at timestamptz not null,
      ip_address text,
      user_agent text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on sessions (user_id)`.execute(db);

  // A trigger, so that it covers every way to delete a session, also a cascade or plain SQL.
  await sql`
    create function notify_session_revoked() returns trigger language plpgsql as $$
    begin
      perform pg_notify('session_revoked', old.id::text);
      return null;
    end $$`.execute(db);
  await sql`
    create trigger session_revoked after delete on sessions
    for each row execute function notify_session_revoked()`.execute(db);

  await sql`
    create table accounts (
      id uuid primary key default uuidv7(),
      user_id uuid not null references users on delete cascade,
      provider_id text not null,
      account_id text not null,
      password text,
      access_token text,
      refresh_token text,
      id_token text,
      access_token_expires_at timestamptz,
      refresh_token_expires_at timestamptz,
      scope text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      unique (provider_id, account_id)
    )`.execute(db);
  await sql`create index on accounts (user_id)`.execute(db);

  await sql`
    create table verifications (
      id uuid primary key default uuidv7(),
      identifier text not null,
      value text not null,
      expires_at timestamptz not null,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on verifications (identifier)`.execute(db);

  await sql`
    create table workspaces (
      id uuid primary key default uuidv7(),
      name text not null check (length(name) between 1 and 100),
      created_at timestamptz not null default now()
    )`.execute(db);

  await sql`
    create table workspace_members (
      workspace_id uuid not null references workspaces on delete cascade,
      user_id uuid not null references users on delete cascade,
      role text not null check (role in ('ws_owner', 'ws_admin', 'ws_member')),
      created_at timestamptz not null default now(),
      primary key (workspace_id, user_id)
    )`.execute(db);
  await sql`create index on workspace_members (user_id)`.execute(db);
  await sql`
    create unique index workspace_has_one_owner on workspace_members (workspace_id)
    where role = 'ws_owner'`.execute(db);

  await sql`
    create table sign_in_attempts (
      email_hash text primary key,
      failures integer not null,
      locked_until timestamptz,
      updated_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on sign_in_attempts (updated_at)`.execute(db);
}
