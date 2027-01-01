// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, Date | undefined, Date>;

export type WorkspaceRole = 'ws_owner' | 'ws_admin' | 'ws_member';
/** There is one owner, so nobody can be invited as one. */
export type InvitableRole = Exclude<WorkspaceRole, 'ws_owner'>;

export type SpaceRole = 'admin' | 'editor' | 'commenter' | 'viewer';
/** What everybody in the workspace can be in a public space. */
export type DefaultSpaceRole = Extract<SpaceRole, 'editor' | 'viewer'>;
export type SpaceVisibility = 'public' | 'private';

/** The tables as the migrations leave them. */
export interface Tables {
  users: {
    id: Generated<string>;
    name: string;
    /** Always in lower case. */
    email: string;
    email_verified: Generated<boolean>;
    image: string | null;
    deactivated_at: Date | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  sessions: {
    id: Generated<string>;
    user_id: string;
    token: string;
    expires_at: Date;
    ip_address: string | null;
    user_agent: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  accounts: {
    id: Generated<string>;
    user_id: string;
    provider_id: string;
    account_id: string;
    password: string | null;
    access_token: string | null;
    refresh_token: string | null;
    id_token: string | null;
    access_token_expires_at: Date | null;
    refresh_token_expires_at: Date | null;
    scope: string | null;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  verifications: {
    id: Generated<string>;
    identifier: string;
    value: string;
    expires_at: Date;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  workspaces: {
    id: Generated<string>;
    name: string;
    invite_code: string | null;
    created_at: Timestamp;
  };
  workspace_members: {
    workspace_id: string;
    user_id: string;
    role: WorkspaceRole;
    created_at: Timestamp;
  };
  invitations: {
    id: Generated<string>;
    workspace_id: string;
    email: string;
    role: InvitableRole;
    token_hash: string;
    created_by: string;
    created_at: Timestamp;
    expires_at: Date;
  };
  password_resets: {
    user_id: string;
    token_hash: string;
    created_at: Timestamp;
    expires_at: Date;
  };
  spaces: {
    id: Generated<string>;
    workspace_id: string;
    name: string;
    icon: string | null;
    description: string | null;
    visibility: SpaceVisibility;
    default_role: DefaultSpaceRole;
    archived_at: Date | null;
    created_at: Timestamp;
  };
  space_members: {
    space_id: string;
    user_id: string;
    /** Null: joined without one, and has the default role of the space. */
    role: SpaceRole | null;
    created_at: Timestamp;
  };
  space_pins: {
    user_id: string;
    space_id: string;
  };
  sign_in_attempts: {
    /** SHA-256 of the address, because people also type addresses that have no account. */
    email_hash: string;
    failures: number;
    locked_until: Date | null;
    updated_at: Timestamp;
  };
}
