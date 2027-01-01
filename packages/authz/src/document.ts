// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

/** What somebody may do with a document. Null: not even know that it exists. */
export type DocumentAccess = 'edit' | 'read' | null;

/** The collaboration server asks this before it opens a document, and refuses if it fails. */
export type FindDocumentAccess = (userId: string, documentId: string) => Promise<DocumentAccess>;

/** There are no documents before FR-2.1, so nobody can open one. */
export const findDocumentAccess: FindDocumentAccess = () => Promise.resolve(null);
