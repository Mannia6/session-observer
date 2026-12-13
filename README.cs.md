# AI MONITOR V1.2

[English](README.md) | **Čeština** | [中文](README.zh-CN.md)

> AI MONITOR V1.2 je upravená verze projektu [Session Observer](https://github.com/Ax-For/session-observer) od Ax-For, šířená pod původní [licencí MIT](LICENSE). Popis funkcí původní aplikace je v [anglickém README](README.md).

## Co přidává tato verze

Vychází z commitu `85e84134`. Vyvíjeno s pomocí AI (Claude, Codex).

- České rozhraní
- Efektivita agentů: porovnání Codex a Claude Code, zátěž CPU/RAM ([popis](docs/efektivita-agentu.md))
- Projekty se stavem a živým barevným zvýrazněním běžícího agenta
- Limity, pracovní výkaz, spuštění z Windows (WSL)
- Doplněk: [mobilní brána (jen pro čtení) a Android aplikace](https://github.com/Mannia6/ai-monitor-mobile)

## Bezpečnost: komu je monitor určen

Monitor zobrazuje celé relace, tedy i prompty, výstupy a případné tajné údaje v nich. V doporučeném režimu (`manage-dev.sh`, jen `127.0.0.1`) **nemá přihlášení**: přečte ho každý program a každý účet se stejným loopbackem. Používejte ho jen na počítači, kde pracuje jeden důvěryhodný člověk. Na sdíleném počítači ho nespouštějte.

`manage.sh start` (běžný režim, port 8787) se liší od bezpečného: může mazat a přejmenovávat relace podle nastavení a při obnově limitů čte přihlašovací údaje Codexu a dotazuje se služby ChatGPT.

Potřebné programy: Node.js 22.15+, Git, `lsof`, `curl`, `sqlite3`; pro limity Claude `python3`, pro autostart `flock`.

## Jak ho provozujeme (Windows + WSL2)

Ověřeno na Windows s WSL2 (Ubuntu 26.04) a Node.js 26; jiné kombinace jsme s touto verzí nezkoušeli. Obecné příkazy původního projektu jsou v anglickém README od oddílu „Start in 30 seconds“.

Potřebujete: WSL2, Node.js (verze v `package.json`, pole `engines`), Git a vlastní relace Codex nebo Claude Code v `~/.codex/sessions` a `~/.claude/projects`.

```bash
npm ci
./manage-dev.sh start      # bezpečný režim (bez mazání a přejmenování), http://127.0.0.1:8788
./windows/install-shortcut.sh   # volitelně: zástupce na ploše Windows, viz windows/README.md
```

Zastavení (samostatný příkaz):

```bash
./manage-dev.sh stop
```

- **Limity Claude Code:** `python3 integrations/claude-statusline/install.py install` (upraví příkaz `statusLine`; návrat `uninstall`, podrobnosti v `integrations/claude-statusline/README.md`).
- **Testy na Node 26:** frontend potřebuje `NODE_OPTIONS=--no-experimental-webstorage`; testy jádra spouštějte až po `npm run build`.
- **Mobilní přístup:** [AI MONITOR Mobile](https://github.com/Mannia6/ai-monitor-mobile).
