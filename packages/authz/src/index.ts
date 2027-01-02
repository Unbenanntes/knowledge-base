// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

export { findDocumentAccess, type DocumentAccess, type FindDocumentAccess } from './document.ts';
export {
  findSpaceAccess,
  gainsByLeaving,
  mayInSpace,
  SPACE_ACTIONS,
  spacesFor,
  type SpaceAccess,
  type SpaceAction,
} from './space.ts';
export {
  findActor,
  mayAssign,
  mayDo,
  mayManage,
  WORKSPACE_ACTIONS,
  type Actor,
  type WorkspaceAction,
} from './workspace.ts';
