#!/bin/bash
# What git and the disk hold of the toy, its remote included. It writes nothing.
export GIT_OPTIONAL_LOCKS=0
cd ~/workspace/perso/craftory-toy || exit 1
echo '## HEAD, refs'; git symbolic-ref HEAD; git for-each-ref --format='%(objectname) %(refname)'
echo '## index'; git ls-files -s | shasum
echo '## status'; git status --porcelain --ignored
echo '## worktrees'; git worktree list --porcelain
echo '## stash, objects'; git stash list | wc -l; git count-objects -v | grep -E '^(count|in-pack|packs)'
echo '## files of the checkout'; find . -path ./.git -prune -o -type f -print | sort | xargs shasum
echo '## files of .git, but objects and index'; find .git -path .git/objects -prune -o -type f ! -name index -print | sort | xargs shasum
echo '## remote'; git ls-remote origin
