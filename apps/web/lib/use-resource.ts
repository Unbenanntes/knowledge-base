// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { call, type Failure } from './api.ts';

export interface Resource<T> {
  data: T | null;
  failure: Failure | null;
  reload: () => Promise<void>;
}

/** Reads from the API when the component appears, and again with `reload`. */
export function useResource<T>(path: string): Resource<T> {
  const [state, setState] = useState<{ data: T | null; failure: Failure | null }>({
    data: null,
    failure: null,
  });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    latest.current += 1;
    const request = latest.current;
    const result = await call<T>('GET', path);
    // An older answer that comes late must not replace a newer one.
    if (request !== latest.current) return;
    setState((last) =>
      result.ok ? { data: result.data, failure: null } : { data: last.data, failure: result },
    );
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { ...state, reload };
}
