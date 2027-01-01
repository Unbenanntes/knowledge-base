// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useState } from 'react';

/** Copies a text. Where the browser does not allow that, it shows the text instead. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<{ text: string; isCopied: boolean } | null>(null);
  const result = state?.text === text ? state : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState({ text, isCopied: true });
    } catch {
      setState({ text, isCopied: false });
    }
  };
  if (result && !result.isCopied) {
    return (
      <textarea
        className="to-copy"
        aria-label={`${label}：请手动复制`}
        readOnly
        rows={2}
        value={text}
        onFocus={({ target }) => {
          target.select();
        }}
      />
    );
  }
  return (
    <button type="button" onClick={() => void copy()}>
      <span aria-live="polite">{result ? '已复制' : label}</span>
    </button>
  );
}
