# AI MONITOR V1.2

[English](README.md) | **Čeština**

Místní přehled o AI agentech na vašem počítači (Codex a Claude Code): na kterém projektu pracují, kolik zbývá z limitů a kolik tokenů a času práce stojí. Data relací zůstávají v počítači. Rozhraní je české.

> Upravená verze projektu [Session Observer](https://github.com/Ax-For/session-observer) od Ax-For (commit `85e84134`), šířená pod původní [licencí MIT](LICENSE). Vyvíjeno s pomocí AI (Claude, Codex).

![Projekty s právě pracujícími agenty](docs/screenshots/ai-monitor/projekty.png)

_Na snímcích jsou vymyšlená ukázková data. Modře je projekt, kde pracuje Codex, oranžově kde pracuje Claude Code._

## Co přidává tato verze

- České rozhraní
- Projekty se stavem a živým barevným zvýrazněním pracujícího agenta
- Efektivita agentů: porovnání Codex a Claude Code, zátěž CPU a RAM ([popis](docs/efektivita-agentu.md))
- Limity, pracovní výkaz, spuštění z Windows (WSL)
- [Mobilní brána (jen pro čtení) a Android aplikace](https://github.com/Mannia6/ai-monitor-mobile)

### Provozní přehled
![Provozní přehled](docs/screenshots/ai-monitor/prehled.png)

### Efektivita agentů
![Efektivita agentů](docs/screenshots/ai-monitor/efektivita.png)

#### Kvóty a porovnání modelů
![Kvóty a porovnání modelů](docs/screenshots/ai-monitor/kvoty.png)

#### Tokeny v čase
![Tokeny v čase](docs/screenshots/ai-monitor/tokeny-v-case.png)

#### Zatížení procesoru a paměti
![Zatížení procesoru a paměti](docs/screenshots/ai-monitor/zatizeni.png)

### Analýza tokenů
![Analýza tokenů](docs/screenshots/ai-monitor/tokeny.png)

## Bezpečnost: komu je monitor určen

Monitor zobrazuje celé relace, tedy i prompty, výstupy a případné tajné údaje v nich. V doporučeném režimu (`manage-dev.sh`, jen `127.0.0.1`) **nemá přihlášení**: přečte ho každý program a každý účet se stejným loopbackem. Používejte ho jen na počítači, kde pracuje jeden důvěryhodný člověk.

`manage.sh start` (běžný režim, port 8787) se liší od bezpečného: podle nastavení může mazat a přejmenovávat relace a při obnově limitů čte přihlašovací údaje Codexu a dotazuje se služby ChatGPT.

## Spuštění (Windows + WSL2)

Ověřeno na Windows s WSL2 (Ubuntu 26.04) a Node.js 26; jiné kombinace jsme s touto verzí nezkoušeli.

Potřebujete: Node.js 22.15+, Git, `lsof`, `curl`, `sqlite3`; pro limity Claude `python3`, pro autostart `flock`. Relace se čtou z `~/.codex/sessions` a `~/.claude/projects`.

```bash
git clone https://github.com/Mannia6/session-observer.git && cd session-observer
npm ci
./manage-dev.sh start            # bezpečný režim (bez mazání a přejmenování), http://127.0.0.1:8788
./windows/install-shortcut.sh    # volitelně: zástupce na ploše Windows, viz windows/README.md
```

Zastavení:

```bash
./manage-dev.sh stop
```

- **Limity Claude Code:** `python3 integrations/claude-statusline/install.py install` (upraví příkaz `statusLine`; návrat `uninstall`).
- **Testy na Node 26:** frontend potřebuje `NODE_OPTIONS=--no-experimental-webstorage`; testy jádra spouštějte až po `npm run build`.

## Další

- [Původní dokumentace Session Observer](README.upstream.md) (anglicky) – příkazy, nastavení, architektura, soukromí
- [Licence](LICENSE) a [oznámení třetích stran](THIRD_PARTY_NOTICES.md)
