// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { findSpaceIds, type Actor, type SpaceAction } from '@kb/authz';
import type { Database, Tables } from '@kb/db';
import { generateKeyBetween } from 'fractional-indexing';
import { sql, type Selectable } from 'kysely';
import { inLockedSpace } from './locked.ts';

export interface Document {
  id: string;
  spaceId: string;
  /** Null: at the top of the space. */
  parentId: string | null;
  /** Empty: nobody has given it one yet. */
  title: string;
  /** Whether it is in the recycle bin. */
  isDeleted: boolean;
}

export type TreeNode = Pick<Document, 'id' | 'parentId' | 'title'>;

/** What somebody deleted at once. */
export interface TrashEntry {
  id: string;
  spaceId: string;
  title: string;
  deletedAt: Date;
  /** How many documents below it went with it. */
  descendants: number;
}

export type Refusal =
  | 'not_found'
  | 'forbidden'
  /** The parent or the neighbour is not there any more. */
  | 'tree_changed'
  /** A document cannot be below itself. */
  | 'cycle';

type Result<Value = object> = Promise<({ status: 'done' } & Value) | { status: Refusal }>;
type Row = Selectable<Tables['documents']>;

/** The space of a document never changes, so it can be locked before the document is read. */
export function createDocuments(db: Database) {
  /** Changes a document that is in the tree, or one that is an entry of the recycle bin. */
  const change = async <Value>(
    actor: Actor,
    documentId: string,
    action: SpaceAction,
    place: 'tree' | 'trash',
    make: (transaction: Database, document: Row) => Result<Value>,
  ): Result<Value> => {
    const find = (connection: Database) =>
      connection
        .selectFrom('documents')
        .selectAll()
        .where('id', '=', documentId)
        .executeTakeFirst();
    const spaceId = (await find(db))?.space_id;
    if (!spaceId) return { status: 'not_found' };
    return inLockedSpace(db, actor, spaceId, action, async (transaction) => {
      const document = await find(transaction);
      if (!document) return { status: 'not_found' };
      const isThere = document.deleted_with === (place === 'tree' ? null : document.id);
      return isThere ? make(transaction, document) : { status: 'not_found' };
    });
  };

  const inTree = (connection: Database, spaceId: string) =>
    connection
      .selectFrom('documents')
      .where('space_id', '=', spaceId)
      .where('deleted_at', 'is', null);

  const siblings = (connection: Database, spaceId: string, parentId: string | null) =>
    inTree(connection, spaceId).where('parent_id', 'is not distinct from', parentId);

  const isInTree = async (connection: Database, spaceId: string, documentId: string) =>
    Boolean(
      await inTree(connection, spaceId)
        .select('id')
        .where('id', '=', documentId)
        .executeTakeFirst(),
    );

  const endOf = async (connection: Database, spaceId: string, parentId: string | null) => {
    const last = await siblings(connection, spaceId, parentId)
      .select('position')
      .orderBy('position', 'desc')
      .limit(1)
      .executeTakeFirst();
    return generateKeyBetween(last?.position, null);
  };

  /** Whether `documentId` is `ancestorId` or somewhere below it. */
  const isWithin = async (connection: Database, documentId: string, ancestorId: string) => {
    const row = await connection
      .withRecursive('path', (query) =>
        query
          .selectFrom('documents')
          .select(['id', 'parent_id'])
          .where('id', '=', documentId)
          .unionAll(
            query
              .selectFrom('documents')
              .innerJoin('path', 'path.parent_id', 'documents.id')
              .select(['documents.id', 'documents.parent_id']),
          ),
      )
      .selectFrom('path')
      .select('id')
      .where('id', '=', ancestorId)
      .executeTakeFirst();
    return Boolean(row);
  };

  const toDocument = ({ id, space_id, parent_id, title, deleted_at }: Row): Document => ({
    id,
    spaceId: space_id,
    parentId: parent_id,
    title,
    isDeleted: deleted_at !== null,
  });

  return {
    /** All documents of a space. Those with the same parent are in their order. */
    tree: (spaceId: string): Promise<TreeNode[]> =>
      inTree(db, spaceId)
        .select(['id', 'parent_id as parentId', 'title'])
        .orderBy('position')
        .execute(),

    async get(documentId: string): Promise<Document | null> {
      const row = await db
        .selectFrom('documents')
        .selectAll()
        .where('id', '=', documentId)
        .executeTakeFirst();
      return row ? toDocument(row) : null;
    },

    /** Adds a document after the others with the same parent. */
    create: (
      actor: Actor,
      spaceId: string,
      { parentId, title }: Pick<Document, 'parentId' | 'title'>,
    ): Result<{ document: Document }> =>
      inLockedSpace(db, actor, spaceId, 'documents.edit', async (transaction) => {
        if (parentId !== null && !(await isInTree(transaction, spaceId, parentId))) {
          return { status: 'tree_changed' };
        }
        const row = await transaction
          .insertInto('documents')
          .values({
            space_id: spaceId,
            parent_id: parentId,
            position: await endOf(transaction, spaceId, parentId),
            title,
            created_by: actor.userId,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        return { status: 'done', document: toDocument(row) };
      }),

    rename: (actor: Actor, documentId: string, title: string): Result =>
      change<object>(actor, documentId, 'documents.edit', 'tree', async (transaction) => {
        await transaction
          .updateTable('documents')
          .set({ title })
          .where('id', '=', documentId)
          .execute();
        return { status: 'done' };
      }),

    /**
     * Moves a document with everything below it: behind a neighbour, or to the front. Only its own
     * row changes (FR-2.2).
     */
    move: (
      actor: Actor,
      documentId: string,
      { parentId, afterId }: { parentId: string | null; afterId: string | null },
    ): Result =>
      change<object>(
        actor,
        documentId,
        'documents.move',
        'tree',
        async (transaction, { space_id }) => {
          if (parentId !== null) {
            if (!(await isInTree(transaction, space_id, parentId))) {
              return { status: 'tree_changed' };
            }
            if (await isWithin(transaction, parentId, documentId)) return { status: 'cycle' };
          }
          const others = siblings(transaction, space_id, parentId)
            .select('position')
            .where('id', '!=', documentId);
          const before =
            afterId === null ? null : await others.where('id', '=', afterId).executeTakeFirst();
          if (before === undefined) return { status: 'tree_changed' };
          const after = await others
            .$if(before !== null, (query) => query.where('position', '>', before?.position ?? ''))
            .orderBy('position')
            .limit(1)
            .executeTakeFirst();
          await transaction
            .updateTable('documents')
            .set({
              parent_id: parentId,
              position: generateKeyBetween(before?.position, after?.position),
            })
            .where('id', '=', documentId)
            .execute();
          return { status: 'done' };
        },
      ),

    /** Puts a document and everything below it into the recycle bin. */
    remove: (actor: Actor, documentId: string): Result<{ count: number }> =>
      change(actor, documentId, 'documents.delete', 'tree', async (transaction) => {
        // What is in the recycle bin already stays an entry of its own.
        const { numUpdatedRows } = await transaction
          .withRecursive('branch', (query) =>
            query
              .selectFrom('documents')
              .select('id')
              .where('id', '=', documentId)
              .unionAll(
                query
                  .selectFrom('documents')
                  .innerJoin('branch', 'branch.id', 'documents.parent_id')
                  .select('documents.id')
                  .where('documents.deleted_at', 'is', null),
              ),
          )
          .updateTable('documents')
          .set({ deleted_at: sql<Date>`now()`, deleted_with: documentId })
          .where('id', 'in', (query) => query.selectFrom('branch').select('id'))
          .executeTakeFirst();
        return { status: 'done', count: Number(numUpdatedRows) };
      }),

    /** The entries of the recycle bins that somebody may use, the newest first. */
    async trash({ userId }: Actor): Promise<TrashEntry[]> {
      const spaceIds = await findSpaceIds(db, userId, 'documents.delete');
      if (spaceIds.length === 0) return [];
      return db
        .selectFrom('documents')
        .select((expression) => [
          'id',
          'space_id as spaceId',
          'title',
          'deleted_at as deletedAt',
          expression
            .selectFrom('documents as other')
            .select(sql<number>`count(*)::int - 1`.as('count'))
            .whereRef('other.deleted_with', '=', 'documents.id')
            .$asScalar()
            .$notNull()
            .as('descendants'),
        ])
        .where('space_id', 'in', spaceIds)
        .whereRef('deleted_with', '=', 'id')
        .orderBy('deleted_at', 'desc')
        .orderBy('id')
        .$narrowType<{ deletedAt: Date }>()
        .execute();
    },

    /**
     * Brings back what went into the recycle bin together. It returns to its place, or to the end
     * of the space if its parent is gone.
     */
    restore: (actor: Actor, documentId: string): Result<{ document: Document; count: number }> =>
      change(actor, documentId, 'documents.delete', 'trash', async (transaction, document) => {
        const { space_id, parent_id, position } = document;
        const isParentThere =
          parent_id === null || (await isInTree(transaction, space_id, parent_id));
        const target = { parent_id: isParentThere ? parent_id : null, position };
        if (isParentThere) {
          const next = await siblings(transaction, space_id, parent_id)
            .select('position')
            .where('position', '>=', position)
            .orderBy('position')
            .limit(2)
            .execute();
          // Something else was put in its place. Then it comes right after that.
          if (next[0]?.position === position) {
            target.position = generateKeyBetween(position, next[1]?.position);
          }
        } else {
          target.position = await endOf(transaction, space_id, null);
        }
        const row = await transaction
          .updateTable('documents')
          .set({ ...target, deleted_at: null, deleted_with: null })
          .where('id', '=', documentId)
          .returningAll()
          .executeTakeFirstOrThrow();
        const { numUpdatedRows } = await transaction
          .updateTable('documents')
          .set({ deleted_at: null, deleted_with: null })
          .where('deleted_with', '=', documentId)
          .executeTakeFirst();
        return { status: 'done', document: toDocument(row), count: Number(numUpdatedRows) + 1 };
      }),

    /** Deletes an entry of the recycle bin for good. */
    purge: (actor: Actor, documentId: string): Result<{ count: number }> =>
      change(actor, documentId, 'documents.purge', 'trash', async (transaction) => {
        const { numDeletedRows } = await transaction
          .deleteFrom('documents')
          .where('deleted_with', '=', documentId)
          .executeTakeFirst();
        return { status: 'done', count: Number(numDeletedRows) };
      }),

    emptyTrash: (actor: Actor, spaceId: string): Result<{ count: number }> =>
      inLockedSpace(db, actor, spaceId, 'documents.purge', async (transaction) => {
        const { numDeletedRows } = await transaction
          .deleteFrom('documents')
          .where('space_id', '=', spaceId)
          .where('deleted_at', 'is not', null)
          .executeTakeFirst();
        return { status: 'done', count: Number(numDeletedRows) };
      }),
  };
}

export type Documents = ReturnType<typeof createDocuments>;
