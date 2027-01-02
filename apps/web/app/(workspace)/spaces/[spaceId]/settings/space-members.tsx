// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useState } from 'react';
import { Confirm, Dialog } from '../../../../../components/dialog.tsx';
import { Choices, Form, Problem } from '../../../../../components/form.tsx';
import { PersonField } from '../../../../../components/person-field.tsx';
import { useUser } from '../../../../../components/session.tsx';
import { useSpaces } from '../../../../../components/spaces.tsx';
import { call, type Space, type SpaceMember, type SpaceRole } from '../../../../../lib/api.ts';
import { DEFAULT_ROLE_NAMES, SPACE_ROLE_NAMES } from '../../../../../lib/roles.ts';
import { useResource } from '../../../../../lib/use-resource.ts';

const ROLES: [SpaceRole, string][] = [
  ['viewer', '只能查看。'],
  ['commenter', '可以查看。评论功能上线后，还可以评论。'],
  ['editor', '可以新建、编辑、移动和删除文档。'],
  ['admin', '还可以管理成员、更改设置、永久删除文档。'],
];

function RoleField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Choices
      legend="角色"
      name="role"
      value={value}
      onChange={onChange}
      options={ROLES.map(([value, hint]) => ({ value, label: SPACE_ROLE_NAMES[value], hint }))}
    />
  );
}

export function SpaceMembers({ space }: { space: Space }) {
  const user = useUser();
  const { data, failure, reload } = useResource<SpaceMember[]>(`/spaces/${space.id}/members`);
  const [isAdding, setAdding] = useState(false);
  const [managed, setManaged] = useState<string | null>(null);
  const member = data?.find(({ id }) => id === managed);
  const byDefault = DEFAULT_ROLE_NAMES[space.defaultRole];

  return (
    <section>
      <div className="page-head">
        <h2>成员</h2>
        <button
          onClick={() => {
            setAdding(true);
          }}
        >
          添加成员
        </button>
      </div>
      <p>
        {space.visibility === 'public'
          ? `空间是公开的：不在名单里的人也${byDefault}。`
          : '空间是私密的：只有名单里的人能看到。'}
      </p>
      <Problem failure={failure} />
      {data && (
        <table>
          <thead>
            <tr>
              <th scope="col">姓名</th>
              <th scope="col">邮箱</th>
              <th scope="col">角色</th>
              <th scope="col">
                <span className="hidden">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.map(({ id, name, email, role, deactivatedAt }) => (
              <tr key={id} className={deactivatedAt ? 'inactive' : undefined}>
                <th scope="row">
                  {name}
                  {id === user.id && '（你）'}
                </th>
                <td>{email}</td>
                <td>
                  {role ? SPACE_ROLE_NAMES[role] : `自己加入，${byDefault}`}
                  {deactivatedAt && '（账号已停用）'}
                </td>
                <td>
                  <button
                    aria-label={`管理 ${name}`}
                    onClick={() => {
                      setManaged(id);
                    }}
                  >
                    管理
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {isAdding && data && (
        <AddDialog
          spaceId={space.id}
          members={data}
          onChange={reload}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
      {member && (
        <MemberDialog
          space={space}
          member={member}
          onChange={reload}
          onClose={() => {
            setManaged(null);
          }}
        />
      )}
    </section>
  );
}

function AddDialog({
  spaceId,
  members,
  onChange,
  onClose,
}: {
  spaceId: string;
  members: SpaceMember[];
  onChange: () => Promise<void>;
  onClose: () => void;
}) {
  const [role, setRole] = useState('viewer');
  return (
    <Dialog title="添加成员" onClose={onClose}>
      <Form
        submit="添加"
        action={async ({ userId = '' }) => {
          const result = await call('PUT', `/spaces/${spaceId}/members/${userId}`, { role });
          if (!result.ok) return result;
          await onChange();
          onClose();
          return null;
        }}
      >
        <PersonField except={members.map(({ id }) => id)} />
        <RoleField value={role} onChange={setRole} />
      </Form>
    </Dialog>
  );
}

function MemberDialog({
  space,
  member: { id, name, email, role: currentRole, deactivatedAt },
  onChange,
  onClose,
}: {
  space: Space;
  member: SpaceMember;
  onChange: () => Promise<void>;
  onClose: () => void;
}) {
  const isSelf = useUser().id === id;
  const { reload } = useSpaces();
  const [role, setRole] = useState<string>(currentRole ?? '');
  const [asking, setAsking] = useState<'remove' | 'step-down' | null>(null);
  const address = `/spaces/${space.id}/members/${id}`;

  const change = async (method: 'DELETE' | 'PUT', body?: object) => {
    const result = await call(method, address, body);
    if (!result.ok) return result;
    // Whoever gives up their own role may not see the members afterwards.
    await (isSelf ? reload() : onChange());
    onClose();
    return null;
  };
  const stopAsking = () => {
    setAsking(null);
  };

  if (asking === 'remove') {
    const loss =
      space.visibility === 'public'
        ? `空间是公开的，${isSelf ? '你' : name}仍然${DEFAULT_ROLE_NAMES[space.defaultRole]}。`
        : `${isSelf ? '你' : name}会立即看不到这个空间。写过的内容会保留。`;
    return (
      <Confirm
        key="remove"
        title={`把${isSelf ? '自己' : ` ${name} `}移出空间？`}
        confirm="移出空间"
        action={() => change('DELETE')}
        onClose={stopAsking}
      >
        {loss}
      </Confirm>
    );
  }
  if (asking === 'step-down') {
    return (
      <Confirm
        key="step-down"
        title="放弃管理员角色？"
        confirm="放弃管理员角色"
        action={() => change('PUT', { role })}
        onClose={stopAsking}
      >
        你不能再管理这个空间。要恢复，需要另一位空间管理员更改你的角色。
      </Confirm>
    );
  }
  return (
    <Dialog key="manage" title={name} onClose={onClose}>
      <p>{email}</p>
      {deactivatedAt ? (
        <p>这个账号已停用，不能登录。恢复账号后，原来的角色仍然有效。</p>
      ) : (
        <Form
          submit="保存角色"
          action={async () => {
            if (role === currentRole) onClose();
            else if (isSelf && currentRole === 'admin') setAsking('step-down');
            else return change('PUT', { role });
            return null;
          }}
        >
          {!currentRole && (
            <p>此人自己加入，{DEFAULT_ROLE_NAMES[space.defaultRole]}。可以单独指定角色：</p>
          )}
          <RoleField value={role} onChange={setRole} />
        </Form>
      )}
      <div className="apart">
        <button
          className="danger"
          onClick={() => {
            setAsking('remove');
          }}
        >
          移出空间
        </button>
      </div>
    </Dialog>
  );
}
