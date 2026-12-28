/* Starts the website: upload, the three steps, and the assistant. */
(function () {
  "use strict";
  const { plural, save } = window.ExpenseGuardCommon, $ = id => document.getElementById(id), SCREENS = ["start", "busy", "review", "report", "profile"], pause = ms => new Promise(done => setTimeout(done, ms)); let run = 0, bot = null;

  function show(name) {
    if (name === "profile" ? !profile.ready() : name !== "start" && name !== "busy" && !review.ready()) name = "start";
    for (const s of SCREENS) $(s).hidden = s !== name; document.body.className = "on-" + name; $("tip").hidden = true; scrollTo(0, 0);
    document.querySelectorAll("#stepper button").forEach(b => { b.disabled = b.dataset.go !== "start" && !review.ready(); b.dataset.go === (name === "busy" ? "start" : name) ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current"); });
    if (name === "review") review.draw(); if (name === "report") review.report(); if (name === "profile") profile.draw(); setTimeout(() => bot && bot.changed());
    if (name === "busy") return; const hash = name === "start" ? "" : "#" + name; if (location.hash !== hash) history.pushState(null, "", location.pathname + location.search + hash);   // not location.hash, which would scroll past the title
  }
  const review = window.ExpenseGuardReview.create({ goTo: show, changed: () => bot && setTimeout(bot.changed) });
  bot = window.ExpenseGuardAssistant.create({ context: review.context, forAi: q => (review.context() ? review.forAi(q) : { results: null, hide: String, back: s => s }) });

  /* ---------- upload and analysis ---------- */
  const say = (text, bad) => { $("message").textContent = text; $("message").className = bad ? "bad" : ""; };
  async function open(file) {
    if (!file) return; const mine = ++run; say(`Reading ${file.name}…`);
    try {
      const S = window.ExpenseGuardSheet, alive = () => mine === run, draw = (steps, i) => ($("stages").innerHTML = steps.map((t, n) => `<li class="${n < i ? "done" : n === i ? "on" : ""}">${t}</li>`).join(""));
      const first = part => draw([part ? `Reading your file: ${Math.floor(part * 100)}%` : "Reading your file", "Working out the columns", "Looking for unusual items", "Sorting by risk"], 0); let last = 0;
      const progress = (from, share) => part => { const now = Math.floor((from + part * share) * 100); if (now !== last && alive()) { last = now; first(now / 100); } };
      if (file.size > 2e6) { say(""); show("busy"); first(0); }
      const source = await S.open(file, progress(0, 0.1)); if (!alive()) return; const accounts = window.ExpenseGuardStatements.detect(source.head), found = !accounts && source.head.some(r => r.filter(c => c.trim()).length > 1) ? window.ExpenseGuardLedger.layout(source.head) : null;
      if (!accounts && !(found && found.complete)) throw new Error("This file has no payments or company accounts in it. It needs either amounts with dates or names, or yearly company figures such as revenue and profit.");
      if (!window.EXPENSEGUARD && accounts) throw new Error("data.js is missing, so company accounts cannot be checked. Run ExpenseGuard_Model.ipynb and place the file in this folder.");
      const P = window.ExpenseGuardPayments, A = window.ExpenseGuardAccounts, set = accounts ? A.create(file.name, await A.load(source, accounts, progress(0.1, 0.9)), accounts, source) : P.create(file.name, await window.ExpenseGuardLedger.readFrom(source, found, progress(0.1, 0.9)), found, source); if (!alive()) return; say(""); show("busy");
      for (let i = 0; i < set.steps.length; i++) { draw(set.steps.map(s => s[0]), i); await pause(60); if (set.steps[i][1]) await set.steps[i][1](alive); await pause(420); if (!alive()) return; }
      review.open(set); show("report"); profile.analysed(file, review.summary());
    } catch (e) { if (mine !== run) return; if (e instanceof RangeError || /memory|allocation/i.test(e.message)) e = new Error("This file needs more memory than the browser has. Close other tabs, or split the file into smaller periods."); show("start"); say(e.constructor === Error ? e.message : "This file could not be read. Save it as .xlsx or CSV and try again.", true); }
  }
  const profile = window.ExpenseGuardProfile.create({ open, goTo: show, changed: me => { bot.meet(me.name); review.owner(me); if (!$("report").hidden) review.report(); } });
  $("file").addEventListener("change", e => { const f = e.target.files[0]; e.target.value = ""; open(f); });
  const drop = $("drop"); ["dragenter", "dragover"].forEach(t => document.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); })); ["dragleave", "drop"].forEach(t => document.addEventListener(t, e => { e.preventDefault(); drop.classList.remove("over"); })); document.addEventListener("drop", e => open(e.dataTransfer.files[0]));
  $("template").addEventListener("click", () => save("expenseguard_template.csv", window.ExpenseGuardLedger.TEMPLATE));

  /* ---------- moving around ---------- */
  document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b && !b.disabled) show(b.dataset.go); });
  document.querySelector(".brand").addEventListener("click", e => { e.preventDefault(); show("start"); });
  const follow = () => { const want = location.hash.slice(1) || "start"; if ($("busy").hidden && $(want) && $(want).hidden) show(SCREENS.includes(want) ? want : "start"); };
  addEventListener("hashchange", follow); addEventListener("popstate", follow);
  const tip = e => { if (e.target.id === "chart") return; const t = e.target.closest && e.target.closest("[data-tip]"), el = $("tip"); el.hidden = !t; if (!t) return; el.textContent = t.dataset.tip; const r = t.getBoundingClientRect(); el.style.left = Math.max(8, Math.min(r.left + r.width / 2 - el.offsetWidth / 2, innerWidth - el.offsetWidth - 8)) + "px"; el.style.top = (r.top - el.offsetHeight - 6 > 4 ? r.top - el.offsetHeight - 6 : r.bottom + 6) + "px"; };
  document.addEventListener("pointerover", tip); document.addEventListener("focusin", tip);
  addEventListener("pageshow", e => { if (e.persisted) location.reload(); });   // the Back button must not bring back a signed-out page
  if (/^http/.test(location.protocol)) fetch("api/ai").then(r => (r.ok ? r.json() : null)).then(r => bot.connected(!!(r && r.ready), r && r.models)).catch(() => {});
  if (location.hash) history.replaceState(null, "", location.pathname + location.search); show("start");
})();
