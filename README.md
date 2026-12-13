# AI MONITOR V1.2

**English** | [Čeština](README.cs.md)

A local dashboard for the AI coding agents on your own computer (Codex and Claude Code): which project they are working on, how much of your limits is left, and how many tokens and how much time the work takes. Session data stays on your PC. The user interface is in Czech.

> A modified version of [Session Observer](https://github.com/Ax-For/session-observer) by Ax-For (commit `85e84134`), distributed under the original [MIT License](LICENSE). Developed with AI assistance (Claude, Codex).

![Projects with the agents that are working right now](docs/screenshots/ai-monitor/projekty.png)

_Screenshots show made-up demo data. Blue marks a project where Codex is working, orange one where Claude Code is working._

## What this fork adds

- Czech user interface
- Projects with a status and live colour highlighting of the working agent
- Agent efficiency: Codex vs. Claude Code, CPU and RAM load ([description, in Czech](docs/efektivita-agentu.md))
- Usage limits, work report, launching from Windows (WSL)
- [Read-only mobile gateway and Android app](https://github.com/Mannia6/ai-monitor-mobile)

### Overview
![Overview](docs/screenshots/ai-monitor/prehled.png)

### Agent efficiency
![Agent efficiency](docs/screenshots/ai-monitor/efektivita.png)

#### Quotas and model comparison
![Quotas and model comparison](docs/screenshots/ai-monitor/kvoty.png)

#### Tokens over time
![Tokens over time](docs/screenshots/ai-monitor/tokeny-v-case.png)

#### CPU and memory load
![CPU and memory load](docs/screenshots/ai-monitor/zatizeni.png)

### Token usage
![Token usage](docs/screenshots/ai-monitor/tokeny.png)

## Security: who this is for

The monitor shows whole sessions, including prompts, outputs and any secrets in them. In the recommended mode (`manage-dev.sh`, `127.0.0.1` only) **there is no sign-in**: every program and every account that shares the loopback interface can read it. Use it only on a computer used by one trusted person.

`manage.sh start` (normal mode, port 8787) differs from safe mode: depending on settings it can delete and rename sessions, and when refreshing limits it reads Codex credentials and queries the ChatGPT service.

## Run it (Windows + WSL2)

Verified on Windows with WSL2 (Ubuntu 26.04) and Node.js 26; other combinations were not tried with this version.

Required: Node.js 22.15+, Git, `lsof`, `curl`, `sqlite3`; `python3` for Claude limits, `flock` for autostart. Sessions are read from `~/.codex/sessions` and `~/.claude/projects`.

```bash
git clone https://github.com/Mannia6/session-observer.git && cd session-observer
npm ci
./manage-dev.sh start            # safe mode (no delete or rename), http://127.0.0.1:8788
./windows/install-shortcut.sh    # optional: Windows desktop shortcut, see windows/README.md
```

To stop it:

```bash
./manage-dev.sh stop
```

- **Claude Code limits:** `python3 integrations/claude-statusline/install.py install` (changes the `statusLine` command; revert with `uninstall`).
- **Tests on Node 26:** the frontend needs `NODE_OPTIONS=--no-experimental-webstorage`; run the core tests only after `npm run build`.

## More

- [Original documentation of Session Observer](README.upstream.md) – commands, configuration, architecture, privacy model
- [License](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md)
