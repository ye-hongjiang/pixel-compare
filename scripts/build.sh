#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
bash scripts/deps.sh
bash scripts/core.sh
tsc --noEmit --target es2020 --lib es2021,webworker src/worker.ts
tsc --noEmit --target es2020 --lib es2022,dom,dom.iterable src/app.ts
node scripts/build.mjs
