#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Do not inherit file overrides or a switch enabling source mutations.
args=("HOME=${HOME}" "PATH=${PATH}" "LANG=${LANG:-C.UTF-8}"
  "CODEX_HOME=${ROOT_DIR}/.runtime/dev/codex-home"
  "CODEX_SESSIONS_DIR=${CODEX_SESSIONS_DIR:-${HOME}/.codex/sessions}")
for name in CLAUDE_PROJECTS_DIR QWEN_PROJECTS_DIR DSH_SESSIONS_DIR; do
  if [[ -n "${!name:-}" ]]; then args+=("${name}=${!name}"); fi
done
exec env -i "${args[@]}" "${ROOT_DIR}/manage.sh" --safe-dev "$@"
