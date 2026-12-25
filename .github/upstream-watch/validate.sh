#!/usr/bin/env bash
# The checks a merged tree must pass: types, unit and golden tests, and the owner's local checks.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm test
node verify/run.mjs corpus escape arch
