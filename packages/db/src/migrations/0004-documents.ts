// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // The order is the one of bytes, which the keys in `position` are made for.
  await sql`
    create table documents (
      id uuid primary key default uuidv7(),
      space_id uuid not null references spaces on delete cascade,
      parent_id uuid check (parent_id <> id),
      position text collate "C" not null,
      title text not null check (length(title) <= 200),
      created_by uuid not null references users,
      created_at timestamptz not null default now(),
      deleted_at timestamptz,
      deleted_with uuid references documents,
      unique (space_id, id),
      foreign key (space_id, parent_id) references documents (space_id, id)
        on delete set null (parent_id),
      check ((deleted_at is null) = (deleted_with is null))
    )`.execute(db);
  // A document in the recycle bin keeps its position, and another one can take it meanwhile.
  await sql`
    create unique index documents_have_one_order on documents (space_id, parent_id, position)
    nulls not distinct where deleted_at is null`.execute(db);
  await sql`create index on documents (parent_id)`.execute(db);
  await sql`
    create index on documents (deleted_with) where deleted_with is not null`.execute(db);
}
