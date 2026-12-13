#!/usr/bin/env python3
"""Zapne nebo vrátí obal statusLine v nastavení Claude Code.

    python3 integrations/claude-statusline/install.py install
    python3 integrations/claude-statusline/install.py uninstall
    python3 integrations/claude-statusline/install.py status

Mění pouze klíč "statusLine". Před každou změnou vytvoří datovanou zálohu settings.json.
"""
import json
import os
import shutil
import sys
import tempfile
import time

CONFIG = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")
SETTINGS = os.path.join(CONFIG, "settings.json")
TARGET = os.path.join(CONFIG, "ai-monitor")
WRAPPER = os.path.join(TARGET, "statusline.py")
ORIGINAL = os.path.join(TARGET, "original-statusline.json")
COMMAND = f'python3 "{WRAPPER}"'


def load():
    if not os.path.exists(SETTINGS):
        return {}
    with open(SETTINGS, encoding="utf-8") as handle:
        value = json.load(handle)  # neplatný JSON: skončit chybou a nic nepřepsat
    if not isinstance(value, dict):
        raise SystemExit("settings.json nemá očekávaný tvar; nic jsem neměnil.")
    return value


def write_json(path, value, mode):
    handle, temporary = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".ai-monitor-")
    with os.fdopen(handle, "w", encoding="utf-8") as output:
        json.dump(value, output, indent=2, ensure_ascii=False)
        output.write("\n")
    os.chmod(temporary, mode)
    os.replace(temporary, path)


def save_settings(value):
    mode = 0o600
    if os.path.exists(SETTINGS):
        mode = os.stat(SETTINGS).st_mode & 0o777
        stamp = time.strftime("%Y%m%d-%H%M%S")
        backup, index = f"{SETTINGS}.backup-{stamp}", 1
        while os.path.exists(backup):
            index += 1
            backup = f"{SETTINGS}.backup-{stamp}-{index}"
        shutil.copy2(SETTINGS, backup)
        print(f"Záloha: {backup}")
    write_json(SETTINGS, value, mode)


def installed(settings):
    return (settings.get("statusLine") or {}).get("command") == COMMAND


def install():
    settings = load()
    os.makedirs(TARGET, mode=0o700, exist_ok=True)
    shutil.copyfile(os.path.join(os.path.dirname(os.path.abspath(__file__)), "statusline.py"), WRAPPER)
    os.chmod(WRAPPER, 0o700)
    if installed(settings):
        print("Obal je již zapnutý; skript byl obnoven.")
        return
    previous = settings.get("statusLine")
    write_json(ORIGINAL, previous or {}, 0o600)
    settings["statusLine"] = {**(previous or {}), "type": "command", "command": COMMAND}
    save_settings(settings)
    print("Obal statusLine je zapnutý.")


def uninstall():
    settings = load()
    if not installed(settings):
        print("Obal není zapnutý; nastavení se nemění.")
        return
    with open(ORIGINAL, encoding="utf-8") as handle:
        previous = json.load(handle)
    if previous:
        settings["statusLine"] = previous
    else:
        settings.pop("statusLine", None)
    save_settings(settings)
    print("Původní statusLine je obnovený.")


def status():
    print("zapnuto" if installed(load()) else "vypnuto")


if __name__ == "__main__":
    action = {"install": install, "uninstall": uninstall, "status": status}.get(sys.argv[1] if len(sys.argv) == 2 else "")
    if not action:
        raise SystemExit(__doc__)
    action()
