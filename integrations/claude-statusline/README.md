# Limity Claude Code pro AI MONITOR

Claude Code posílá příkazu `statusLine` mimo jiné procenta využití limitů a časy resetu. Obal je uloží do `~/.claude/ai-monitor/limits.json` a pak spustí váš původní příkaz se stejným vstupem.

- Zapnutí: `python3 integrations/claude-statusline/install.py install`
- **Návrat k původnímu stavu:** `python3 integrations/claude-statusline/install.py uninstall`
- Stav: `python3 integrations/claude-statusline/install.py status`

Ukládají se jen `used_percentage`, `resets_at` a `captured_at` pro pětihodinové a týdenní okno. Žádné dotazy do sítě, přihlašovací údaje ani obsah konverzací. Údaj se obnoví jen tehdy, když Claude Code na tomto počítači pracuje.
