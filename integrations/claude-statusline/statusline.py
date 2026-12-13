#!/usr/bin/env python3
"""AI MONITOR: obal příkazu statusLine pro Claude Code.

Z dat, která Claude Code sám posílá na vstup, uloží jen procenta využití limitů, časy
resetu a čas získání. Pak spustí původní příkaz statusLine se stejným vstupem.
Žádné dotazy do sítě. Jakákoli chyba ukládání se ignoruje, aby neomezila Claude Code.
"""
import fcntl
import json
import math
import os
import subprocess
import sys
import tempfile
import time

BASE = os.path.dirname(os.path.abspath(__file__))
LIMITS = os.path.join(BASE, "limits.json")
ORIGINAL = os.path.join(BASE, "original-statusline.json")
SAME_WINDOW_S = 600


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def samples(payload, now):
    limits = payload.get("rate_limits") or {}
    for name in ("five_hour", "seven_day"):
        window = limits.get(name) or {}
        used, reset = window.get("used_percentage"), window.get("resets_at")
        if number(used) and number(reset) and 0 <= used <= 100 and reset > now:
            yield name, {"used_percentage": used, "resets_at": int(reset), "captured_at": int(now)}


def merge(old, new):
    """Souběžné relace mohou posílat starší stav: drží se novější okno a v něm nejvyšší spotřeba."""
    if not isinstance(old, dict) or not number(old.get("resets_at")) or not number(old.get("used_percentage")):
        return new
    if old["resets_at"] > new["resets_at"] + SAME_WINDOW_S:
        return old
    if abs(old["resets_at"] - new["resets_at"]) <= SAME_WINDOW_S and new["used_percentage"] < old["used_percentage"]:
        return old
    return new


def record(raw):
    found = dict(samples(json.loads(raw), time.time()))
    if not found:
        return
    lock = os.open(LIMITS + ".lock", os.O_CREAT | os.O_RDWR, 0o600)
    try:
        for attempt in range(20):  # nejvýše 0,2 s; raději údaj vynechat než zdržet Claude Code
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if attempt == 19:
                    return
                time.sleep(0.01)
        try:
            with open(LIMITS, encoding="utf-8") as handle:
                stored = json.load(handle)
        except (OSError, ValueError):
            stored = {}
        stored = {name: stored[name] for name in ("five_hour", "seven_day") if isinstance(stored, dict) and name in stored}
        for name, sample in found.items():
            stored[name] = merge(stored.get(name), sample)
        handle, temporary = tempfile.mkstemp(dir=BASE, prefix="limits-")
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as output:
                json.dump(stored, output)
            os.replace(temporary, LIMITS)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
    finally:
        os.close(lock)


def main():
    raw = sys.stdin.buffer.read()
    try:
        record(raw)
    except Exception:
        pass
    try:
        with open(ORIGINAL, encoding="utf-8") as handle:
            command = (json.load(handle) or {}).get("command")
    except (OSError, ValueError, AttributeError):
        return 0
    if not command:
        return 0
    return subprocess.run(command, shell=True, input=raw).returncode


if __name__ == "__main__":
    sys.exit(main())
