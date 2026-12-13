# Efektivita agentů

Záložka **Efektivita agentů** a sekce na konci titulní stránky porovnávají Codex CLI a Claude Code. Vše vzniká místně ze záznamů relací a z `/proc`; žádné placené API ani další model se nevolá.

## Co je změřené, odvozené a nedostupné

| Veličina | Codex | Claude Code |
|---|---|---|
| Požadavky na model | `token_usage_record` (starší logy: změny kumulativního `token_count`) | odpovědi s vlastním `requestId` |
| Tokeny: vstup, cache read, cache write, výstup, uvažování | ze záznamu požadavku | z `message.usage` |
| Čas modelu | **odvozený**: poslední vstup → záznam spotřeby | **změřený** od `api-request`, kde v logu je; jinak odvozený |
| Lokální procesy | **změřené** (`CommandExecution`) | **odvozené** z `Bash`: volání → výsledek, včetně čekání na povolení |
| Kontroly běžících procesů | `wait`, prázdný `write_stdin`, `wait_agent`, `list_agents` | `TaskOutput`, `BashOutput` |
| Historie kvóty 5 h / týden | z logů | **jen od nasazení monitoru** (obal statusLine) |
| Vyčerpání kvóty | 100 % v `rate_limits` | hlášení 429 s časem obnovení |
| Dokončené kolo | `task_complete` | `turn_duration` |
| Spotřeba na splněný úkol | nedostupná | nedostupná |
| CPU, RAM, procesy po relacích | jen po projektech (sdílená služba) | po projektech i relacích |

Nedostupná hodnota se zobrazuje jako „Nedostupné“, nikdy jako nula.

## Pravidla počítání

- Každý požadavek má klíč (`response_id` / `requestId`), takže kopie historie ve větvených a pomocných relacích se nezapočte dvakrát. Kumulativní čítače se nesčítají.
- Čas na časové ose je sjednocení intervalů: souběžné relace a agenti se počítají jednou. Sloupec „na relaci“ (neznámá aktivita, nečinnost) je součtem přes relace.
- Kvóta: v každém okně se bere nejvyšší dosud viděná hodnota; po obnovení se začíná od nuly. Patří celému účtu, proto se při filtru modelu, úrovně, projektu nebo relace nepočítá.
- Uspání zjištěné za běhu monitoru se odečítá ze všech intervalů. Uspání v době, kdy monitor neběžel, zjistit nelze.
- Úsek „ticha“ delší než 15 minut bez běžícího nástroje ukončuje kolo Claude Code.

## Ukládání a nastavení

- `.runtime/efficiency.sqlite` – fakta z logů (bez textu konverzací). Čte se jen přírůstek; záznamy zůstávají i po smazání zdrojového logu. Při současných ~2 GB logů má asi 55 MB.
- `.runtime/efficiency-samples.sqlite` – minutové souhrny CPU/RAM, uspání a historie kvóty Claude, uchovávané 40 dní.
- Interval měření: 5 s, nastavitelný 2–60 s v záložce nebo `OBSERVER_SAMPLE_INTERVAL_SECONDS`.
- Souhrnné statistiky se v otevřeném okně obnovují po 120 s (nebo tlačítkem obnovení); skryté okno se neptá.
- Po změně formátu faktů (`VERSION` v `server/efficiency/store.js`) se databáze faktů postaví znovu; data ze smazaných logů se tím ztratí.

## API

| Metoda | Cesta | Popis |
|---|---|---|
| GET | `/api/efficiency?range=1h\|5h\|24h\|7d\|30d\|custom` | Statistiky; filtry `provider`, `model`, `effort`, `project`, `session` |
| GET | `/api/efficiency/live` | Poslední měření procesů |
| PUT | `/api/efficiency/settings` | `{ "intervalSeconds": 10 }` |

Kód: `server/efficiency/`, `src/components/efficiency/`, `src/hooks/use-efficiency.js`, testy `tests/efficiency.test.js`.

## Naměřená režie (12. 12. 2026, WSL2, 4 jádra)

Serverový proces včetně dotazového workeru; % jednoho jádra a průměrná RSS. Prohlížeč se nezapočítává.

| Stav | CPU | RSS průměr / špička |
|---|---|---|
| Před úpravou, bez prohlížeče | 0,79 % | 76 / 77 MB |
| Po úpravě, bez prohlížeče | 0,56 % | 78 / 80 MB |
| Po úpravě, otevřené statistiky (obnova 120 s, CPU/RAM po 5 s) | 2,71 % | 104 / 173 MB |
| Totéž s obnovou 60 s (zamítnuto) | 4,05 % | 125 / 173 MB |

Rozdíl v klidu je v rozptylu měření. Úplné první zpracování ~2 GB logů proběhne jednou po dávkách 4 s (celkem asi 35–40 s).

## Aktivita v záložce Projekty

Sampler při každém měření zjistí, co který běžící agent právě dělá, a vrací to
v `GET /api/efficiency/live` jako `activity` (`server/efficiency/activity.js`).
Existence procesu ani nedávný zápis do logu samy nic neznamenají.

| Stav | Claude Code | Codex |
|---|---|---|
| pracuje | `~/.claude/sessions/<pid>.json` hlásí `busy` | proces drží rollout otevřený a poslední kolo nemá `task_complete` ani `turn_aborted` |
| čeká na vás | hlásí `waiting` | nezodpovězené `request_user_input` |
| neověřeno | soubor neuvádí známý stav | kolo je starší než proces, nebo běží volání s `require_escalated` (schvalovací dotaz se do logu nezapisuje) |
| neutrální | `idle`, `shell`, proces neběží | kolo je uzavřené, log nikdo nedrží |

Projekt se určuje podle relace, a není-li ještě v seznamu, podle přesného
pracovního adresáře. Barvy se mění v intervalu měření (výchozí 5 s). Měření
starší než trojnásobek intervalu (nejméně 30 s) se nezobrazí.

Přejde-li potvrzený stav (pracuje, čeká) do neověřeného, drží se ještě 30 s od
posledního potvrzení, aby barva ani řazení neblikaly při krátkých příkazech.
Po zodpovězené otázce Codexu se během té doby ukazuje „pracuje“. Uzavřené kolo,
`idle`, otázka i konec procesu se projeví ihned. Skutečný dotaz na schválení se
proto může až 30 s tvářit jako práce. Týká se jen živého zobrazení, statistiky
pracovní aktivity se z tohoto stavu nepočítají.
