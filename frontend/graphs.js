/* Graphs for the review page and the report. Everything is drawn from the uploaded file with plain HTML, so it can be clicked, read aloud and printed. */
(function (root) {
  "use strict";
  const { esc, whole, plural } = root.ExpenseGuardCommon;
  const LEVELS = [["high", "High risk"], ["medium", "Medium risk"]];
  const legend = list => `<p class="key">${list.map(([c, t]) => `<span class="k-${c}">${t}</span>`).join("")}</p>`;
  const card = (title, body, note, wide) => `<section class="graph${wide ? " wide" : ""}"><h3>${title}</h3>${body}${note ? `<p class="soft">${note}</p>` : ""}</section>`;
  const level = i => (i.group === "flagged" ? (i.high ? "high" : "medium") : i.group);

  /* A few figures side by side, for one reason. rows: [[name, value]], the one to notice comes last. */
  function figures(rows, show) {
    const v = rows.map(r => r[1]), lo = Math.min(0, ...v), hi = Math.max(0, ...v), span = hi - lo || 1, zero = (-lo / span) * 100;
    return `<div class="figs">${rows.map(([name, n], k) => `<span>${esc(name)}</span><div class="fig"><i class="${n < 0 ? "minus" : k === rows.length - 1 ? "main" : ""}" style="left:${n < 0 ? ((n - lo) / span) * 100 : zero}%;width:${Math.max((Math.abs(n) / span) * 100, 0.6)}%"></i>${lo < 0 ? `<b style="left:${zero}%"></b>` : ""}</div><strong>${show(n)}</strong>`).join("")}</div>`;
  }

  /* Horizontal bars. rows: [{name, go, parts: [[level, size]], text, tip}] */
  function bars(rows) {
    const top = Math.max(...rows.map(r => r.parts.reduce((s, p) => s + p[1], 0))) || 1;
    return `<div class="hbars">${rows.map(r => `<button type="button" ${r.go} data-tip="${esc(r.tip)}"><span>${esc(r.name)}</span><b>${r.text}</b><i>${r.parts.map(([c, n]) => (n ? `<u class="${c}" style="width:${(n / top) * 100}%"></u>` : "")).join("")}</i></button>`).join("")}</div>`;
  }
  /* Upright bars over time. cols: [{name, parts, text, tip, go}] */
  function columns(cols) {
    const sum = c => c.parts.reduce((s, p) => s + p[1], 0), top = Math.max(...cols.map(sum)) || 1, every = Math.ceil(cols.length / 9), best = cols.reduce((a, c) => (sum(c) > sum(a) ? c : a), cols[0]);
    return `<div class="vbars">${cols.map((c, k) => `<${c.go ? "button type='button'" : "div tabindex='0' role='img'"} ${c.go || ""} class="vbar" aria-label="${esc(c.tip)}" data-tip="${esc(c.tip)}"><b>${sum(c) && (cols.length <= 7 || c === best || c.short) ? c.text : ""}</b><i>${c.parts.map(([l, n]) => (n ? `<u class="${l}" style="height:${(n / top) * 100}%"></u>` : "")).reverse().join("")}</i><span>${(cols.length - 1 - k) % every ? "" : c.name}</span></${c.go ? "button" : "div"}>`).join("")}</div>`;
  }

  /* ---------- the whole file ---------- */
  const ORDER = { high: 0, medium: 1, look: 2, normal: 3 };
  function split(set, items) {
    const parts = [["high", "High risk"], ["medium", "Medium risk"], ["look", "Worth a look"], ["normal", "Looks normal"]].map(([c, t]) => [c, t, 0]); for (const i of items) parts[ORDER[level(i)]][2]++;
    return `<div class="stack" role="img" aria-label="${parts.map(p => `${p[1]}: ${p[2]}`).join(", ")}">${parts.map(([c, t, n]) => (n ? `<i class="${c}" style="flex:${n}" data-tip="${t}: ${set.noun(n)}, ${((n / items.length) * 100).toFixed(1)}%"></i>` : "")).join("")}</div><ul class="tally">${parts.map(([c, t, n]) => `<li class="${c}"><b>${whole(n)}</b>${t}</li>`).join("")}</ul>`;
  }
  function reasons(set, list, group, title) {
    const n = new Map(); list.forEach(i => i.reasons.forEach(f => { const e = n.get(f.id) || { id: f.id, title: f.title, high: 0, medium: 0, look: 0 }; e[level(i)]++; n.set(f.id, e); }));
    const total = e => e.high + e.medium + e.look, all = [...n.values()].sort((a, b) => total(b) - total(a)); if (!all.length) return "";
    return card(title, (group === "flagged" ? legend(LEVELS) : "") + bars(all.slice(0, 8).map(e => ({ name: e.title, go: `data-g-reason="${esc(e.id)}" data-g-group="${group}"`, parts: [["high", e.high], ["medium", e.medium], ["look", e.look]], text: whole(total(e)), tip: `${e.title}: ${set.noun(total(e))}. Click to see ${total(e) === 1 ? "it" : "them"}.` }))),
      `One item can have several reasons.${all.length > 8 ? ` The ${all.length - 8} rarest reasons are not shown.` : ""}`);
  }

  root.ExpenseGuardGraphs = {
    split, figures, bars, columns, card, legend, level, LEVELS,
    overview(set, inReport) { const all = set.items(), of = g => all.filter(i => i.group === g), f = of("flagged"); return [inReport ? "" : card("What was found", split(set, all)), reasons(set, f, "flagged", "Why items were flagged"), ...(f.length ? set.graphs(f) : []), reasons(set, of("look"), "look", "Why others are worth a look")].filter(Boolean).join(""); },
  };
})(window);
