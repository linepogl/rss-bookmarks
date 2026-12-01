// Light/dark theme. Loaded in <head> so the saved choice applies before the page is drawn.
// With no saved choice, the page follows the system setting.
// The choice is kept in localStorage: it's synchronous (no flash of the wrong theme), and the
// "storage" event updates other open reader/settings tabs when it changes.
(() => {
  const KEY = "theme";
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  let memory = null; // used only if localStorage is unavailable

  function saved() {
    try {
      const t = localStorage.getItem(KEY);
      return t === "light" || t === "dark" ? t : null;
    } catch {
      return memory;
    }
  }

  const current = () => saved() || (systemDark.matches ? "dark" : "light");

  function apply() {
    const t = saved();
    if (t) document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;

    const btn = document.getElementById("theme");
    if (btn) {
      const dark = current() === "dark";
      btn.classList.toggle("is-dark", dark);
      btn.title = dark ? "Switch to light mode" : "Switch to dark mode";
      btn.setAttribute("aria-label", btn.title);
    }
  }

  apply();
  addEventListener("storage", (e) => { if (e.key === KEY) apply(); });
  systemDark.addEventListener("change", apply);

  document.addEventListener("DOMContentLoaded", () => {
    const btn = document.getElementById("theme");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const next = current() === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, next);
      } catch {
        memory = next; // storage unavailable: switch for this page only
      }
      apply();
    });
    apply();
  });
})();
