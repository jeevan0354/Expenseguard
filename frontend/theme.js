/* Light and dark mode for every page. Loaded in the head, so that the page never flashes in the wrong colours. */
(function (root) {
  "use strict";
  const KEY = "expenseguard:theme", page = document.documentElement, system = matchMedia("(prefers-color-scheme: dark)"), BAR = { light: "#2b40cf", dark: "#0b0e17" };
  const saved = () => { try { const v = localStorage.getItem(KEY); return v === "dark" || v === "light" ? v : ""; } catch { return ""; } };
  let picked = saved();   // empty: follow the device
  const now = () => picked || (system.matches ? "dark" : "light");
  function paint() {
    const t = now(); page.dataset.theme = t; const bar = document.querySelector("meta[name=theme-color]"); if (bar) bar.content = BAR[t];
    document.querySelectorAll(".theme").forEach(b => { const to = `Switch to ${t === "dark" ? "light" : "dark"} mode`; b.setAttribute("aria-label", to); b.title = to; });
    root.dispatchEvent(new Event("themechange"));   // the dot chart is a drawing, so it has to be drawn again
  }
  paint(); document.addEventListener("DOMContentLoaded", paint);
  system.addEventListener("change", paint); addEventListener("storage", e => { if (e.key === KEY || e.key === null) { picked = saved(); paint(); } });
  document.addEventListener("click", e => {
    if (!e.target.closest(".theme")) return; picked = now() === "dark" ? "light" : "dark"; try { localStorage.setItem(KEY, picked); } catch {}
    if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(paint); else paint();
  });
})(window);
