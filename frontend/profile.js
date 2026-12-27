/* The account menu and the profile dashboard: totals, own details, company, previously analysed files and password. Only used when app.py serves the website. */
(function (root) {
  "use strict";
  const { esc, whole, plural, icon } = root.ExpenseGuardCommon, Graphs = root.ExpenseGuardGraphs, $ = id => document.getElementById(id), KEEP = 10, LARGEST = 50 * 1024 * 1024;
  const post = (path, body) => fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  /* Copies of recent files, kept in this browser only, so that they can be opened again. */
  const shelf = {
    db: null,
    open() { return (this.db = this.db || new Promise((yes, no) => { const r = indexedDB.open("expenseguard", 1); r.onupgradeneeded = () => r.result.createObjectStore("files", { keyPath: "key" }); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); })); },
    async run(mode, work) { const db = await this.open(); return new Promise((yes, no) => { const t = db.transaction("files", mode), r = work(t.objectStore("files")); t.oncomplete = () => yes(r && r.result); t.onerror = t.onabort = () => no(t.error); }); },
    keys(owner) { return this.run("readonly", s => s.getAllKeys(IDBKeyRange.bound([owner], [owner, []]))); },
    get(owner, name, size) { return this.run("readonly", s => s.get([owner, name, size])); },
    put(owner, file) { return this.run("readwrite", s => s.put({ key: [owner, file.name, file.size], file })); },
    drop(owner, name, size) { return this.run("readwrite", s => s.delete([owner, name, size])); },
  };

  /* open(file): analyses a file. goTo(screen): shows a screen. changed(me): the person's details are known or changed. */
  function create({ open, goTo, changed }) {
    let me = null, files = [], here = new Set(), waiting = null; const box = $("profile"), mark = f => JSON.stringify([f.name, f.size]);
    const menu = on => { $("account-menu").hidden = !on; $("account-open").setAttribute("aria-expanded", on); };
    const tell = (where, text, bad) => { box.querySelectorAll(".note").forEach(n => (n.hidden = true)); const n = $("note-" + where); n.textContent = text; n.hidden = !text; n.className = "note " + (bad ? "bad" : "good"); };
    const fill = () => { $("new-name").value = me.name; $("password-user").value = me.email; box.querySelectorAll("[id^=d-]").forEach(x => (x.value = me.details[x.name] || "")); };

    function know(news) {
      me = news; const first = me.name.split(" ")[0]; $("account").hidden = $("welcome").hidden = false; $("account-open").textContent = $("profile-badge").textContent = [...me.name][0].toUpperCase(); $("account-name").textContent = $("profile-title").textContent = me.name; $("account-email").textContent = $("profile-email").textContent = me.email;
      $("welcome").textContent = me.new ? `Welcome to ExpenseGuard, ${first}! Upload your first file to begin.` : `Welcome back, ${first}!`; $("profile-company").textContent = [me.details.role, me.details.company].filter(Boolean).join(", ");
      $("profile-about").textContent = `Joined on ${new Date(me.joined * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}. ${me.google ? "You sign in with Google." : "You sign in with your email and password."}`; $("password-form").hidden = !me.password; $("no-password").hidden = me.password; fill(); changed(me);
    }
    /* How much of the profile is filled in, and what to add next. */
    function complete() {
      const wanted = [["role", "your role"], ["phone", "your phone number"], ["company", "your company name"], ["industry", "your industry"], ["gstin", "your GSTIN"], ["city", "your city"], ["state", "your state"]], left = wanted.filter(([k]) => !me.details[k]), share = Math.round(((wanted.length + 1 - left.length) / (wanted.length + 1)) * 100);
      $("complete-text").textContent = left.length ? `Your profile is ${share}% complete. Next, add ${left[0][1]}.` : "Your profile is complete."; $("complete-bar").firstElementChild.style.width = share + "%"; $("complete-bar").setAttribute("aria-label", `${share}% complete`);
    }
    /* Shows the dashboard. */
    function show() { fill(); complete(); tell("me", ""); load(); }

    /* ---------- previous files ---------- */
    async function load() { draw(); try { const res = await fetch("api/files"); if (res.status === 401) return location.replace("/login"); files = (await res.json()).files; await tidy(); draw(); } catch { tell("files", "Your previous files could not be loaded. Try again.", true); } }
    async function tidy() {   // copies follow the list: only the latest few, and none that were removed
      try { const wanted = new Set(files.slice(0, KEEP).map(mark)); here = new Set(); for (const [, name, size] of await shelf.keys(me.email)) { const m = mark({ name, size }); if (wanted.has(m)) here.add(m); else await shelf.drop(me.email, name, size); } } catch { here = new Set(); }
    }
    function draw() {
      const sum = k => files.reduce((s, f) => s + f[k], 0); $("sum-files").textContent = whole(files.length); for (const k of ["checked", "flagged", "high"]) $("sum-" + k).textContent = whole(sum(k));
      const latest = files.filter(f => f.checked).slice(0, 8), pct = n => `${n && n < 10 ? n.toFixed(1) : Math.round(n)}%`; $("share-card").hidden = !latest.length;
      if (latest.length) $("share-graph").innerHTML = Graphs.legend(Graphs.LEVELS) + Graphs.bars(latest.map(f => ({ name: f.name, go: `data-open-file="${f.id}"`, parts: [["high", (f.high / f.checked) * 100], ["medium", ((f.flagged - f.high) / f.checked) * 100]], text: pct((f.flagged / f.checked) * 100), tip: `${f.name}: ${whole(f.flagged)} flagged of ${whole(f.checked)}. Click to open it.` })));
      $("files-list").innerHTML = files.length ? `<ul class="past">${files.map(f => `<li><span class="kind ${f.kind}">${icon("list")}</span><div><strong>${esc(f.name)}</strong><p>${new Date(f.at * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}${f.scope ? `, ${esc(f.scope)}` : ""}</p><p><b>${whole(f.flagged)} flagged</b> of ${f.kind === "payments" ? plural(f.checked, "payment", "payments") : plural(f.checked, "company", "companies")}${f.flagged ? `, ${whole(f.high)} high risk` : ""}</p></div><div class="do"><button type="button" data-open-file="${f.id}">${here.has(mark(f)) ? "Open again" : "Upload again"}</button><button type="button" class="bin" data-remove-file="${f.id}" aria-label="Remove ${esc(f.name)}">Remove</button></div></li>`).join("")}</ul>` : `<div class="none"><strong>No files yet</strong><p>Files you analyse will be listed here.</p><button class="primary" type="button" data-go="start">Analyse your first file</button></div>`;
    }
    async function act(e) {
      const o = e.target.closest("[data-open-file]"), x = e.target.closest("[data-remove-file]"), f = files.find(f => String(f.id) === (o ? o.dataset.openFile : x && x.dataset.removeFile)); if (!f) return;
      if (o) { let copy = null; try { copy = await shelf.get(me.email, f.name, f.size); } catch {} if (copy) open(copy.file); else $("file").click(); return; }
      x.disabled = true; try { const res = await post("api/files/remove", { id: f.id }); if (!res.ok) throw new Error(); files = (await res.json()).files; await tidy(); draw(); tell("files", `${f.name} is removed.`); } catch { x.disabled = false; tell("files", "That did not work. Try again.", true); }
    }
    /* Called after each analysis. */
    async function analysed(file, summary) {
      if (!me && waiting) await waiting; if (!me) return;
      try { const res = await post("api/files", { name: file.name, size: file.size, ...summary }); if (!res.ok) return; files = (await res.json()).files; if (file.size <= LARGEST) await shelf.put(me.email, file); await tidy(); } catch {}   // the report does not depend on this
    }

    /* ---------- forms ---------- */
    async function change(e, where, path, body, done) {
      e.preventDefault(); const b = e.target.querySelector("[type=submit]"); if (b.disabled) return; b.disabled = true;
      try { const res = await post(path, body), out = await res.json(); if (res.status === 401) return location.replace("/login"); if (res.ok) { if (path === "api/password") e.target.reset(); const other = [...box.querySelectorAll("form")].filter(f => f !== e.target).flatMap(f => [...f.elements].filter(x => x.id).map(x => [x, x.value])); know(out); complete(); for (const [x, v] of other) x.value = v; tell(where, done); } else tell(where, out.error, true); } catch { tell(where, "The website could not be reached. Try again.", true); } finally { b.disabled = false; }
    }
    const values = form => Object.fromEntries([...form.elements].filter(x => x.name).map(x => [x.name, x.value]));
    $("me-form").addEventListener("submit", e => change(e, "me", "api/profile", values(e.target), "Your details are saved."));
    $("company-form").addEventListener("submit", e => change(e, "company", "api/profile", values(e.target), "Your company details are saved."));
    $("password-form").addEventListener("submit", e => change(e, "password", "api/password", { old: $("old-password").value, password: $("new-password").value }, "Your password is changed."));

    /* ---------- menu ---------- */
    $("account-open").addEventListener("click", () => menu($("account-menu").hidden)); document.addEventListener("click", e => { if (!e.target.closest("#account")) menu(false); });
    $("account").addEventListener("keydown", e => { if (e.key === "Escape") { menu(false); $("account-open").focus(); } });
    $("profile-open").addEventListener("click", () => { menu(false); goTo("profile"); });
    $("files-list").addEventListener("click", act); $("share-graph").addEventListener("click", act);
    for (const id of ["sign-out", "profile-out"]) $(id).addEventListener("click", async () => { try { await post("api/signout", {}); } finally { location.replace("/login"); } });
    if (/^http/.test(location.protocol)) waiting = fetch("api/me").then(r => (r.ok ? r.json() : null)).then(r => r && know(r)).catch(() => {});
    return { analysed, draw: show, ready: () => !!me };
  }
  root.ExpenseGuardProfile = { create };
})(window);
