// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useCallback, useState } from 'react';

function read(key: string): ReadonlySet<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
  } catch {
    // Storage that is blocked or damaged: everything starts folded.
    return new Set();
  }
}

/**
 * Which items of a list are unfolded. This browser remembers it. Only for components that the
 * server does not render.
 */
export function useOpen(key: string): [ReadonlySet<string>, (id: string) => void] {
  const [open, setOpen] = useState(() => read(key));
  const toggle = useCallback(
    (id: string) => {
      // Another tab may have changed it.
      const next = new Set(read(key));
      if (open.has(id)) next.delete(id);
      else next.add(id);
      setOpen(next);
      try {
        localStorage.setItem(key, JSON.stringify([...next]));
      } catch {
        // It is not remembered then.
      }
    },
    [key, open],
  );
  return [open, toggle];
}
