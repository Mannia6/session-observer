#!/usr/bin/env bash
# Spouštěč pro zástupce na ploše Windows: spustí aplikaci, počká na data a otevře prohlížeč.
set -uo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
URL="http://127.0.0.1:8788/?tab=overview"
POWERSHELL="$(command -v powershell.exe || echo /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe)"

fail() {
  printf '\nCHYBA: %s\n' "$1" >&2
  exit 1
}

# Při spuštění z Windows se nenačítá ~/.bashrc, takže Node.js z nvm chybí v PATH.
if ! command -v node >/dev/null 2>&1; then
  export NVM_DIR="${NVM_DIR:-${HOME}/.nvm}"
  # shellcheck disable=SC1091
  [[ -s "${NVM_DIR}/nvm.sh" ]] && . "${NVM_DIR}/nvm.sh" >/dev/null
fi
command -v node >/dev/null 2>&1 || fail "Ve WSL nebyl nalezen Node.js. Zkontrolujte jeho instalaci."

mkdir -p "${ROOT_DIR}/.runtime" || fail "Nelze zapisovat do adresáře ${ROOT_DIR}."
# Zámek brání souběžnému spuštění dvou serverů při opakovaném dvojkliku.
exec 9>"${ROOT_DIR}/.runtime/launcher.lock"
flock 9
"${ROOT_DIR}/manage-dev.sh" start 9>&- \
  || fail "AI MONITOR se nepodařilo spustit nebo načíst data. Zkontrolujte, zda port 8788 nepoužívá jiný program. Záznam serveru: ${ROOT_DIR}/.runtime/dev/server.log"

# WSL ukončí distribuci bez otevřeného okna; skrytý proces ji udrží, dokud server běží.
"${POWERSHELL}" -NoProfile -Command "Start-Process -WindowStyle Hidden -FilePath conhost.exe -ArgumentList '--headless','wsl.exe','-d','${WSL_DISTRO_NAME}','--exec','/bin/bash','\"${ROOT_DIR}/windows/ai-monitor-keepalive.sh\"'" 9>&- \
  || echo "Upozornění: po zavření všech oken WSL se server může ukončit." >&2

"${POWERSHELL}" -NoProfile -Command "Start-Process '${URL}'" 9>&- \
  || fail "Server běží, ale nepodařilo se otevřít prohlížeč. Otevřete ručně: ${URL}"
