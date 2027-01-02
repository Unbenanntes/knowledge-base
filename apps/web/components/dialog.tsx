// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Failure } from '../lib/api.ts';
import { Problem } from './form.tsx';

/**
 * A modal dialog. It is open as long as it is rendered, and looks the same wherever it is opened.
 */
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Not useEffect(): that cleans up when the dialog is gone from the page already, and then the
  // browser does not put the focus back to where it was.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
    };
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        // Only our own dialog: the event of a nested one comes here as well.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-head">
        <h2 id={id}>{title}</h2>
        <button type="button" onClick={onClose}>
          关闭
        </button>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}

/** Asks before something is done. `action` closes the dialog itself, or returns the failure. */
export function Confirm({
  title,
  confirm,
  action,
  onClose,
  children,
}: {
  title: string;
  confirm: string;
  action: () => Promise<Failure | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isBusy, setBusy] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{children}</p>
      <Problem failure={failure} />
      <div className="actions">
        <button
          className="danger"
          disabled={isBusy}
          onClick={() => {
            setBusy(true);
            void action().then((result) => {
              setFailure(result);
              setBusy(false);
            });
          }}
        >
          {confirm}
        </button>
        <button onClick={onClose}>取消</button>
      </div>
    </Dialog>
  );
}
