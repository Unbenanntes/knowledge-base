// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

export {
  findDocument,
  findDocumentAccess,
  mayWithDocument,
  type DocumentAccess,
  type DocumentInSpace,
  type DocumentRequest,
  type FindDocumentAccess,
} from './document.ts';
export {
  findSpaceAccess,
  findSpaceIds,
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
