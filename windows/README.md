# AI MONITOR ve Windows

## Zástupce na ploše

Ve WSL spusťte `./windows/install-shortcut.sh`. Na plochu vznikne **AI MONITOR**; pomocné soubory jsou v `%LOCALAPPDATA%\AI MONITOR`. Po přesunutí projektu nebo přejmenování distribuce skript spusťte znovu.

Zástupce zavolá `./manage-dev.sh start`, počká na načtení dat a otevře `http://127.0.0.1:8788/?tab=overview`. Běžící server nespouští podruhé. Do spouštění po startu Windows se nic nepřidává. Server ukončíte příkazem `./manage-dev.sh stop`.

## Záloha nastavení z prohlížeče

Vlastní projekty, oblíbené, stavy a rozložení jsou jen v prohlížeči.

- Záloha: [browser-settings-export.js](browser-settings-export.js). Stažený soubor přesuňte do `~/AI_TOOLS/backups/`.
- Obnova: [browser-settings-restore.js](browser-settings-restore.js).

Prohlížeč může před prvním vložením do konzole chtít napsat `allow pasting`. Záložky zpráv a hodnocení relací ukládá server do `.runtime/dev/`; tyto skripty je nezahrnují.

Pozor: obsah konzole se spouští jako kód. Vkládejte jen vlastní, právě vytvořenou zálohu z téhož počítače. Záloha obsahuje cesty k vašim projektům.
