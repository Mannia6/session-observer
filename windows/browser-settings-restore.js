/* global window, localStorage, location */
// Obnova nastavení: na http://127.0.0.1:8788 stiskněte F12, vložte celý tento soubor do konzole,
// potom napište  obnovitNastaveni(  vložte obsah zálohy (JSON), doplňte  )  a stiskněte Enter.
window.obnovitNastaveni = (backup) => {
  if (backup?.app !== "ai-monitor" || !backup.settings) throw new Error("Toto není záloha nastavení AI MONITORU.");
  const allowed = /^(ai-dilna-projects-v1|ai-monitor\.[a-z-]+|observer-[a-z-]+)$/;
  for (const [key, value] of Object.entries(backup.settings)) {
    if (allowed.test(key) && typeof value === "string") localStorage.setItem(key, value);
  }
  location.reload();
};
