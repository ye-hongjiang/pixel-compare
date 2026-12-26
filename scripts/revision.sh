#!/usr/bin/env bash
# Run in the source tree, before Docker copies the build inputs without .git.
set -eu
cd "$(dirname "$0")/.."
[[ -e .git ]] && command -v git >/dev/null || exit 0
revision=$(git log -1 --format='%H %cs' 2>/dev/null) || exit 0
changes=$(git --no-optional-locks status --porcelain -- LICENSE src desktop scripts assets/fonts)
if [[ -n "$changes" ]]; then revision+=" modified"; fi
echo "$revision"
