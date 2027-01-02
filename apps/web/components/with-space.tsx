// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useEffect, type ReactNode } from 'react';
import type { Space } from '../lib/api.ts';
import { useResource } from '../lib/use-resource.ts';
import { Missing } from './missing.tsx';
import { useSpaces } from './spaces.tsx';

/** Shows something for a space that the user may read, and otherwise why there is nothing. */
export function WithSpace({ id, children }: { id: string; children: (space: Space) => ReactNode }) {
  const { data } = useSpaces();
  const space = data?.find((space) => space.id === id);
  if (space) return children(space);
  return data && <MissingSpace id={id} />;
}

function MissingSpace({ id }: { id: string }) {
  const { data, failure } = useResource<Space>(`/spaces/${id}`);
  const { reload } = useSpaces();
  useEffect(() => {
    // It is there by now, so the list is too old.
    if (data) void reload();
  }, [data, reload]);
  return failure && <Missing what="space" failure={failure} />;
}
