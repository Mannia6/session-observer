#!/usr/bin/env bash
# Udržuje distribuci WSL běžící, dokud server naslouchá na portu 8788. Spouští se nejvýše jednou.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec 9>"${ROOT_DIR}/.runtime/keepalive.lock"
flock -n 9 || exit 0
while lsof -tiTCP:8788 -sTCP:LISTEN >/dev/null 2>&1; do
  sleep 30
done
