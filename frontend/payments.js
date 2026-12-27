/* Payments: turns an uploaded ledger into the items shown on the review screen. */
(function (root) {
  "use strict";
  const { esc, whole, plural, run, largest } = root.ExpenseGuardCommon, L = root.ExpenseGuardLedger, M = root.ExpenseGuardLearner, Chart = root.ExpenseGuardChart, G = root.ExpenseGuardGraphs;
  const words = v => " " + String(v || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";

  const NONE = Object.freeze([]), DOTS = 20000;
  /* What the screens need to know about one payment. Worked out only when asked, so that millions of them stay light. */
  class Item {
    constructor(t) { this.t = t; }
    get key() { return "p" + this.t.n; } get n() { return this.t.n; } get name() { return this.t.name; } get vendor() { return this.t.vendor; } get date() { return this.t.date; } get size() { return this.t.amount; } get text() { return this.t.note; } get ref() { return this.t.ref; } get score() { return this.t.anomaly; }
    get amount() { return L.inr(this.t.amount); } get short() { return this.t.date ? L.show(this.t.date) : this.t.row; } get about() { return `${this.amount}, ${this.short}`; }
    get meta() { const t = this.t; return [t.date && L.show(t.date), t.ref, t.mode, `${t.row} of your file`].filter(Boolean).join(" · "); }
    get note() { const t = this.t; return t.more && t.more !== t.name ? t.more : ""; }
    get high() { return this.t.risk === "High"; } get group() { const r = this.t.risk; return r === "High" || r === "Medium" ? "flagged" : r === "Low" ? "look" : "normal"; }
    get reasons() { return this.t.flags.length ? this.t.flags.map(f => ({ id: f.title, title: f.title, text: f.text, steps: [f.step], minor: f.points < 2, get graph() { return f.figures ? G.figures(f.figures, L.inr) : ""; } })) : NONE; }
    has(q) { return L.cleaned(this.t.vendor).includes(q) || L.clean(this.t.vendor + this.t.ref + this.t.note).includes(q); }
  }

  /* data: from readFrom() in ledger.js. source: the file, read again for the download of the user's own rows. */
  function create(file, data, found, source) {
    const enough = data.list.length >= M.MIN_ROWS; let model = null, items = [], total = 0, names = [];
    const money = v => (v >= 1e7 ? `₹${+(v / 1e7).toFixed(1)} cr` : v >= 1e5 ? `₹${+(v / 1e5).toFixed(1)} lakh` : L.inr(Math.round(v)));
    let bins = null, beside = { key: "", list: [] };
    function* build() {
      const sorted = yield* L.checking(data.list, { has: data.has, model }); items = new Array(sorted.length); total = 0; const seen = new Set();
      for (let i = 0; i < sorted.length; i++) { const t = sorted[i]; items[i] = new Item(t); total += t.amount; if (t.vendor) seen.add(t.vendor); if (!(i & 8191)) yield; }
      names = [...seen].filter(v => L.cleaned(v).length > 2); bins = spread(); beside = { key: "", list: [] };
    }
    /* How many payments fall in each range of amounts. */
    function spread() {
      const s = Float64Array.from(items, i => i.size).sort(), lo = Math.log(s[0]), hi = Math.log(s[s.length - 1]), n = 12; if (s.length < 8 || hi - lo < 0.1) return null;
      const at = v => Math.min(n - 1, Math.floor(((Math.log(v) - lo) / (hi - lo)) * n)), counts = Array(n).fill(0); for (const v of s) counts[at(v)]++; return { s, at, counts, edge: k => Math.exp(lo + ((hi - lo) * k) / n) };
    }
    const smaller = (s, v) => { let a = 0, b = s.length; while (a < b) { const m = (a + b) >> 1; if (s[m] < v) a = m + 1; else b = m; } return a; };
    function amongAll(i) {
      if (!bins) return ""; const { s, at, counts, edge } = bins, mine = at(i.size), top = Math.max(...counts), less = smaller(s, i.size), share = Math.floor((less / s.length) * 100);
      return `<h4 class="sub">Against every payment in the file</h4><div class="columns full" role="img" aria-label="${esc(i.amount)} is larger than ${share}% of the payments in the file">${counts.map((c, k) => `<span class="${k === mine ? "me" : ""}" style="height:${c ? Math.max(4, (c / top) * 100) : 0}%" data-tip="${money(edge(k))} to ${money(edge(k + 1))}: ${plural(c, "payment", "payments")}"></span>`).join("")}</div><p class="ends"><span>${money(s[0])}</span><span>${money(s[s.length - 1])}</span></p><p class="soft">${less ? `This payment is larger than <b>${share}%</b> of the payments.` : "This is the smallest amount in the file."} Its range is in blue, and taller bars mean more payments.</p>`;
    }
    /* Flagged money over time and by vendor. */
    function graphs(flagged) {
      const out = [], parts = p => [["high", p.high], ["medium", p.medium]], blank = () => ({ high: 0, medium: 0, count: 0, all: 0 }), put = (p, i) => { p[G.level(i)] += i.size; p.count++; };
      if (data.from) {
        const A = data.from, B = data.to, months = (B.getUTCFullYear() - A.getUTCFullYear()) * 12 + B.getUTCMonth() - A.getUTCMonth() + 1, yearly = months > 24, id = d => (yearly ? d.getUTCFullYear() : d.getUTCFullYear() * 12 + d.getUTCMonth()), cols = [], by = new Map(), ids = new Map();
        const period = d => { let k = ids.get(+d); if (k === undefined) { k = id(d); ids.set(+d, k); } if (!by.has(k)) by.set(k, blank()); return by.get(k); };
        for (const i of items) if (i.date) period(i.date).all += i.size; for (const i of flagged) if (i.date) put(period(i.date), i);
        for (let k = id(A); k <= id(B); k++) { const p = by.get(k) || blank(), sum = p.high + p.medium, name = yearly ? String(k) : new Date(Date.UTC(Math.floor(k / 12), k % 12, 1)).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }); cols.push({ name, parts: parts(p), text: money(sum), tip: `${name}: ${L.inr(Math.round(sum))} flagged in ${plural(p.count, "payment", "payments")}, out of ${L.inr(Math.round(p.all))} paid` }); }
        if (cols.length > 1) out.push(G.card(`Flagged amount by ${yearly ? "year" : "month"}`, G.legend(G.LEVELS) + G.columns(cols), "Point at a bar to see how much was paid in total."));
      }
      if (data.has.vendor) {
        const by = new Map(); for (const i of flagged) { const k = L.cleaned(i.vendor); if (!by.has(k)) by.set(k, { ...blank(), key: k, name: i.name, vendor: i.vendor }); put(by.get(k), i); } const all = [...by.values()].sort((a, b) => b.high + b.medium - a.high - a.medium);
        if (all.length > 1) out.push(G.card("Who the flagged money went to", G.legend(G.LEVELS) + G.bars(all.slice(0, 8).map(p => ({ name: p.name, go: p.key ? `data-g-find="${esc(p.vendor)}"` : 'data-g-reason="No vendor name" data-g-group="flagged"', parts: parts(p), text: money(p.high + p.medium), tip: `${p.name}: ${plural(p.count, "flagged payment", "flagged payments")}, ${L.inr(Math.round(p.high + p.medium))}. Click to see ${p.count === 1 ? "it" : "them"}.` }))), all.length > 8 ? `The 8 largest of ${whole(all.length)} are shown.` : ""));
      }
      return out;
    }
    /* This payment beside others to the same vendor. */
    const compare = i => { const v = sameVendor(i); return (v ? `<h4 class="sub">Against other payments to this vendor</h4>${v}` : "") + amongAll(i); };
    function sameVendor(i) {
      const key = L.cleaned(i.vendor); if (!key) return ""; if (beside.key !== key) beside = { key, list: items.filter(x => L.cleaned(x.vendor) === key).sort((a, b) => (a.date && b.date ? a.date - b.date : 0) || a.n - b.n) };
      const all = beside.list; if (all.length === 1) return `<p class="soft">This is the only payment to ${esc(i.vendor)} in the file.</p>`;
      const at = all.indexOf(i), from = Math.max(0, Math.min(at - 7, all.length - 14)), some = all.slice(from, from + 14), top = Math.max(...some.map(x => x.size)), s = Float64Array.from(all, x => x.size).sort(), h = s.length >> 1, mid = s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
      return `<div class="columns" role="img" aria-label="${esc(i.amount)} compared with ${whole(all.length - 1)} other payments to this vendor">${some.map(x => `<span class="${x === i ? "me" : ""}" style="height:${Math.max(6, (x.size / top) * 100)}%" data-tip="${esc(x.about)}"></span>`).join("")}</div><p class="soft">${all.length > 14 ? `14 of ${whole(all.length)} payments` : all.length === 2 ? "Both payments" : `All ${all.length} payments`} to ${esc(i.vendor)}, in date order. The usual amount is about <b>${L.inr(mid)}</b>. This one is in blue.</p>`;
    }
    const isFlagged = i => i.group === "flagged";
    function find(question, chosen) {
      const q = words(question); let hit = names.filter(v => q.includes(words(v)));
      if (!hit.length) { const bad = [...new Set(items.filter(isFlagged).map(t => t.vendor).filter(Boolean))]; for (const w of q.trim().split(" ")) if (w.length > 4 && hit.length < 2) { const f = bad.filter(v => words(v).includes(` ${w} `)); if (f.length === 1 && !hit.includes(f[0])) hit.push(f[0]); } }
      if (!hit.length) return []; hit = new Set(hit); const of = items.filter(t => hit.has(t.vendor)), bad = of.filter(isFlagged); return (bad.length ? bad : of.slice(0, 1)).sort((a, b) => (b === chosen) - (a === chosen)).slice(0, 8);
    }
    const codes = new Map();   // the same vendor keeps its code for the whole conversation
    function forAi(question, { chosen, sample }) {
      const flagged = items.filter(isFlagged), others = items.filter(i => !isFlagged(i)), big = largest(others, 10, i => i.size), picked = [...sample.keys()].slice(0, 25), asked = find(question, chosen);
      for (const i of [...flagged.slice(0, 40), ...asked, ...big, ...picked, chosen]) if (i && i.vendor && !codes.has(i.vendor)) codes.set(i.vendor, `Vendor ${codes.size + 1}`);
      const all = [...codes.keys()].sort((a, b) => b.length - a.length), any = all.length ? new RegExp(all.map(v => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi") : null, low = new Map(all.map(v => [v.toLowerCase(), codes.get(v)])), byCode = new Map([...codes].map(([v, c]) => [c, v]));
      const hide = s => (any ? String(s).replace(any, m => low.get(m.toLowerCase())) : String(s)), back = s => s.replace(/\bVendor \d+\b/g, m => byCode.get(m) || m);
      const row = i => ({ vendor: i.vendor ? codes.get(i.vendor) : "not recorded", amount_inr: i.size, date: i.date ? L.show(i.date) : "not recorded", row: i.n, description: hide(i.text).slice(0, 200), risk: i.group === "flagged" ? (i.high ? "High" : "Medium") : "not flagged", anomaly_score: i.score === null ? null : +i.score.toFixed(1), flags: i.reasons.map(f => ({ flag: f.title, detail: hide(f.text) })) });
      return { hide, back, results: { file_type: "payments", payments_checked: items.length, flagged: flagged.length, high_risk: flagged.filter(i => i.high).length, flagged_payments: flagged.slice(0, 40).map(row), selected_payment: chosen ? row(chosen) : null, payments_mentioned: asked.slice(0, 5).map(row), not_flagged: { count: others.length, total_inr: Math.round(others.reduce((s, i) => s + i.size, 0)), with_a_minor_point: others.reduce((n, i) => n + (i.group === "look"), 0), largest: big.map(row), sample_picked_by_user: picked.map(i => ({ ...row(i), why: sample.get(i) })) } } };
    }
    const sum = v => L.inr(Math.round(v === items ? total : v.reduce((s, i) => s + i.size, 0)));
    return {
      kind: "payments", file, noun: n => plural(n, "payment", "payments"), views: [], setView() {}, items: () => items, compare, graphs, figures: () => "", find, forAi,
      /* The first step, reading the file, is done by app.js. */
      steps: [[`Reading ${plural(data.list.length, "payment", "payments")}`], [enough ? "Learning what is normal in this file" : `Skipping unusual patterns, which need at least ${M.MIN_ROWS} payments`, async alive => { if (enough) model = await run(M.training(data.list, L.clean, null), alive); }], ["Checking for repeated, personal and cash payments", alive => run(build(), alive)], ["Sorting payments by risk"]],
      byKey: key => { const n = +key.slice(1); return items.find(i => i.t.n === n); },
      subtitle: f => `${sum(f)} of ${sum(items)} paid is in the flagged payments.`,
      hints: { flagged: "Check these first", look: "Minor points only", normal: "Nothing unusual found" }, watchName: "minor point", watchText: r => r.reasons.map(f => f.title).join(", "), restValue: v => sum(v), restNotes: () => [],
      over: (list, v) => list.filter(i => i.size > v), overText: () => "", measure: "amount", pool: list => list,
      sampleGroups: list => [{ why: "one of the largest", items: largest(list, 400, i => i.size), share: 0.3 }, { why: "has a minor point", items: list.filter(i => i.group === "look").slice(0, 400), share: 0.2 }],
      scoreOf: "the other payments in this file", get scoreHelp() { return model ? "The anomaly score runs from 0 to 100. A score of 95 means the payment is more unusual than 95% of the payments in this file. Some payments with a low score are still flagged, because they break an audit rule, such as an invoice paid twice." : `There is no anomaly score, because that needs at least ${M.MIN_ROWS} payments. These payments were checked with audit rules only.`; },
      picture: { help: data.has.date ? "Each dot is a payment, placed by date and amount. Click a dot to open it." : "Each dot is a payment, in file order. The higher it is, the larger the amount. Click a dot to open it.", items: () => { const f = items.filter(isFlagged), rest = items.length - f.length, every = Math.ceil(rest / DOTS); if (every < 2) return items; let k = 0; return items.filter(i => isFlagged(i) || !(k++ % every)); }, note: shown => (shown.length < items.length ? `Every flagged payment is shown, and ${whole(shown.length - items.filter(isFlagged).length)} of the others so that the chart stays readable.` : ""),
        x: i => (i.date ? +i.date : i.n), y: i => Math.log10(i.size), yTicks: Chart.logTicks(), xTicks: (a, b) => {
          if (!data.has.date) return [{ at: a, text: "First row" }, { at: b, text: "Last row" }];
          if (b - a < 75 * 864e5) return [0.02, 0.5, 0.98].map(k => a + (b - a) * k).map(v => ({ at: v, text: new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) }));
          const out = [], d = new Date(a); for (let i = 1; ; i++) { const at = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1); if (at > b) return out; out.push({ at, text: new Date(at).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }) }); } } },
      alerts: [...(data.unread.length ? [`${plural(data.unread.length, "row was", "rows were")} not checked because the date or amount could not be read: ${data.unread.length === 1 ? "row" : "rows"} ${data.unread.slice(0, 12).join(", ")}${data.unread.length > 12 ? " and others" : ""}.`] : []), ...(data.manyNames ? ["Almost every payment has a different name, so repeated payments to the same vendor may be missed."] : [])],
      about() {
        const missed = []; if (!data.has.date) missed.push("repeats close together and Sunday entries, because there are no dates"); if (!data.has.vendor) missed.push("anything that compares payments to the same person, because there are no names"); else if (!data.has.ref) missed.push("repeated invoice numbers, because there is no invoice column"); if (!model) missed.push(`unusual patterns, because that needs at least ${M.MIN_ROWS} payments`);
        return [`${plural(data.list.length, "payment", "payments")}${data.has.date ? `, dated ${L.show(data.from)} to ${L.show(data.to)}` : ""}.${data.incoming ? ` ${plural(data.incoming, "row was", "rows were")} left out as money received, a refund or zero.` : ""}`,
          `Columns used: ${Object.keys(L.FIELDS).filter(k => found.col[k] >= 0).map(k => found.heads[found.col[k]] || `Column ${found.col[k] + 1}`).join(", ")}. They were worked out automatically.`, ...(missed.length ? [`Not checked: ${missed.join("; ")}.`] : [])];
      },
      columns: [["row", i => i.n], ["date", i => (i.date ? L.show(i.date) : "")], ["paid_to", i => i.vendor], ["amount", i => i.size], ["invoice", i => i.ref], ["description", i => i.text]],
/* The user's own rows, without those that keep() refuses. Given in groups, because the file is read again. */
      original: keep => source.rows((r, n) => (n <= found.row ? n === found.row : keep(n + 1)) && r.some(c => c.trim())), lineOf: i => i.n,
    };
  }
  root.ExpenseGuardPayments = { create };
})(window);
