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

export interface Folds {
  /** The IDs of what is unfolded. */
  open: ReadonlySet<string>;
  setOpen: (id: string, isOpen: boolean) => void;
}

/**
 * Which items are unfolded. This browser remembers it. Only for components that the server does
 * not render.
 */
export function useOpen(key: string): Folds {
  const [open, setAll] = useState(() => read(key));
  const setOpen = useCallback(
    (id: string, isOpen: boolean) => {
      const change = (ids: ReadonlySet<string>) => {
        const next = new Set(ids);
        if (isOpen) next.add(id);
        else next.delete(id);
        return next;
      };
      setAll(change);
      try {
        // Another tab may have changed it as well.
        localStorage.setItem(key, JSON.stringify([...change(read(key))]));
      } catch {
        // It is not remembered then.
      }
    },
    [key],
  );
  return { open, setOpen };
}
