#!/usr/bin/env bash
# Runs the Forge CLI with credentials from .env (FORGE_* vars), so `forge login` keychain isn't needed.
# Usage: scripts/dev/forge-env.sh <forge args...>
set -a; . "$(cd "$(dirname "$0")/../.." && pwd)/.env"; set +a
export FORGE_EMAIL="${FORGE_EMAIL:-$ATLASSIAN_EMAIL}" FORGE_API_TOKEN="${FORGE_API_TOKEN:-$ATLASSIAN_API_TOKEN}"
exec forge "$@" 2> >(grep -v 'Node.js 22.x or 24.x\|not guaranteed to work' >&2)
