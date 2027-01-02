// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Database } from '@kb/db';
import { sql } from 'kysely';
import { documentsFor, isId, mayInSpace, type SpaceAccess, type SpaceAction } from './space.ts';

/** How somebody relates to the space of a document. */
export interface DocumentInSpace extends SpaceAccess {
  /** Whether the document is in the recycle bin. */
  isDeleted: boolean;
}

/** Null: there is no such document. Fails if the database does not answer. */
export async function findDocument(
  db: Database,
  userId: string,
  documentId: string,
): Promise<DocumentInSpace | null> {
  if (!isId(documentId)) return null;
  const document = await documentsFor(db)
    .where('space.userId', '=', userId)
    .where('documents.id', '=', documentId)
    .executeTakeFirst();
  return document ?? null;
}

/** What is left in the recycle bin, and what somebody must be allowed to do for it. */
const IN_TRASH: Partial<Record<SpaceAction, SpaceAction>> = {
  'documents.read': 'documents.delete',
  'documents.delete': 'documents.delete',
  'documents.purge': 'documents.purge',
};

export function mayWithDocument(document: DocumentInSpace, action: SpaceAction): boolean {
  const needed = document.isDeleted ? IN_TRASH[action] : action;
  return needed !== undefined && mayInSpace(document, needed);
}

/** What somebody may do with the text of a document. Null: not even know that it exists. */
export type DocumentAccess = 'edit' | 'read' | null;

export interface DocumentRequest {
  userId: string;
  documentId: string;
}

/**
 * The collaboration server asks this before it opens documents and while they are open. One answer
 * per request, in their order.
 */
export type FindDocumentAccess = (requests: DocumentRequest[]) => Promise<DocumentAccess[]>;

function accessTo(document: DocumentInSpace): DocumentAccess {
  if (mayWithDocument(document, 'documents.edit')) return 'edit';
  return mayWithDocument(document, 'documents.read') ? 'read' : null;
}

const keyOf = ({ userId, documentId }: DocumentRequest) => `${userId} ${documentId}`;

/** Fails if the database does not answer. */
export async function findDocumentAccess(
  db: Database,
  requests: DocumentRequest[],
): Promise<DocumentAccess[]> {
  const possible = requests.filter(({ documentId }) => isId(documentId));
  if (possible.length === 0) return requests.map(() => null);
  const userIds = possible.map(({ userId }) => userId);
  const documentIds = possible.map(({ documentId }) => documentId);
  const rows = await documentsFor(db)
    .innerJoin(
      sql<DocumentRequest>`(
        select distinct * from unnest(${userIds}::uuid[], ${documentIds}::uuid[])
      )`.as<'request'>(sql`request("userId", "documentId")`),
      (join) =>
        join
          .onRef('request.userId', '=', 'space.userId')
          .onRef('request.documentId', '=', 'documents.id'),
    )
    .select(['request.userId', 'request.documentId'])
    .execute();
  const found = new Map(rows.map((row) => [keyOf(row), accessTo(row)]));
  // An ID in another spelling finds nothing. It would open the same document a second time.
  return requests.map((request) => found.get(keyOf(request)) ?? null);
}
