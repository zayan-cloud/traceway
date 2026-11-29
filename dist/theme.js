/* Light/dark switch. Loaded in <head> so the saved theme applies before first paint.
   Light is the ledger theme; dark is the original charcoal and lavender theme. */
(() => {
  "use strict";
  const key = "traceway-theme";
  const root = document.documentElement;
  const read = () => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const save = (value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Storage can be unavailable; the switch still works for this page. */
    }
  };
  const apply = (theme) => {
    root.dataset.theme = theme === "dark" ? "dark" : "light";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === "dark" ? "#101114" : "#f3f0e8";
    for (const button of document.querySelectorAll("[data-theme-toggle]"))
      button.setAttribute("aria-pressed", String(theme === "dark"));
  };
  apply(read() === "dark" ? "dark" : "light");
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-theme-toggle]");
    if (!button) return;
    event.preventDefault();
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    save(next);
    apply(next);
    // Ask the map and other canvases to redraw with the new palette.
    window.dispatchEvent(new Event("resize"));
  });
  document.addEventListener("DOMContentLoaded", () => apply(root.dataset.theme));
})();
