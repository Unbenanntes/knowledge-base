// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useId, useState } from 'react';
import type { Space } from '../lib/api.ts';
import { DEFAULT_ROLE_NAMES } from '../lib/roles.ts';
import { Choices, Field } from './form.tsx';

/** What the API expects, from the fields below. */
export const toSettings = ({
  name = '',
  icon = '',
  description = '',
  visibility,
  defaultRole,
}: Record<string, string>): object => ({
  name,
  icon: icon.trim() || null,
  description: description.trim() || null,
  visibility,
  // A private space keeps it for the time when it becomes public.
  ...(defaultRole && { defaultRole }),
});

const isEmoji = (text: string) => /^\p{RGI_Emoji}$/v.test(text);

export function SpaceFields({ space }: { space?: Space }) {
  const id = useId();
  const [visibility, setVisibility] = useState<string>(space?.visibility ?? 'private');
  return (
    <>
      <Field
        label="名称"
        name="name"
        maxLength={50}
        autoComplete="off"
        defaultValue={space?.name}
      />
      <Field
        label="图标（可选）"
        name="icon"
        maxLength={20}
        autoComplete="off"
        required={false}
        defaultValue={space?.icon ?? ''}
        hint="一个 Emoji，例如 📚。不填时显示名称的第一个字。"
        onChange={({ target }) => {
          const text = target.value.trim();
          target.setCustomValidity(text && !isEmoji(text) ? '请只填一个 Emoji，或者留空。' : '');
        }}
      />
      <div className="field">
        <label htmlFor={`${id}-description`}>简介（可选）</label>
        <textarea
          id={`${id}-description`}
          name="description"
          rows={3}
          maxLength={500}
          defaultValue={space?.description ?? ''}
        />
      </div>
      <Choices
        legend="谁能看到"
        name="visibility"
        value={visibility}
        onChange={setVisibility}
        options={[
          { value: 'private', label: '私密', hint: '只有空间成员能看到。' },
          { value: 'public', label: '公开', hint: '工作区里的所有人都能看到，也可以自己加入。' },
        ]}
      />
      {visibility === 'public' && (
        <div className="field">
          <label htmlFor={`${id}-default`}>没有单独指定角色的人</label>
          <select
            id={`${id}-default`}
            name="defaultRole"
            defaultValue={space?.defaultRole ?? 'viewer'}
          >
            <option value="viewer">{DEFAULT_ROLE_NAMES.viewer}</option>
            <option value="editor">{DEFAULT_ROLE_NAMES.editor}</option>
          </select>
        </div>
      )}
    </>
  );
}
