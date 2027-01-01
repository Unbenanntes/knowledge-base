// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { SignUp } from './sign-up.tsx';

export const metadata: Metadata = { title: '注册' };

export default function SignUpPage() {
  return <SignUp />;
}
