// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { audit } from '@kb/service';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { actorOf, forbid, refuse, refuseMissing } from '../access.ts';
import type { Document, Documents, Refusal } from '../documents.ts';
import { object, title, uuid, uuidOrNull } from '../schemas.ts';

interface InSpace {
  Params: { spaceId: string };
}
interface OfDocument {
  Params: { documentId: string };
}

const inSpace = object({ spaceId: uuid });
const ofDocument = object({ documentId: uuid });

function refuseChange(reply: FastifyReply, status: Refusal) {
  switch (status) {
    case 'forbidden':
      return forbid(reply);
    case 'not_found':
      return refuseMissing(reply);
    case 'tree_changed':
      return refuse(reply, 409, 'tree_changed', 'The documents have changed, load them again');
    case 'cycle':
      return refuse(reply, 409, 'cycle', 'A document cannot be moved below itself');
  }
}

export function addDocumentRoutes(app: FastifyInstance, documents: Documents): void {
  app.get<InSpace>(
    '/api/spaces/:spaceId/documents',
    { config: { access: 'documents.read' }, schema: { params: inSpace } },
    (request) => documents.tree(request.params.spaceId),
  );

  app.post<InSpace & { Body: Partial<Pick<Document, 'parentId' | 'title'>> }>(
    '/api/spaces/:spaceId/documents',
    {
      config: { access: 'documents.edit' },
      schema: { params: inSpace, body: object({}, { parentId: uuidOrNull, title }) },
    },
    async (request, reply) => {
      const { parentId = null, title = '' } = request.body;
      const result = await documents.create(actorOf(request), request.params.spaceId, {
        parentId,
        title: title.trim(),
      });
      if (result.status !== 'done') return refuseChange(reply, result.status);
      return reply.code(201).send(result.document);
    },
  );

  app.get<OfDocument>(
    '/api/documents/:documentId',
    { config: { access: 'documents.read' }, schema: { params: ofDocument } },
    async (request, reply) =>
      (await documents.get(request.params.documentId)) ?? refuseMissing(reply),
  );

  app.patch<OfDocument & { Body: { title: string } }>(
    '/api/documents/:documentId',
    {
      config: { access: 'documents.edit' },
      schema: { params: ofDocument, body: object({ title }) },
    },
    async (request, reply) => {
      const { documentId } = request.params;
      const title = request.body.title.trim();
      const { status } = await documents.rename(actorOf(request), documentId, title);
      return status === 'done' ? reply.code(204).send() : refuseChange(reply, status);
    },
  );

  app.put<OfDocument & { Body: { parentId: string | null; afterId: string | null } }>(
    '/api/documents/:documentId/place',
    {
      config: { access: 'documents.move' },
      schema: { params: ofDocument, body: object({ parentId: uuidOrNull, afterId: uuidOrNull }) },
    },
    async (request, reply) => {
      const { documentId } = request.params;
      const { status } = await documents.move(actorOf(request), documentId, request.body);
      return status === 'done' ? reply.code(204).send() : refuseChange(reply, status);
    },
  );

  app.delete<OfDocument>(
    '/api/documents/:documentId',
    { config: { access: 'documents.delete' }, schema: { params: ofDocument } },
    async (request, reply) => {
      const { userId } = actorOf(request);
      const { documentId } = request.params;
      const result = await documents.remove(actorOf(request), documentId);
      if (result.status !== 'done') return refuseChange(reply, result.status);
      audit(request.log, 'document_deleted', { userId, documentId, count: result.count });
      return reply.code(204).send();
    },
  );

  app.get('/api/trash', { config: { access: 'trash.list' } }, (request) =>
    documents.trash(actorOf(request)),
  );

  app.post<OfDocument>(
    '/api/trash/:documentId/restore',
    { config: { access: 'documents.delete' }, schema: { params: ofDocument } },
    async (request, reply) => {
      const { userId } = actorOf(request);
      const { documentId } = request.params;
      const result = await documents.restore(actorOf(request), documentId);
      if (result.status !== 'done') return refuseChange(reply, result.status);
      audit(request.log, 'document_restored', { userId, documentId, count: result.count });
      return result.document;
    },
  );

  app.delete<OfDocument>(
    '/api/trash/:documentId',
    { config: { access: 'documents.purge' }, schema: { params: ofDocument } },
    async (request, reply) => {
      const { userId } = actorOf(request);
      const { documentId } = request.params;
      const result = await documents.purge(actorOf(request), documentId);
      if (result.status !== 'done') return refuseChange(reply, result.status);
      audit(request.log, 'document_purged', { userId, documentId, count: result.count });
      return reply.code(204).send();
    },
  );

  app.delete<InSpace>(
    '/api/spaces/:spaceId/trash',
    { config: { access: 'documents.purge' }, schema: { params: inSpace } },
    async (request, reply) => {
      const { userId } = actorOf(request);
      const { spaceId } = request.params;
      const result = await documents.emptyTrash(actorOf(request), spaceId);
      if (result.status !== 'done') return refuseChange(reply, result.status);
      audit(request.log, 'trash_emptied', { userId, spaceId, count: result.count });
      return reply.code(204).send();
    },
  );
}
