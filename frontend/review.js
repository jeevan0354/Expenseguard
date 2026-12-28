/* The report and details screens. They work the same way for payments and company accounts (payments.js, accounts.js).
   The review is automatic: the analysis decides what is flagged, and nothing here asks the user to decide. */
(function (root) {
  "use strict";
  const { esc, whole, plural, hl, save, icon, largest } = root.ExpenseGuardCommon, Chart = root.ExpenseGuardChart, Graphs = root.ExpenseGuardGraphs, $ = id => document.getElementById(id), PAGE = 60;

  function create({ goTo, changed }) {
    let set = null, group = "flagged", reason = "", chosen = null, shown = PAGE, sample = new Map(), round = 0, find = () => null, tab = "flagged", rows = {}, fresh = true, owner = "";
    /* Groups and matches are worked out once and kept until the file, the year or the sample changes. */
    let kept = {}; const keep = (name, work) => (name in kept ? kept[name] : (kept[name] = work()));
    const items = () => keep("all", () => set.items()), of = g => (g === "sample" ? [...sample.keys()] : keep("group " + g, () => items().filter(i => i.group === g))), flagged = () => of("flagged"), rest = () => keep("rest", () => of("look").concat(of("normal"))), byKey = key => (set.byKey ? set.byKey(key) : items().find(i => i.key === key));
    const result = i => (i.group === "flagged" ? `${i.high ? "High" : "Medium"} risk` : i.group === "look" ? "Worth a look" : "Looks normal"), pill = i => (i.group === "flagged" ? `<span class="pill flagged ${Graphs.level(i)}">${icon("flag")}Flagged<i aria-hidden="true"></i>${result(i)}</span>` : `<span class="pill ${Graphs.level(i)}">${icon(i.group === "look" ? "eye" : "check")}${result(i)}</span>`);
    const points = i => (i.score === null ? "–" : i.score > 99.95 && i.score < 100 ? "99.9" : i.score.toFixed(1).replace(/\.0$/, ""));
    /* How unusual the item is, from 0 to 100. */
    const meter = i => (i.score === null ? "" : `<div class="meter ${Graphs.level(i)}"><span>Anomaly score</span><b>${points(i)}<small>/100</small></b><i role="img" aria-label="${points(i)} out of 100"><u style="width:${i.score}%"></u></i></div>`);
    const avatar = i => { let h = 0; for (const c of i.name) h = (h * 31 + c.charCodeAt(0)) >>> 0; const w = i.name.split(/[^\p{L}\p{N}]+/u).filter(Boolean); return `<span class="avatar a${h % 6}" aria-hidden="true">${esc((w.length > 1 ? w[0][0] + w[1][0] : i.name.slice(0, 2)).toUpperCase())}</span>`; };
    const calm = () => matchMedia("(prefers-reduced-motion:reduce)").matches, headline = () => { const f = flagged().length, n = items().length; return f ? `<b>${whole(f)}</b> of ${set.noun(n)} ${n === 1 ? "was" : "were"} flagged` : `Nothing was flagged in ${set.noun(n)}`; };

    function open(next) { set = next; kept = {}; const v = set.views.map(([v, t]) => `<option value="${v}">${t}</option>`).join(""); document.querySelectorAll("select.view").forEach(s => { s.innerHTML = v; s.parentElement.hidden = !v; }); start(); }
    function start() { kept = {}; fresh = true; sample = new Map(); round = 0; document.querySelectorAll("select.view").forEach(s => (s.value = set.view || "")); $("search").value = ""; reason = ""; group = ["flagged", "look", "normal"].find(g => of(g).length) || "normal"; shown = PAGE; rows = { flagged: 50, rest: 50 }; tab = flagged().length ? "flagged" : "rest"; chosen = visible()[0] || null; asChart(false); draw(); }

    /* ---------- details: a list, and one item beside it ---------- */
    function visible() { const q = $("search").value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""); if (!q && !reason) return of(group); const name = "found " + JSON.stringify([group, q, reason, group === "sample" && round]); if (!(name in kept)) for (const k in kept) if (k.startsWith("found ")) delete kept[k]; return keep(name, () => of(group).filter(i => (!q || i.has(q)) && (!reason || i.reasons.some(f => f.id === reason)))); }
    function draw() { $("title").innerHTML = headline(); $("subtitle").textContent = set.file; groups(); chips(); list(); detail(); picture(); overview(); }
    function groups() {
      const card = (g, name, hint, pic) => { const n = of(g).length; return `<button type="button" class="group g-${g}" data-group="${g}" aria-pressed="${g === group}" ${n ? "" : "disabled"}><span class="pic">${icon(pic)}</span><span class="count">${whole(n)}</span><span class="name">${name}<small>${n ? hint : "None"}</small></span></button>`; };
      $("groups").innerHTML = card("flagged", "Flagged", set.hints.flagged, "flag") + card("look", "Worth a look", set.hints.look, "eye") + card("normal", "Look normal", set.hints.normal, "check") + (sample.size ? card("sample", "Your sample", "Picked from what was not flagged", "list") : "");
    }
    function chips() {
      const n = new Map(); if (group !== "normal") of(group).forEach(i => i.reasons.forEach(f => { const e = n.get(f.id) || { id: f.id, title: f.title, minor: f.minor, count: 0 }; e.count++; n.set(f.id, e); }));
      const all = [...n.values()].sort((a, b) => !!a.minor - !!b.minor || b.count - a.count); $("chips").innerHTML = all.length > 1 && group !== "normal" ? `<button type="button" data-reason="" aria-pressed="${!reason}">All reasons</button>${all.map(x => `<button type="button" data-reason="${esc(x.id)}" aria-pressed="${reason === x.id}">${x.title} <b>${whole(x.count)}</b></button>`).join("")}` : "";
    }
    const mark = i => `<span class="mark ${Graphs.level(i)}" title="${result(i)}">${icon(i.group === "flagged" ? "flag" : i.group === "look" ? "eye" : "check")}</span>`;
    function list() {
      const v = visible(); $("list").innerHTML = v.slice(0, shown).map(i => `<button type="button" data-key="${esc(i.key)}" ${i === chosen ? 'aria-current="true"' : ""}>${mark(i)}<span class="who"><strong>${esc(i.name)}${i.group === "flagged" ? ` <em class="tag ${Graphs.level(i)}">Flagged</em>` : ""}${set.views.length && !set.view ? ` <small>${i.about}</small>` : ""}</strong><span>${i.score === null ? "" : `<b class="pts">Score ${points(i)}</b> `}${i.reasons[0] ? i.reasons[0].title + (i.reasons.length > 1 ? `, and ${i.reasons.length - 1} more` : "") : "Nothing unusual"}</span></span><span class="sum"><b>${i.amount}</b><small>${i.short}</small></span></button>`).join("") + (v.length > shown ? `<button type="button" class="more-rows" data-more>Show more (${whole(v.length - shown)} left)</button>` : "") || `<p class="empty">${of(group).length ? "Nothing matches your search." : "There is nothing in this group."}</p>`;
    }
    function detail() {
      const i = chosen, v = visible(), at = v.indexOf(i); $("place").textContent = i && at >= 0 ? `${whole(at + 1)} of ${whole(v.length)}` : ""; $("prev").disabled = at <= 0; $("next").disabled = at < 0 || at >= v.length - 1; changed();
      if (!i) { $("detail-body").innerHTML = "<p class='empty'>Pick an item from the list.</p>"; return; }
      const title = i.group === "flagged" ? "Why it was flagged" : i.group === "look" ? "What to look at" : i.reasons.length ? "Points to note" : "", compared = set.compare(i);
      $("detail-body").innerHTML = `<div class="who-top">${avatar(i)}<div class="who-name">${pill(i)}<h2>${esc(i.name)}</h2><p class="meta">${esc(i.meta)}</p>${i.note ? `<p class="meta">${esc(i.note)}</p>` : ""}</div>${i.amount ? `<p class="big"><small>${set.kind === "companies" ? i.short : "Amount"}</small>${i.amount}</p>` : ""}</div>
        ${i.score === null ? "" : `<div class="score-box">${meter(i)}<p>More unusual than ${i.score === 100 ? "<b>all</b>" : `<b>${points(i)}%</b> of`} ${set.scoreOf}.${set.flagLine ? ` Companies are flagged from about ${set.flagLine.toFixed(1)}.` : i.group === "flagged" && !i.reasons.some(f => f.title === "Unusual pattern") ? " It was flagged by an audit rule, not by this score." : ""}</p></div>`}
        ${sample.has(i) ? `<p class="soft">In your sample: ${sample.get(i)}.</p>` : ""}${i.start ? `<p class="first"><strong>${i.start[0]}</strong>${esc(i.start[1])}</p>` : ""}
        ${title ? `<h3>${title}</h3>` : "<p class='first'><strong>Nothing unusual was found</strong>Normal audit checks are enough.</p>"}
        ${i.reasons.map((f, n) => `<div class="reason"><h4>${f.title}</h4><p>${hl(f.text)}</p>${f.graph || ""}<details ${n ? "" : "open"}><summary>How to check this</summary><ul>${f.steps.map(x => `<li>${esc(x)}</li>`).join("")}</ul></details></div>`).join("")}
        ${compared ? `<h3>How it compares</h3>${compared}` : ""}
        <button class="ask" type="button" data-ask="Audit and financial suggestions for ${i.name === "No vendor name" ? "this payment" : esc(i.name)}">Ask the Expense Assistant about this</button>${set.figures(i)}`;
    }
    function pick(i, move) {   // opens an item, changing the group if needed
      if (!i) return; chosen = i; if (!visible().includes(i)) { $("search").value = ""; reason = ""; if (!of(group).includes(i)) group = i.group; groups(); chips(); }
      const at = visible().indexOf(i); if (at >= shown) shown = at + 1; list(); detail(); picture(); const b = $("detail-body"); b.scrollTop = 0; $("detail").scrollTop = 0; if (!calm()) b.animate([{ opacity: 0.2, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], 180);
      const row = $("list").querySelector("[aria-current]"); if (row) row.scrollIntoView({ block: "nearest" }); $("tip").hidden = true; if (move) document.body.classList.add("open-detail");
    }

    /* ---------- graphs ---------- */
    function asChart(on) { $("as-list").setAttribute("aria-pressed", !on); $("as-chart").setAttribute("aria-pressed", on); $("picture").hidden = !on; $("list").hidden = $("chips").hidden = on; if (on) { picture(); overview(); } }
    function overview() { if (set && !$("picture").hidden) $("overview").innerHTML = keep("overview", () => Graphs.overview(set)); }
    function picture() {
      if (!set || $("picture").hidden || $("review").hidden) return; const p = set.picture, v = keep("dots", () => p.items().slice()), c = $("chart"); if (chosen && !v.includes(chosen)) v.push(chosen);
      find = Chart.draw(c, { ...p, items: v, chosen, level: i => (i.group === "flagged" ? (i.high ? "high" : "medium") : "other") }); $("picture-help").textContent = p.help; $("picture-note").textContent = p.note(v); c.setAttribute("role", "img"); c.setAttribute("aria-label", `${set.noun(v.length)} on a chart, ${whole(flagged().length)} flagged. The list view has the same items.`);
    }
    /* A click on a graph, here or in the report, opens the items behind it. */
    function follow(e) {
      const b = e.target.closest("[data-g-reason],[data-g-find],[data-g-key],[data-g-year]"); if (!b) return; const d = b.dataset; $("tip").hidden = true;
      if (d.gYear) return year(d.gYear); goTo("review");
      if (d.gKey) { asChart(false); return pick(byKey(d.gKey), true); }
      showGroup(d.gGroup || "flagged"); if (d.gReason) reason = d.gReason; else $("search").value = d.gFind; chosen = null; refilter();
    }
    function year(v) { set.setView(v); start(); if (!$("report").hidden) report(); }

    /* ---------- sample of what was not flagged, picked through the assistant ---------- */
    function draws(ask, again) {
      const A = root.ExpenseGuardAssistant, pool = set.pool(rest()), n = Math.min(ask || sample.size || A.sampleSize(pool.length), pool.length); if (again) round++;
      if (again || sample.size !== n) sample = A.pick(pool, set.sampleGroups(pool), n, set.file + (set.view || "") + round); groups(); chips(); return of("sample");
    }
    function showGroup(g) { if (!of(g).length) return; group = g; reason = ""; $("search").value = ""; shown = PAGE; asChart(false); groups(); chips(); pick(visible()[0]); }

    /* ---------- report ---------- */
    const why = i => i.reasons.map(f => f.text).join(" "), slug = () => set.file.replace(/\.[^.]+$/, "") + (set.view ? `_FY${set.view}` : "");
    const table = (list, extra = []) => { const cols = [...extra, ...set.columns, ["result", result], ["anomaly_score", i => (i.score === null ? "" : +i.score.toFixed(2))], ["reasons", i => i.reasons.map(f => f.title).join("; ")], ["details", why], ["what_to_check", i => i.reasons.flatMap(f => f.steps).join(" ")]]; return (function* () { yield cols.map(c => c[0]); for (const i of list) yield cols.map(c => c[1](i)); })(); };
    const files = { flagged: () => save(`${slug()}_flagged.csv`, table(flagged())), rest: () => save(`${slug()}_unflagged.csv`, table(rest())), clean: () => { const gone = new Set(flagged().map(set.lineOf)); return save(`${slug()}_without_flagged.csv`, set.original(n => !gone.has(n))); }, sample: () => save(`${slug()}_sample.csv`, table(of("sample"), [["why_picked", i => sample.get(i)]])) };
    function countUp(all) {   // numbers run up to their value once
      if (calm()) return; const end = [...all].map(b => [b, b.textContent, +b.textContent.replace(/\D/g, "")]), from = performance.now(), last = () => end.forEach(([b, t]) => (b.textContent = t));
      const step = now => { const k = Math.min(1, (now - from) / 900); if (k === 1) return last(); end.forEach(([b, , n]) => (b.textContent = whole(Math.round(n * (1 - (1 - k) ** 3))))); requestAnimationFrame(step); }; requestAnimationFrame(step); setTimeout(last, 1200);
    }
    function drawTabs(f, r) {
      $("tabs").innerHTML = [["flagged", "Flagged", whole(f)], ["rest", "Unflagged", whole(r)], ["graphs", "Graphs", ""]].map(([k, t, n]) => `<button type="button" data-tab="${k}">${t}${n && ` <b>${n}</b>`}</button>`).join(""); showTab(tab);
    }
    function showTab(k) { tab = k; for (const b of $("tabs").children) b.setAttribute("aria-pressed", b.dataset.tab === k); for (const x of ["flagged", "rest", "graphs"]) $("tab-" + x).classList.toggle("off", x !== k); }
    function report() {
      if (!set) return; const f = flagged(), r = rest(), look = of("look").length, high = f.filter(i => i.high).length;
      $("report-title").innerHTML = headline(); $("report-sub").textContent = `${owner}${set.file}${set.scope ? `, ${set.scope()}` : ""}. Checked automatically on ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}.`; $("alerts").innerHTML = set.alerts.map(a => `<p>${esc(a)}</p>`).join("");
      $("outcome").innerHTML = `<p class="lead-text">${f.length ? `<b>${whole(high)}</b> ${high === 1 ? "is" : "are"} high risk and <b>${whole(f.length - high)}</b> ${f.length - high === 1 ? "is" : "are"} medium risk. ${set.subtitle(f)}` : "That does not prove everything is correct."} ${plural(r.length, "item was", "items were")} not flagged${look ? `, but <b>${whole(look)}</b> of them ${look === 1 ? "is" : "are"} worth a look` : ""}.</p>${keep("split", () => Graphs.split(set, items()))}`;
      const share = (f.length / items().length) * 100; $("report-ring").innerHTML = `<svg viewBox="0 0 100 100" role="img" aria-label="${share.toFixed(1)}% flagged"><circle cx="50" cy="50" r="41"/><circle class="part" cx="50" cy="50" r="41" pathLength="100" stroke-dasharray="${f.length ? Math.max(share, 1.5) : 0} 100"/></svg><p><b>${share && share < 10 ? share.toFixed(1) : Math.round(share)}%</b>flagged</p>`;
      if (fresh) { fresh = false; countUp($("outcome").querySelectorAll(".tally b")); }
      const card = (k, t, d) => `<button type="button" data-file="${k}">${icon("down")}<span><strong>${t}</strong>${d}</span></button>`;
      $("downloads").innerHTML = (f.length ? card("flagged", "Flagged report", `${plural(f.length, "row", "rows")} with reasons and checks`) : "") + (r.length ? card("rest", "Unflagged report", `${plural(r.length, "row", "rows")} with their result`) : "") + (f.length ? card("clean", "Your file without flagged rows", `${plural(r.length, "row", "rows")} in your own columns`) : "");
      drawTabs(f.length, r.length);
      const more = (k, n) => (n > rows[k] ? `<p class="soft">Showing ${whole(rows[k])} of ${whole(n)}. The download has all of them. <button class="link no-print" type="button" data-rows="${k}">Show more</button></p>` : "");
      $("flagged-list").innerHTML = f.length ? `<ol class="found cards">${f.slice(0, rows.flagged).map(i => `<li class="${i.high ? "high" : "medium"}"><div>${avatar(i)}<button class="link name-link" type="button" data-open="${esc(i.key)}">${esc(i.name)}</button><span class="soft">${esc(i.about)}</span>${pill(i)}</div>${meter(i)}<ul>${i.reasons.map(x => `<li><b>${x.title}.</b> ${hl(x.text)}</li>`).join("")}</ul><p class="soft"><b>Check first:</b> ${esc(i.reasons[0].steps[0])}</p></li>`).join("")}</ol>${more("flagged", f.length)}` : `<p class="soft">Nothing was flagged.</p>`;
      $("rest-list").innerHTML = r.length ? `<div class="scroll"><table><thead><tr><th>Name</th><th class="n">${set.kind === "companies" ? "Profit or loss" : "Amount"}</th><th>Result</th><th class="n">Anomaly score</th><th>Reason</th></tr></thead><tbody>${r.slice(0, rows.rest).map(i => `<tr><td><button class="link" type="button" data-open="${esc(i.key)}">${esc(i.name)}</button> <span class="soft">${set.kind === "companies" ? i.about : i.short}</span></td><td class="n">${i.amount ? (/^Loss/.test(i.short) ? "−" : "") + i.amount : "–"}</td><td>${pill(i)}</td><td class="n">${points(i)}</td><td>${i.reasons.length ? i.reasons.map(x => x.title).join(", ") : "Nothing unusual found"}</td></tr>`).join("")}</tbody></table></div>${more("rest", r.length)}` : `<p class="soft">Everything in the file was flagged.</p>`;
      document.querySelectorAll(".score-help").forEach(p => (p.textContent = set.scoreHelp));
      $("report-graphs").innerHTML = keep("report graphs", () => Graphs.overview(set, true));
      $("about").innerHTML = [...set.about(), "A flag is a reason to check. It does not prove fraud or an error, and some problems can be missed."].map(t => `<p>${esc(t)}</p>`).join("");
    }

    /* ---------- for the assistant ---------- */
    const talk = i => ({ id: i.key, name: i.name, about: i.about, risk: i.group === "flagged" ? (i.high ? "High" : "Medium") : "", flagged: i.group === "flagged", score: i.score === null ? "" : points(i), scoreOf: set.scoreOf, scoreHelp: set.scoreHelp, flags: i.reasons.map(f => ({ title: f.title, text: f.text, steps: f.steps })) });
    function context() {
      if (!set || ($("review").hidden && $("report").hidden)) return null; const f = flagged(), r = rest(), look = of("look"), withWhy = (i, w) => ({ ...talk(i), why: w });
      return { kind: set.kind, file: set.file, scope: set.scope ? set.scope() : set.file, checked: items().length, high: f.filter(i => i.high).length, items: keep("talk", () => f.map(talk)), selected: chosen && talk(chosen), find: q => set.find(q, chosen).map(talk),
        rest: { total: r.length, value: keep("value", () => set.restValue(r)), measure: set.measure, notes: [...(look.length ? [`${whole(look.length)} worth a look, because of a ${set.watchName}`] : []), ...set.restNotes(r), `${whole(r.length - look.length)} that look normal`], watch: look.slice(0, 20).map(i => withWhy(i, set.watchText(i))), watchCount: look.length, watchName: set.watchName, watchText: `**${set.noun(look.length)}** not flagged ${look.length === 1 ? "has" : "have"} a ${set.watchName}:`,
          over: (v, unit) => { const hits = set.over(r, v, unit); return { count: hits.length, top: largest(hits, 8, i => i.size).map(i => withWhy(i, set.overText(i))) }; }, sample: (ask, again) => ({ items: draws(ask, again).map(i => withWhy(i, sample.get(i))) }) },
        go: { normal: () => to("normal"), look: () => to("look"), sample: () => to("sample"), exportRest: files.rest, exportSample: files.sample } };
    }
    const to = g => { goTo("review"); showGroup(g); };

    /* ---------- controls ---------- */
    const on = (id, type, fn) => $(id).addEventListener(type, fn), refilter = () => { shown = PAGE; if (!visible().includes(chosen)) chosen = visible()[0] || null; chips(); list(); detail(); };
    on("groups", "click", e => { const b = e.target.closest("[data-group]"); if (b) showGroup(b.dataset.group); });
    on("chips", "click", e => { const b = e.target.closest("[data-reason]"); if (b) { reason = b.dataset.reason; refilter(); } });
    on("list", "click", e => { if (e.target.closest("[data-more]")) { shown += PAGE; return list(); } const b = e.target.closest("[data-key]"); if (b) pick(byKey(b.dataset.key), true); });
    let typing = 0; on("search", "input", () => { clearTimeout(typing); if (of(group).length < 20000) refilter(); else typing = setTimeout(refilter, 400); });   // a short wait when there is a lot to search
    document.querySelectorAll("select.view").forEach(s => s.addEventListener("change", () => year(s.value)));
    on("as-list", "click", () => asChart(false)); on("as-chart", "click", () => asChart(true));
    const step = d => { const v = visible(), n = v[v.indexOf(chosen) + d]; if (n) pick(n); }; on("prev", "click", () => step(-1)); on("next", "click", () => step(1)); on("back", "click", () => document.body.classList.remove("open-detail"));
    document.addEventListener("keydown", e => { if ($("review").hidden || e.target.closest("input,textarea,select,#bot") || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); step(e.key === "ArrowDown" ? 1 : -1); } });
    on("overview", "click", follow); on("report-graphs", "click", follow);
    on("report", "click", e => { const at = k => { const b = e.target.closest(`[data-${k}]`); return b && b.dataset[k]; }, o = at("open"); if (at("file")) { const b = e.target.closest("[data-file]"), t = b.querySelector("strong"), name = t.textContent; if (b.disabled) return; b.disabled = true; t.textContent = "Preparing…"; files[at("file")]().catch(() => alert("The file could not be prepared. If you moved or changed your original file, upload it again.")).finally(() => { b.disabled = false; t.textContent = name; }); } if (at("tab")) showTab(at("tab")); if (at("rows")) { rows[at("rows")] += 200; report(); } if (o) { goTo("review"); asChart(false); pick(byKey(o), true); } }); on("print", "click", () => print());
    Chart.wire($("chart"), () => find, i => `${i.name}, ${i.about}. ${i.reasons[0] ? i.reasons[0].title : "Nothing unusual"}`, i => pick(i, true)); new ResizeObserver(picture).observe($("chart")); addEventListener("themechange", () => { if (!$("picture").hidden && !$("review").hidden) picture(); });
    /* What the profile remembers about a file. */
    const summary = () => ({ kind: set.kind, scope: set.scope ? set.scope() : "", checked: items().length, flagged: flagged().length, high: flagged().filter(i => i.high).length, look: of("look").length });
    return { summary, owner: me => (owner = me.details.company ? `Prepared for ${me.details.company} by ${me.name}. ` : ""), open, draw: () => set && draw(), report, context, forAi: q => set.forAi(q, { chosen, sample }), ready: () => !!set };
  }
  root.ExpenseGuardReview = { create };
})(window);
