// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

/** Opens a page with a full load, so that nothing of the last session stays in memory. */
export const load = (path: '/' | '/sign-in'): void => {
  location.assign(path);
};
