// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table spaces (
      id uuid primary key default uuidv7(),
      workspace_id uuid not null references workspaces on delete cascade,
      name text not null check (length(name) between 1 and 50),
      icon text check (length(icon) between 1 and 20),
      description text check (length(description) between 1 and 500),
      visibility text not null check (visibility in ('public', 'private')),
      default_role text not null check (default_role in ('viewer', 'editor')),
      archived_at timestamptz,
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on spaces (workspace_id)`.execute(db);

  // Without a role somebody joined by themselves, and has the default role of the space.
  await sql`
    create table space_members (
      space_id uuid not null references spaces on delete cascade,
      user_id uuid not null references users on delete cascade,
      role text check (role in ('admin', 'editor', 'commenter', 'viewer')),
      created_at timestamptz not null default now(),
      primary key (space_id, user_id)
    )`.execute(db);
  await sql`create index on space_members (user_id)`.execute(db);

  await sql`
    create table space_pins (
      user_id uuid not null references users on delete cascade,
      space_id uuid not null references spaces on delete cascade,
      primary key (user_id, space_id)
    )`.execute(db);
  await sql`create index on space_pins (space_id)`.execute(db);
}
