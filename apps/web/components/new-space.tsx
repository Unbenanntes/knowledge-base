// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { call, type Space } from '../lib/api.ts';
import { Dialog } from './dialog.tsx';
import { Form } from './form.tsx';
import { SpaceFields, toSettings } from './space-fields.tsx';
import { useSpaces } from './spaces.tsx';

/** The button, and the dialog that it opens. */
export function NewSpace({ className }: { className?: string }) {
  const router = useRouter();
  const { reload } = useSpaces();
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <button
        className={className}
        onClick={() => {
          setOpen(true);
        }}
      >
        新建空间
      </button>
      {isOpen && (
        <Dialog
          title="新建空间"
          onClose={() => {
            setOpen(false);
          }}
        >
          <Form
            submit="创建空间"
            action={async (fields) => {
              const result = await call<Space>('POST', '/spaces', toSettings(fields));
              if (!result.ok) return result;
              await reload();
              setOpen(false);
              router.push(`/spaces/${result.data.id}`);
              return null;
            }}
          >
            <SpaceFields />
          </Form>
        </Dialog>
      )}
    </>
  );
}
