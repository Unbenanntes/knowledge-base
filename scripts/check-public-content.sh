#!/usr/bin/env bash
# Copyright (c) 2027 Unbenanntes n.e.V.
# SPDX-License-Identifier: MIT
#
# Fails when internal files are about to become public.
#
#   scripts/check-public-content.sh            check the index
#   scripts/check-public-content.sh <rev>...   check the tree of each commit
set -uo pipefail

check() { # stdin: "<mode> <type-or-hash> <hash> [stage]<TAB><path>", $1: where it comes from
  local where=$1 meta path mode bad=0
  while IFS=$'\t' read -r -d '' meta path; do
    mode=${meta%% *}
    if [[ $path =~ ^(docs|CLAUDE\.md|AGENTS\.md|\.claude)(/|$) || ${path,,} =~ (^|/)[^/]*prd[^/]*\.(md|pdf|docx)$ ]]; then
      echo "internal file in $where: $path" >&2
      bad=1
    elif [[ $mode == 120000 ]]; then
      echo "symbolic link in $where: $path" >&2
      bad=1
    fi
  done
  return $bad
}

status=0
if [[ $# -eq 0 ]]; then
  git ls-files -s -z | check "the index" || status=1
else
  for rev in "$@"; do
    git ls-tree -r -z "$rev" | check "$rev" || status=1
  done
fi
exit $status
