/* Company accounts: turns an uploaded file of yearly figures into the items shown on the review screen. */
(function (root) {
  "use strict";
  const { esc, whole, plural, run } = root.ExpenseGuardCommon, D = root.EXPENSEGUARD, { create: createEngine, fmt, has } = root.ExpenseGuardEngine, { audit, firstStep, materiality, rs } = root.ExpenseGuardRedFlags, G = root.ExpenseGuardGraphs;
  const AMOUNTS = { revenue_from_operations: "Revenue", total_income: "Total income", total_expenses: "Total expenses", exceptional_items: "One-off items", profit_before_tax: "Profit before tax", profit_for_year: "Profit after tax", cfo: "Cash from operations", cash_and_equivalents: "Cash", trade_receivables: "Owed by customers", inventories: "Inventory", total_assets: "Total assets", total_equity: "Owners' funds" };
  const PLAIN = { net_profit_margin: "Profit kept from each ₹1 of sales", cfo_to_profit: "Cash received for each ₹1 of profit", expense_to_income: "Spent out of each ₹1 of income", cash_to_assets: "Cash held out of each ₹1 of assets" };
  const COMMON = new Set("ACE CAMPUS DEN DOLLAR ETERNAL GATEWAY IDEA INTELLECT LANDMARK LT NH OIL PERSISTENT PRESTIGE PRUDENT RACE ROUTE SAIL SPECIALITY STAR TI".split(" "));   // symbols that are also everyday words count only in capitals
  const money = v => (has(v) ? v.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "–"), rupee = v => (has(v) ? (v < 0 ? "−₹" : "₹") + fmt(Math.abs(v)) : "not available");
  const engine = D ? createEngine(D) : null;

  function lineChart(points, title, range) {
    const p = points.filter(d => has(d.v)); if (p.length < 2) return "";
    const w = 460, h = 150, L0 = 60, end = w - 14, vals = p.map(d => d.v).concat(range); let a = Math.min(...vals), b = Math.max(...vals); const pad = (b - a) * 0.1 || 1; a -= pad; b += pad;
    const x0 = p[0].x, x1 = p[p.length - 1].x, X = v => L0 + ((v - x0) / (x1 - x0)) * (end - L0), Y = v => 10 + ((b - v) / (b - a)) * (h - 40), hi = Math.max(...p.map(d => d.v)), lo = Math.min(...p.map(d => d.v)), marks = Y(lo) - Y(hi) > 16 ? [hi, lo] : [hi];
    return `<svg viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(title)} by year"><rect x="${L0}" width="${end - L0}" y="${Y(range[1])}" height="${Math.max(Y(range[0]) - Y(range[1]), 1)}" fill="#e3e9fd"/>
      ${marks.map(v => `<line x1="${L0}" x2="${end}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e2e5ec"/><text x="${L0 - 8}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join("")}<polyline points="${p.map(d => X(d.x) + "," + Y(d.v)).join(" ")}" fill="none" stroke="#2447d8" stroke-width="2"/>
      ${p.map(d => { const out = d.v < range[0] || d.v > range[1], t = `FY${d.x}: ${rupee(d.v)}${out ? ", outside the usual range" : ""}`; return `<circle cx="${X(d.x)}" cy="${Y(d.v)}" r="4.5" fill="${out ? "#d92d3a" : "#2447d8"}" stroke="#fff" stroke-width="2"/><circle cx="${X(d.x)}" cy="${Y(d.v)}" r="13" fill="transparent" tabindex="0" role="img" aria-label="${t}" data-tip="${t}"/>`; }).join("")}
      <text x="${L0}" y="${h - 4}">FY${x0}</text><text x="${end}" y="${h - 4}" text-anchor="end">FY${x1}</text></svg>`;
  }

  /* Reads only the columns that are used, so that large files fit in memory. */
  async function load(source, layout, progress) {
    const used = [...new Set(Object.values(layout.col).filter(j => j >= 0))], col = Object.fromEntries(Object.entries(layout.col).map(([k, j]) => [k, used.indexOf(j)])), copy = root.ExpenseGuardSheet.copy, rows = [];
    await source.each((r, i) => rows.push(i <= layout.row ? [] : used.map(j => copy(String(r[j] ?? "")))), progress); return root.ExpenseGuardStatements.read(rows, { row: layout.row, col }, D.reviewYear);
  }
  /* got: from load(). source: the file, read again for the download of the user's own rows. */
  function create(file, got, layout, source) {
    if (!engine) throw new Error("data.js is missing, so company accounts cannot be checked. Run ExpenseGuard_Model.ipynb and place the file in this folder.");
    let all = [], view = "", years = [];
    const wrap = r => {
      const ex = r.selected ? engine.explain(r) : null, serious = !r.selected && r.flags.some(f => f.weight >= 80), blank = !has(r.score), pat = has(r.amounts.profit_for_year) ? r.amounts.profit_for_year : r.amounts.profit_before_tax, early = has(r.amounts.profit_for_year) ? "" : " before tax";
      const reasons = r.selected && !r.flags.length ? [{ id: "ratio", title: "Unusual ratios", text: ex.reasons.join(" "), steps: ex.checks }] : r.flags.map(f => ({ id: f.id, title: f.title, text: f.text, steps: f.steps, weight: f.weight, get graph() { return f.figures ? G.figures(f.figures, rs) : ""; } }));
      const group = r.selected ? "flagged" : serious || blank ? "look" : "normal"; if (blank && !reasons.length) reasons.push({ id: "blank", title: "No usable figures", text: "The file has no usable figures for this company, so it could not be checked.", steps: ["Get the annual report and review it by hand."] });
      const [step, why] = firstStep(r, r.flags);
      return { key: `company:${r.symbol}|${r.year}`, n: r.n, name: r.symbol, year: r.year, about: `FY${r.year}`, short: has(pat) ? (pat < 0 ? "Loss" : "Profit") + early : "", amount: has(pat) ? `₹${money(Math.abs(pat))} cr` : "", size: r.amounts.revenue_from_operations || 0, meta: `FY${r.year} accounts, standalone`, note: "", has: q => r.symbol.toLowerCase().includes(q), group, high: r.priority === "High", score: has(r.score) ? r.score : null, reasons, start: group !== "normal" && !blank ? [step, why] : null, r };
    };
    const items = () => (view ? all.filter(i => i.year === +view) : all);
    const scored = list => list.filter(i => has(i.r.score)).sort((a, b) => b.r.raw - a.r.raw);
    function gauge(r, f, k) {
      const v = r.ratios[f], lo = D.ranges.low[k], hi = D.ranges.high[k], pad = (hi - lo) * 0.7, a = lo - pad, b = hi + pad, at = x => Math.max(0, Math.min(100, ((x - a) / (b - a)) * 100)), out = has(v) && (v < lo || v > hi), word = !has(v) ? "Not in the file" : v < lo ? "Unusually low" : v > hi ? "Unusually high" : "Usual";
      return `<div class="gauge ${out ? "out" : ""}" tabindex="0" data-tip="${D.labels[f]}. Most companies: ${rupee(lo)} to ${rupee(hi)}. Typical: ${rupee(D.ranges.median[k])}."><p><span>${PLAIN[f]}</span><b>${has(v) ? rupee(v) : ""}</b></p><div class="track"><i style="left:${at(lo)}%;width:${at(hi) - at(lo)}%"></i>${has(v) ? `<em style="left:${at(v)}%"></em>` : ""}</div><small>${word}</small></div>`;
    }
    const compare = i => `<div class="gauges">${D.features.map((f, k) => gauge(i.r, f, k)).join("")}</div><p class="soft">The shaded part is where most companies are. Point at a bar for details.</p>`;
    /* Which figures are unusual for each flagged company, and flags over the years. */
    const HEAD = { net_profit_margin: "Profit from ₹1 of sales", cfo_to_profit: "Cash from ₹1 of profit", expense_to_income: "Spent from ₹1 of income", cash_to_assets: "Cash in ₹1 of assets" };
    function graphs(flagged) {
      const cell = (i, f, k) => { const v = i.r.ratios[f], lo = D.ranges.low[k], hi = D.ranges.high[k], c = !has(v) ? "none" : v < lo ? "low" : v > hi ? "over" : "", word = { none: "not in the file", low: "unusually low", over: "unusually high", "": "usual" }[c]; return `<td class="${c}" data-tip="${esc(i.name)}: ${PLAIN[f].toLowerCase()} is ${has(v) ? `${rupee(v)}, ${word}` : word}. Most companies: ${rupee(lo)} to ${rupee(hi)}.">${has(v) ? rupee(v) : "–"}</td>`; };
      const show = flagged.slice(0, 40), out = [G.card("Which figures are unusual", `<p class="key"><span class="k-low">Unusually low</span><span class="k-over">Unusually high</span><span class="k-usual">Usual</span></p><div class="scroll"><table class="heat"><thead><tr><th>Company</th>${D.features.map(f => `<th>${HEAD[f]}</th>`).join("")}</tr></thead><tbody>${show.map(i => `<tr><th><button class="link" type="button" data-g-key="${esc(i.key)}">${esc(i.name)}</button>${view ? "" : ` <small>${i.about}</small>`}</th>${D.features.map((f, k) => cell(i, f, k)).join("")}</tr>`).join("")}</tbody></table></div>`, `Click a company to open it.${flagged.length > 40 ? " The first 40 are shown." : ""}`, true)];
      if (years.length > 1) { const cols = [...years].reverse().map(y => { const now = all.filter(i => i.year === y), bad = now.filter(i => i.group === "flagged"), high = bad.filter(i => i.high).length; return { name: `FY${String(y).slice(2)}`, parts: [["high", high], ["medium", bad.length - high]], text: whole(bad.length), short: true, go: `data-g-year="${y}"`, tip: `FY${y}: ${whole(bad.length)} flagged out of ${plural(now.length, "company", "companies")}` }; }); out.push(G.card("Flagged companies by year", G.legend(G.LEVELS) + G.columns(cols), "The number of companies in the file differs by year, so point at a bar to see how many were checked. Click a bar to open that year.")); }
      return out;
    }
    function figures(i) {
      const r = i.r, p = r.prev, mat = materiality(r), lines = Object.keys(AMOUNTS).filter(c => has(r.amounts[c]) || (p && has(p[c]))), past = all.filter(x => x.name === i.name).map(x => x.r).sort((a, b) => a.year - b.year);
      const charts = D.features.map((f, k) => { const c = lineChart(past.map(x => ({ x: x.year, v: x.ratios[f] })), D.labels[f], [D.ranges.low[k], D.ranges.high[k]]); return c && `<div><strong>${PLAIN[f]}</strong>${c}</div>`; }).join("");
      return `${lines.length ? `<details class="more"><summary>Key figures</summary>${mat ? `<p class="soft">Suggested materiality: <b>${mat[0]}</b> (${mat[1]}). Adjust it to your judgement.</p>` : ""}<div class="scroll"><table><thead><tr><th>₹ crore</th><th class="n">FY${r.year}</th>${p ? `<th class="n">FY${r.year - 1}</th><th class="n">Change</th>` : ""}</tr></thead><tbody>${lines.map(c => { const a = r.amounts[c], b = p && p[c], ch = has(a) && has(b) && b > 0 ? (a - b) / b : null; return `<tr><td>${AMOUNTS[c]}</td><td class="n">${money(a)}</td>${p ? `<td class="n">${money(b)}</td><td class="n">${has(ch) ? (ch >= 0 ? "+" : "−") + Math.abs(ch * 100).toFixed(0) + "%" : "–"}</td>` : ""}</tr>`; }).join("")}</tbody></table></div></details>` : ""}
        ${charts ? `<details class="more"><summary>Past years</summary><p class="soft">Shaded area: usual range. Red points: outside it.</p><div class="trends">${charts}</div></details>` : ""}${r.sector === "bank" ? `<p class="soft">Some bank amounts in this kind of data are mis-scaled, so confirm them first.</p>` : ""}`;
    }
    function find(question) {
      const w = question.replace(/[^\p{L}\p{N}&\s-]/gu, " ").split(/\s+/).filter(Boolean), found = [], now = items(), latest = s => now.find(i => i.name === s) || all.filter(i => i.name === s).sort((a, b) => b.year - a.year)[0];
      for (let i = 0; i < w.length; i++) for (let n = Math.min(3, w.length - i); n > 0; n--) { const part = w.slice(i, i + n), s = part.join("").toUpperCase(); if (n === 1 && COMMON.has(s) && part[0] !== s) continue; const r = s.length > 1 && latest(s); if (r) { if (!found.includes(r)) found.push(r); i += n - 1; break; } }
      return found.slice(0, 5);
    }
    function forAi(question, { chosen, sample }) {
      const now = items(), flagged = now.filter(i => i.group === "flagged"), num = v => +v.toPrecision(6), figs = a => Object.fromEntries(Object.entries(a).filter(([, v]) => has(v)).map(([k, v]) => [k, num(v)]));
      const row = full => i => ({ company: i.name, year: i.about, sector: i.r.sector, risk: i.group === "flagged" ? (i.high ? "High" : "Medium") : "not flagged", anomaly_score: i.score === null ? null : +i.score.toFixed(1), flags: i.reasons.map(f => ({ flag: f.title, detail: f.text })), ...(full ? { figures_inr_crore: figs(i.r.amounts), last_year_inr_crore: i.r.prev ? figs(i.r.prev) : null } : {}) });
      return { hide: String, back: s => s, results: { file_type: "yearly company accounts", year: view ? `FY${view}` : "all years", companies_checked: now.length, flagged: flagged.length, high_risk: flagged.filter(i => i.high).length, flagged_companies: flagged.slice(0, 40).map(row(false)), selected_company: chosen ? row(true)(chosen) : null, companies_mentioned: find(question).map(row(true)), not_flagged: { count: now.length - flagged.length, worth_a_look: now.filter(i => i.group === "look").slice(0, 15).map(row(false)), sample_picked_by_user: now.filter(i => sample.has(i)).slice(0, 25).map(i => ({ ...row(false)(i), why: sample.get(i) })) } } };
    }
    return {
      kind: "companies", file, noun: n => (view ? plural(n, "company", "companies") : plural(n, "company account", "company accounts")), items, compare, graphs, figures, find, forAi,
      steps: [[`Reading ${plural(got.statements.length, "company account", "company accounts")}`], ["Comparing each company with the others", async alive => { all = await run((function* () { const rows = yield* engine.screening(got.statements), out = []; for (const r of rows) { out.push(wrap({ ...r, flags: audit(r) })); if (!(out.length & 127)) yield; } return out; })(), alive); years = [...new Set(all.map(i => i.year))].sort((a, b) => b - a); view = String(years[0]); }], ["Looking for figures that do not fit"], ["Sorting companies by risk"]],
      get views() { return years.length > 1 ? [...years.map(y => [String(y), `FY${y}`]), ["", "All years"]] : []; }, get view() { return view; }, setView(v) { view = v; }, scope: () => (view ? `FY${view}` : "all years"),
      subtitle: () => "", hints: { flagged: "Check these first", look: "Warning signs or missing figures", normal: "Nothing unusual found" }, watchName: "warning sign", watchText: i => i.reasons[0].text, restValue: () => "", restNotes: list => { const b = list.filter(i => !has(i.r.score)).length; return b ? [`${whole(b)} of them have no usable figures, so check their annual reports by hand`] : []; },
      over: (list, v, unit) => { const crore = unit && v >= 1e5 ? v / 1e7 : v; return list.filter(i => i.size > crore); }, overText: i => `revenue ₹${money(i.size)} crore`, measure: "revenue (in ₹ crore)", pool: list => list.filter(i => has(i.r.score)),
      sampleGroups: list => [{ why: "has a serious warning sign", items: list.filter(i => i.group === "look").sort((a, b) => (b.reasons[0].weight || 0) - (a.reasons[0].weight || 0)), share: 0.3 }, { why: "closest to being flagged", items: scored(list), share: 0.2 }, { why: "one of the largest", items: [...list].sort((a, b) => b.size - a.size), share: 0.2 }],
      scoreOf: "past company accounts", flagLine: D.pastScores.filter(s => s < D.threshold - 1e-9).length / D.pastScores.length * 100, scoreHelp: "The anomaly score runs from 0 to 100. A score of 99 means the figures are more unusual than those of 99% of the past company accounts used for comparison.",
      picture: { help: "Each dot is a company. The higher it is, the more unusual its figures. Click a dot to open it.", items: () => items().filter(i => has(i.r.score) && i.size > 0), note: shown => { const h = items().length - shown.length, m = items().filter(i => i.group === "flagged" && !shown.includes(i)).length; return h ? `${plural(h, "company", "companies")} without revenue or usable figures ${h === 1 ? "is" : "are"} not on the chart${m ? `, and ${m} of them ${m === 1 ? "is" : "are"} flagged` : ""}.` : ""; },
        x: i => Math.log10(i.size), y: i => i.r.raw, line: D.threshold, yTicks: (a, b) => [{ at: b - (b - a) * 0.05, text: "Very unusual", grid: false }, { at: D.threshold, text: "Flagged above", grid: false }, { at: a + (b - a) * 0.05, text: "Usual", grid: false }], xTicks: (a, b) => { const out = []; for (let p = Math.ceil(a); p <= b; p++) { const v = +(10 ** p).toPrecision(1); out.push({ at: p, text: `₹${v >= 1 ? whole(v) : v} cr` }); } return out; } },
      alerts: got.alerts,
      about() { const f = all.filter(i => i.group === "flagged").length; return [`${plural(got.total, "row", "rows")} in the file. ${plural(all.length, "company account was", "company accounts were")} checked${years.length > 1 ? ` across ${years.length} years, and ${whole(f)} ${f === 1 ? "was" : "were"} flagged in total. Use the Year box at the top to see other years` : ""}.`, ...got.left]; },
      columns: [["company", i => i.name], ["year", i => i.year], ...D.features.map(f => [f, i => i.r.ratios[f]])],
      original: (keep, now = new Set(items().map(i => i.n))) => source.rows((r, n) => n === layout.row || (now.has(n + 1) && keep(n + 1))), lineOf: i => i.n,
    };
  }
  root.ExpenseGuardAccounts = { create, load };
})(window);
