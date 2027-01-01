// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useCallback, useEffect, useState } from 'react';
import { call, type Failure, type Result } from './api.ts';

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
  const show = useCallback((result: Result<T>) => {
    setState((last) =>
      result.ok ? { data: result.data, failure: null } : { data: last.data, failure: result },
    );
  }, []);
  const reload = useCallback(async () => {
    show(await call<T>('GET', path));
  }, [path, show]);
  useEffect(() => {
    void call<T>('GET', path).then(show);
  }, [path, show]);
  return { ...state, reload };
}
