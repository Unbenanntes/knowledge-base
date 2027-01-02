// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useId, useState } from 'react';
import { Dialog } from '../../components/dialog.tsx';
import { Form, Problem } from '../../components/form.tsx';
import { PersonField } from '../../components/person-field.tsx';
import { useSpaces } from '../../components/spaces.tsx';
import { call, type OrphanedSpace } from '../../lib/api.ts';
import { useResource } from '../../lib/use-resource.ts';

/** PRD 3.2: the owner of the workspace appoints somebody where no administrator is left. */
export function OrphanedSpaces() {
  const { data, failure, reload } = useResource<OrphanedSpace[]>('/orphaned-spaces');
  const spaces = useSpaces();
  const id = useId();
  const [chosen, setChosen] = useState<OrphanedSpace | null>(null);
  if (!data?.length) return <Problem failure={failure} />;

  const close = () => {
    setChosen(null);
  };
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>没有管理员的空间</h2>
      <p>这些空间的管理员都已停用。请为它们指定新的管理员，也可以是你自己。</p>
      <ul className="links-list">
        {data.map((space) => (
          <li key={space.id}>
            <div>
              {space.name}
              <p className="hint">
                {space.members.length > 0
                  ? `成员：${space.members.map(({ name, deactivatedAt }) => `${name}${deactivatedAt ? '（已停用）' : ''}`).join('、')}`
                  : '没有成员'}
              </p>
            </div>
            <button
              aria-label={`为 ${space.name} 指定管理员`}
              onClick={() => {
                setChosen(space);
              }}
            >
              指定管理员
            </button>
          </li>
        ))}
      </ul>
      {chosen && (
        <Dialog title={`为“${chosen.name}”指定管理员`} onClose={close}>
          <Form
            submit="指定"
            action={async ({ userId = '' }) => {
              const result = await call('POST', `/orphaned-spaces/${chosen.id}/admin`, { userId });
              if (!result.ok) return result;
              await Promise.all([reload(), spaces.reload()]);
              close();
              return null;
            }}
          >
            <PersonField />
          </Form>
        </Dialog>
      )}
    </section>
  );
}
