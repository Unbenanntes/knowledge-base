// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { messageOf, type Failure } from '../lib/api.ts';

const TEXTS = {
  space: {
    forbidden: ['你没有权限查看这个空间', '需要查看时，请让空间管理员把你加为成员。'],
    not_found: ['没有这个空间', '请检查地址是否完整。'],
  },
  document: {
    forbidden: ['你没有权限查看这篇文档', '需要查看时，请让空间管理员把你加为成员。'],
    not_found: ['没有这篇文档', '它可能已被删除。也请检查地址是否完整。'],
  },
};

/** Why a page shows nothing. */
export function Missing({ what, failure }: { what: keyof typeof TEXTS; failure: Failure }) {
  const { code } = failure;
  if (code !== 'forbidden' && code !== 'not_found') {
    return <p className="problem">{messageOf(failure)}</p>;
  }
  const [title, advice] = TEXTS[what][code];
  return (
    <>
      <h1>{title}</h1>
      <p>{advice}</p>
    </>
  );
}
