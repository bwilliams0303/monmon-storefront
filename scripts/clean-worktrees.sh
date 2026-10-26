#!/usr/bin/env bash
# Removes local git worktrees (and their local branches) whose pull request has merged, to free
# disk space: each worktree carries its own node_modules and build output, about 1 GB.
#
# A worktree is removed only when all of these hold:
#   - its branch is the head of a merged PR on GitHub (checked with `gh`);
#   - the branch has no commits beyond what that PR merged;
#   - it has no uncommitted or untracked changes;
#   - it is not the main folder, and not the folder this was started from.
# Anything it can't check (no network, no `gh`, detached HEAD) is kept. It never fails.
#
# Runs in the background at every Claude Code session start (.claude/settings.json), and by hand
# with `npm run clean:worktrees`. The matching remote branches are deleted by GitHub itself
# ("Automatically delete head branches" is on for the repo).

set -u

cd "$(dirname "$0")/.." 2>/dev/null || exit 0
here=$(pwd -P)
main=$(git worktree list --porcelain 2>/dev/null | awk 'NR == 1 { print substr($0, 10) }')
[ -n "$main" ] || exit 0
command -v gh >/dev/null 2>&1 || exit 0

git -C "$main" fetch --quiet --prune origin 2>/dev/null || exit 0
# One line per merged PR: "<branch> <head commit>".
merged=$(cd "$main" && gh pr list --state merged --limit 300 --json headRefName,headRefOid \
  --jq '.[] | "\(.headRefName) \(.headRefOid)"' 2>/dev/null) || exit 0

removed=""
while IFS=$'\t' read -r path branch; do
  [ "$path" = "$main" ] && continue
  case "$here/" in "$path"/*) continue ;; esac

  is_merged=false
  for oid in $(printf '%s\n' "$merged" | awk -v b="$branch" '$1 == b { print $2 }'); do
    if git -C "$main" merge-base --is-ancestor "refs/heads/$branch" "$oid" 2>/dev/null; then
      is_merged=true
      break
    fi
  done
  $is_merged || continue
  [ -z "$(git -C "$path" status --porcelain 2>/dev/null)" ] || continue

  # Not --force: git refuses if anything is still uncommitted. -D because the branch is verified
  # merged above, and the local development branch may simply be behind origin.
  if git -C "$main" worktree remove "$path" 2>/dev/null; then
    git -C "$main" branch -D --quiet "$branch" 2>/dev/null
    removed="$removed $branch"
  fi
done < <(git -C "$main" worktree list --porcelain | awk '
  /^worktree / { path = substr($0, 10) }
  /^branch /   { branch = substr($0, 8); sub("^refs/heads/", "", branch); print path "\t" branch }')

git -C "$main" worktree prune 2>/dev/null
if [ -n "$removed" ]; then
  echo "Removed merged worktrees:$removed"
fi
exit 0
