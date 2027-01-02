// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { DocumentPage } from './document-page.tsx';

export const metadata: Metadata = { title: '文档' };

export default async function Page({ params }: PageProps<'/documents/[documentId]'>) {
  const { documentId } = await params;
  return <DocumentPage key={documentId} id={documentId} />;
}
