// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Failure } from '../lib/api.ts';
import { Problem } from './form.tsx';
import { useFolds, useTrees } from './trees.tsx';

/** Creates a document and opens its page, where it gets its title. */
export function useNewDocument(
  spaceId: string,
): (parentId: string | null) => Promise<Failure | null> {
  const router = useRouter();
  const trees = useTrees();
  const { setOpen } = useFolds();
  return async (parentId) => {
    const result = await trees.create(spaceId, parentId);
    if (!result.ok) return result;
    setOpen(spaceId, true);
    if (parentId) setOpen(parentId, true);
    router.push(`/documents/${result.data.id}`);
    return null;
  };
}

/** The button for it. */
export function NewDocument({
  spaceId,
  parentId = null,
  label = '新建文档',
}: {
  spaceId: string;
  parentId?: string | null;
  label?: string;
}) {
  const create = useNewDocument(spaceId);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isBusy, setBusy] = useState(false);
  return (
    <>
      <button
        disabled={isBusy}
        onClick={() => {
          setBusy(true);
          void create(parentId).then((result) => {
            setFailure(result);
            setBusy(false);
          });
        }}
      >
        {label}
      </button>
      <Problem failure={failure} />
    </>
  );
}
