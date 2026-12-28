/* Dot chart used on both pages: every item is a dot, flagged ones in red or orange. */
(function (root) {
  "use strict";
  const COLOUR = { high: "#d92d3a", medium: "#f2b600" };
  /* spec: {items, x, y, level, xTicks(w), yTicks, line: a y value to draw dashed, chosen}. Returns a function that finds the item near a pointer event. */
  function draw(canvas, spec) {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !spec.items.length) return () => null; const look = getComputedStyle(document.documentElement), tone = name => look.getPropertyValue(name).trim();   // light or dark
    const ratio = devicePixelRatio || 1; canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); const g = canvas.getContext("2d"); g.scale(ratio, ratio); g.font = "13px system-ui, sans-serif";
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; const at = spec.items.map(t => [spec.x(t), spec.y(t), t]); for (const [x, y] of at) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const px = (x1 - x0) * 0.02 || 1, py = (y1 - y0) * 0.06 || 1; x0 -= px; x1 += px; y0 -= py; y1 += py;
    const ticks = spec.yTicks(y0, y1), left = Math.ceil(Math.max(0, ...ticks.map(t => g.measureText(t.text).width))) + 14, right = w - 8, top = 8, base = h - 30, X = v => left + ((v - x0) / (x1 - x0)) * (right - left), Y = v => base - ((v - y0) / (y1 - y0)) * (base - top);
    g.textBaseline = "middle"; g.textAlign = "right"; g.lineWidth = 1;
    for (const t of ticks) { if (t.grid !== false) { g.strokeStyle = tone("--grid"); g.beginPath(); g.moveTo(left, Y(t.at)); g.lineTo(right, Y(t.at)); g.stroke(); } g.fillStyle = tone("--soft"); g.fillText(t.text, left - 10, Math.max(top + 7, Math.min(base - 7, Y(t.at)))); }
    g.textBaseline = "alphabetic"; g.fillStyle = tone("--soft"); const cols = spec.xTicks(x0, x1), every = Math.max(1, Math.ceil(cols.length / Math.max(2, Math.floor((right - left) / 90))));
    cols.forEach((t, i) => { if (i % every) return; const x = X(t.at), half = g.measureText(t.text).width / 2; g.textAlign = "center"; g.fillText(t.text, Math.max(left + half, Math.min(right - half, x)), h - 9); });
    if (spec.line !== undefined && spec.line > y0 && spec.line < y1) { g.strokeStyle = "#7c8bd9"; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(left, Y(spec.line)); g.lineTo(right, Y(spec.line)); g.stroke(); g.setLineDash([]); }
    const many = at.length > 3000, flagged = at.filter(p => spec.level(p[2]) !== "other").length, size = flagged > 400 ? 4 : 6.5, points = [];
    const dot = ([x, y, t], r, fill) => { const a = X(x), b = Y(y); g.beginPath(); g.arc(a, b, r, 0, 7); g.fillStyle = fill; g.fill(); if (r > 4) { g.strokeStyle = tone("--card"); g.lineWidth = 1.5; g.stroke(); } points.push([a, b, t]); };
    g.globalAlpha = many ? 0.35 : 0.8; at.forEach(p => { if (spec.level(p[2]) === "other") dot(p, many ? 2 : 3.5, tone("--dot")); }); g.globalAlpha = 1;
    for (const level of ["medium", "high"]) at.forEach(p => { if (spec.level(p[2]) === level) dot(p, size, COLOUR[level]); });
    const c = spec.chosen && at.find(p => p[2] === spec.chosen); if (c) { g.beginPath(); g.arc(X(c[0]), Y(c[1]), 11, 0, 7); g.strokeStyle = tone("--ink"); g.lineWidth = 2; g.stroke(); }
    return e => {   // flagged dots win when dots overlap
      const b = canvas.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top; let best = null, low = Infinity, hot = false;
      for (const [a, c2, t] of points) { const d = (a - mx) ** 2 + (c2 - my) ** 2; if (d > 196) continue; const f = spec.level(t) !== "other"; if ((f && !hot) || (f === hot && d < low)) { best = t; low = d; hot = f; } }
      return best;
    };
  }
  /* Connects pointer events: tip(item) gives the hover text, pick(item) runs on click. */
  function wire(canvas, find, tip, pick) {
    const box = document.getElementById("tip");
    canvas.addEventListener("click", e => { const t = find()(e); if (t) pick(t); });
    canvas.addEventListener("pointerleave", () => (box.hidden = true));
    canvas.addEventListener("pointermove", e => { const t = find()(e); canvas.style.cursor = t ? "pointer" : "default"; box.hidden = !t; if (!t) return; box.textContent = tip(t); box.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - box.offsetWidth - 8)) + "px"; box.style.top = Math.max(8, e.clientY - box.offsetHeight - 12) + "px"; });
  }
  const money = v => (v >= 1e7 ? `₹${+(v / 1e7).toFixed(1)} crore` : v >= 1e5 ? `₹${+(v / 1e5).toFixed(1)} lakh` : "₹" + v.toLocaleString("en-IN"));
  /* Ticks for a log10 axis. */
  const logTicks = (name = money) => (a, b) => { const out = []; for (let p = Math.floor(a); p <= b; p++) for (const m of b - a < 1.6 ? [1, 2, 5] : [1]) { const v = Math.log10(m) + p; if (v >= a && v <= b) out.push({ at: v, text: name(m * 10 ** p) }); } return out; };
  root.ExpenseGuardChart = { draw, wire, logTicks };
})(typeof window !== "undefined" ? window : globalThis);
