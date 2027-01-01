// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useState, type ReactNode } from 'react';
import { call } from '../lib/api.ts';
import { load } from '../lib/load.ts';
import { AccountPage } from './account-page.tsx';
import { EmailField, Field, Form, PasswordField } from './form.tsx';

/** The form for a new account. The name appears on the paper while it is typed. */
export function NewAccount({
  title,
  intro,
  email,
  extra,
  invitation,
}: {
  title: string;
  intro: ReactNode;
  /** From an invitation, which is for one address. */
  email?: string;
  extra?: ReactNode;
  invitation?: string;
}) {
  const [name, setName] = useState('');
  return (
    <AccountPage title={title} writing={name}>
      <p>{intro}</p>
      <Form
        submit="创建账号"
        action={async ({ name = '', email = '', password = '', inviteCode }) => {
          const result = await call('POST', '/auth/sign-up', {
            name,
            email,
            password,
            ...(invitation && { invitation }),
            ...(inviteCode && { inviteCode: inviteCode.trim() }),
          });
          if (!result.ok) return result;
          const signIn = await call('POST', '/auth/sign-in', { email, password });
          // The account exists in any case.
          load(signIn.ok ? '/' : '/sign-in');
          return null;
        }}
      >
        <Field
          label="姓名"
          name="name"
          maxLength={100}
          autoComplete="name"
          hint="其他成员会看到这个名字。"
          onChange={({ target }) => {
            setName(target.value);
          }}
        />
        <EmailField {...(email && { defaultValue: email, readOnly: true })} />
        <PasswordField isNew />
        {extra}
      </Form>
    </AccountPage>
  );
}
