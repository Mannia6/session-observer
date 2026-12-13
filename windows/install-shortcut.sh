#!/usr/bin/env bash
# Vytvoří (nebo obnoví) zástupce "AI MONITOR" na ploše Windows. Nic nepřidává do spouštění po startu.
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DISTRO="${WSL_DISTRO_NAME:?Skript spusťte uvnitř WSL.}"
# Hodnoty se vkládají do CMD a PowerShellu; znaky, které by změnily příkaz, odmítnout.
[[ "${ROOT_DIR}${DISTRO}" == *[\'\"\$\`\%\&\|\<\>\^\!]* || "${ROOT_DIR}${DISTRO}" == *[[:cntrl:]]* || "${DISTRO}" == *" "* ]] && { echo "Nepodporované znaky v cestě nebo názvu distribuce." >&2; exit 1; }
POWERSHELL="$(command -v powershell.exe || echo /mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe)"

win() { "${POWERSHELL}" -NoProfile -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $1" | tr -d '\r'; }

local_app_data="$(win '$env:LOCALAPPDATA')"
target_win="${local_app_data}\\AI MONITOR"
target="$(wslpath -u "${local_app_data}")/AI MONITOR"
mkdir -p "${target}"
cp "${ROOT_DIR}/windows/ai-monitor.ico" "${target}/ai-monitor.ico"

sed 's/$/\r/' > "${target}/ai-monitor.cmd" <<CMD
@echo off
chcp 65001 >nul
title AI MONITOR
echo Spouštím AI MONITOR. Po studeném startu může načítání trvat i několik minut.
echo.
wsl.exe -d ${DISTRO} --exec /bin/bash -l "${ROOT_DIR}/windows/ai-monitor-launch.sh"
if not "%errorlevel%"=="0" (
  echo.
  echo AI MONITOR se nepodařilo spustit. Přečtěte si hlášení výše.
  echo Pokud žádné české hlášení nevidíte, ověřte, že funguje distribuce WSL ${DISTRO}.
  pause
  exit /b 1
)
CMD

quoted="${target_win//\'/\'\'}"
win "\$desktop = [Environment]::GetFolderPath('Desktop');
\$path = Join-Path \$desktop 'AI MONITOR.lnk';
\$link = (New-Object -ComObject WScript.Shell).CreateShortcut(\$path);
\$link.TargetPath = '${quoted}\\ai-monitor.cmd';
\$link.WorkingDirectory = '${quoted}';
\$link.IconLocation = '${quoted}\\ai-monitor.ico,0';
\$link.Description = 'AI MONITOR - lokalni prehled agentu';
\$link.Save();
\"Zástupce: \$path\""
