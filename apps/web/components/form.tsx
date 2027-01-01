// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

'use client';

import { useId, useState, type ComponentProps, type ReactNode, type SubmitEvent } from 'react';
import { messageOf, type Failure } from '../lib/api.ts';

export function Problem({ failure }: { failure: Failure | null }) {
  return (
    <p className="problem" role="alert">
      {failure && messageOf(failure)}
    </p>
  );
}

/** A form that shows why it failed. `action` returns the failure, or null. */
export function Form({
  action,
  submit,
  children,
}: {
  action: (fields: Record<string, string>) => Promise<Failure | null>;
  submit: string;
  children: ReactNode;
}) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [isBusy, setBusy] = useState(false);

  const onSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = Object.fromEntries(
      [...new FormData(event.currentTarget)].map(([key, value]) => [
        key,
        typeof value === 'string' ? value : '',
      ]),
    );
    setBusy(true);
    setFailure(null);
    setFailure(await action(fields));
    setBusy(false);
  };
  return (
    <form
      onSubmit={(event) => {
        void onSubmit(event);
      }}
    >
      {children}
      <Problem failure={failure} />
      <button className="primary" disabled={isBusy}>
        {submit}
      </button>
    </form>
  );
}

interface FieldProps extends ComponentProps<'input'> {
  label: string;
  hint?: string;
}

export function Field({ label, hint, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} required aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

export const EmailField = (props: Partial<FieldProps>) => (
  <Field
    label="邮箱"
    name="email"
    type="email"
    maxLength={254}
    autoComplete="username"
    {...props}
  />
);

export function PasswordField({ isNew = false }: { isNew?: boolean }) {
  const id = useId();
  const [isVisible, setVisible] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{isNew ? '设置密码' : '密码'}</label>
      <div className="password">
        <input
          id={id}
          name="password"
          type={isVisible ? 'text' : 'password'}
          required
          maxLength={128}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          aria-describedby={isNew ? `${id}-hint` : undefined}
        />
        <button
          type="button"
          aria-pressed={isVisible}
          onClick={() => {
            setVisible(!isVisible);
          }}
        >
          {isVisible ? '隐藏密码' : '显示密码'}
        </button>
      </div>
      {isNew && (
        <p className="hint" id={`${id}-hint`}>
          至少 8 个字符，同时包含字母和数字。
        </p>
      )}
    </div>
  );
}
