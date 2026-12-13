/* global localStorage, document, URL, Blob, console */
// Záloha nastavení AI MONITORU z prohlížeče: otevřete http://127.0.0.1:8788,
// stiskněte F12, do konzole vložte celý tento soubor a potvrďte klávesou Enter.
// Ukládají se jen uvedené klíče nastavení, žádné konverzace ani přihlašovací údaje.
(() => {
  const keys = ["ai-dilna-projects-v1", "ai-monitor.projects", "ai-monitor.favorite-projects", "ai-monitor.session-layout",
    "observer-theme-mode", "observer-live-history-minutes", "observer-live-history-source"];
  const settings = {};
  for (const key of keys) {
    const value = localStorage.getItem(key);
    if (value !== null) settings[key] = value;
  }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ app: "ai-monitor", settings }, null, 2)], { type: "application/json" }));
  link.download = `ai-monitor-nastaveni-${stamp}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
  console.log(`Uloženo položek: ${Object.keys(settings).length} (${link.download})`);
})();
