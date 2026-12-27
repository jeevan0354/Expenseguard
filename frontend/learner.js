/* Learns what normal looks like in the user's own ledger, in the browser.
   Same pipeline as ExpenseGuard_Model.ipynb: fill gaps, standard scaling, PCA (3), robust scaling, One-Class SVM (RBF),
   with gamma and nu tuned on planted anomalies. */
(function (root) {
  "use strict";
  const DAY = 864e5, MIN_ROWS = 50, MAX_ROWS = 1200, GAMMAS = [0.03, 0.1, 0.3, 1], NUS = [0.01, 0.02, 0.05], RATE = 0.02;
  const sorted = v => Float64Array.from(v).sort(), quant = (s, q) => { const p = (s.length - 1) * q, i = Math.floor(p); return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (p - i); };
  const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
  function random(seed) { let s = seed; return () => ((s = (s * 48271) % 2147483647) / 2147483647); }

  /* Five facts about each payment, kept in compact arrays. x(i): the facts, null when not known. info(i): what the reasons need. */
  function* finding(list, clean) {
    const total = list.length, groups = new Map(), F = new Float64Array(total * 5), mids = new Float64Array(total), counts = new Int32Array(total), gaps = new Float64Array(total), sameDay = new Int32Array(total), known = new Map(); let step = 0;
    const key = v => { let k = known.get(v); if (k === undefined) { k = clean(v); if (known.size < 1e5) known.set(v, k); } return k; };
    for (let i = 0; i < total; i++) { const k = key(list[i].vendor) || "?" + i, g = groups.get(k); if (g) g.push(i); else groups.set(k, [i]); if (!(++step & 8191)) yield; }
    for (const [name, g] of groups) {
      if (g.length > 1) g.sort((a, b) => (list[a].date && list[b].date ? list[a].date - list[b].date : 0) || list[a].n - list[b].n);
      const mid = quant(Float64Array.from(g, i => list[i].amount).sort(), 0.5), perDay = new Map(), named = name[0] !== "?"; for (const i of g) { const d = +list[i].date; if (d) perDay.set(d, (perDay.get(d) || 0) + 1); }
      for (let k = 0; k < g.length; k++) {
        const i = g[k], t = list[i], gap = k && t.date ? (t.date - list[g[k - 1]].date) / DAY : NaN, day = perDay.get(+t.date) || 1;
        F[i * 5] = Math.log(t.amount); F[i * 5 + 1] = g.length >= 3 ? Math.log(t.amount / mid) : 0; F[i * 5 + 2] = named ? -Math.log(g.length / total) : NaN; F[i * 5 + 3] = Math.log1p(gap); F[i * 5 + 4] = Math.log(day);
        mids[i] = mid; counts[i] = g.length; gaps[i] = gap; sameDay[i] = day; if (!(++step & 8191)) yield;
      }
    }
    const v = n => (Number.isNaN(n) ? null : n);
    return { x: i => [v(F[i * 5]), v(F[i * 5 + 1]), v(F[i * 5 + 2]), v(F[i * 5 + 3]), v(F[i * 5 + 4])], info: i => ({ mid: mids[i], count: counts[i], gap: v(gaps[i]), day: sameDay[i] }) };
  }
  function features(list, clean) { const f = root.ExpenseGuardCommon.finish(finding(list, clean)); return { X: list.map((_, i) => f.x(i)), info: list.map((_, i) => f.info(i)) }; }

  /* Eigenvectors of a small symmetric matrix by Jacobi rotation, largest first. */
  function eigen(A) {
    const n = A.length, a = A.map(r => r.slice()), v = a.map((_, i) => a.map((_, j) => +(i === j)));
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2; if (off < 1e-20) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(a[p][q]) < 1e-15) continue;
        const h = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (h >= 0 ? 1 : -1) / (Math.abs(h) + Math.sqrt(h * h + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
        for (let k = 0; k < n; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
        for (let k = 0; k < n; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; } }
    }
    return a.map((r, i) => ({ value: r[i], vector: v.map(row => row[i]) })).sort((x, y) => y.value - x.value);
  }

  function fitScaler(X) {
    const d = X[0].length, cols = [...Array(d).keys()], col = j => X.map(r => r[j]).filter(v => v !== null);
    const fill = cols.map(j => { const c = col(j); return c.length ? quant(sorted(c), 0.5) : 0; }), F = X.map(r => r.map((v, j) => (v === null ? fill[j] : v)));
    const mu = cols.map(j => mean(F.map(r => r[j]))), sd = cols.map(j => Math.sqrt(mean(F.map(r => (r[j] - mu[j]) ** 2))) || 1);
    const Z = F.map(r => r.map((v, j) => (v - mu[j]) / sd[j])), C = cols.map(i => cols.map(j => mean(Z.map(r => r[i] * r[j]))));
    const e = eigen(C), axes = e.slice(0, 3).map(x => x.vector), P = Z.map(r => axes.map(a => a.reduce((s, w, j) => s + w * r[j], 0)));
    const ctr = [], iqr = []; axes.forEach((_, k) => { const s = sorted(P.map(r => r[k])); ctr.push(quant(s, 0.5)); iqr.push(quant(s, 0.75) - quant(s, 0.25) || 1); });
    const total = e.reduce((s, x) => s + x.value, 0);
    return { fill, kept: e.slice(0, 3).reduce((s, x) => s + x.value, 0) / (total || 1), map: r => axes.map((a, k) => (a.reduce((s, w, j) => s + w * (((r[j] === null ? fill[j] : r[j]) - mu[j]) / sd[j]), 0) - ctr[k]) / iqr[k]) };
  }

  const kernel = (a, b, g) => { let d = 0; for (let k = 0; k < a.length; k++) d += (a[k] - b[k]) ** 2; return Math.exp(-g * d); };
  /* One-Class SVM dual by sequential minimal optimisation: min ½aᵀKa, 0 ≤ a ≤ 1, Σa = νn (the form scikit-learn uses). */
  function trainSvm(X, gamma, nu) {
    const n = X.length, K = Array.from({ length: n }, () => new Float32Array(n));
    for (let i = 0; i < n; i++) { K[i][i] = 1; for (let j = 0; j < i; j++) K[i][j] = K[j][i] = kernel(X[i], X[j], gamma); }
    const a = new Float64Array(n), G = new Float64Array(n), sum = nu * n; for (let i = 0; i < n; i++) a[i] = Math.max(0, Math.min(1, sum - i));
    for (let i = 0; i < n; i++) if (a[i]) for (let j = 0; j < n; j++) G[j] += a[i] * K[i][j];
    for (let it = 0; it < 20000; it++) {
      let up = -1, down = -1; for (let i = 0; i < n; i++) { if (a[i] < 1 - 1e-12 && (up < 0 || G[i] < G[up])) up = i; if (a[i] > 1e-12 && (down < 0 || G[i] > G[down])) down = i; }
      if (up < 0 || down < 0 || G[down] - G[up] < 1e-4) break;
      const step = Math.min((G[down] - G[up]) / Math.max(2 - 2 * K[up][down], 1e-9), 1 - a[up], a[down]);
      a[up] += step; a[down] -= step; for (let j = 0; j < n; j++) G[j] += step * (K[up][j] - K[down][j]);
    }
    const V = [], W = []; for (let i = 0; i < n; i++) if (a[i] > 1e-9) { V.push(X[i]); W.push(a[i]); }
    return { vectors: V, weights: W, score: x => { let s = 0; for (let i = 0; i < V.length; i++) s += W[i] * kernel(x, V[i], gamma); return -s; } };
  }
  function averagePrecision(normal, planted) {
    const all = [...normal.map(s => [s, 0]), ...planted.map(s => [s, 1])].sort((a, b) => b[0] - a[0]); let hit = 0, ap = 0, i = 0;
    while (i < all.length) { let j = i, h = 0; while (j < all.length && all[j][0] === all[i][0]) h += all[j++][1]; hit += h; ap += (h / planted.length) * (hit / j); i = j; }
    return ap;
  }

  /* list: transactions in any order. settings: earlier {gamma, nu, quality} to reuse, or null to tune. */
  function* training(list, clean, settings) {
    if (list.length < MIN_ROWS) return null;
    const facts = yield* finding(list, clean), x = facts.x, rnd = random(42), order = new Uint32Array(list.length).map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { if (!(i & 65535)) yield; const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    let best = settings;
    if (!best) {   // fit on 70%, then find planted shifts of 3 and 6 in the other 30%
      const pick = Array.from(order.slice(0, 600)), cut = Math.floor(pick.length * 0.7), sc = fitScaler(pick.slice(0, cut).map(x)), A = pick.slice(0, cut).map(i => sc.map(x(i))), B = pick.slice(cut).map(i => sc.map(x(i)));
      const planted = [3, 6].map(size => B.map(r => { const p = r.slice(); p[Math.floor(rnd() * 3)] += size * (rnd() < 0.5 ? -1 : 1); return p; }));
      for (const gamma of GAMMAS) for (const nu of NUS) { const m = trainSvm(A, gamma, nu), base = B.map(m.score), quality = mean(planted.map(P => averagePrecision(base, P.map(m.score)))); if (!best || quality > best.quality + 1e-9) best = { gamma, nu, quality }; yield; }
    }
    const used = Array.from(order.slice(0, MAX_ROWS)), scaler = fitScaler(used.map(x)), Z = used.map(i => scaler.map(x(i))), svm = trainSvm(Z, best.gamma, best.nu);
    function* scoresOf(f, n) { const out = new Float64Array(n); for (let i = 0; i < n; i++) { out[i] = svm.score(scaler.map(f.x(i))); if (!(i & 2047)) yield; } return out; }
    const scores = yield* scoresOf(facts, list.length), rank = scores.slice().sort();
    const want = Math.ceil(RATE * rank.length); let threshold = rank[rank.length - want];
    if (rank.reduce((n, v) => n + (v >= threshold - 1e-9), 0) > 2 * want) threshold = rank.find(v => v > threshold + 1e-9) ?? Infinity;   // many ties: nothing at this level stands out
    const money = v => "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 0 });
    const typical = scaler.fill;
    /* The main reason, or "" when the payment is only unusual in a harmless way, such as being small. */
    function why(x, s, t, f) {
      const drop = x.map((v, j) => (v === null ? -Infinity : s - svm.score(scaler.map(x.map((w, k) => (k === j ? typical[j] : w)))))), top = Math.max(...drop), j = drop.indexOf(top), high = x[j] > typical[j], times = t.amount / f.mid;
      if (top > 0 && j < 3 && !high) return "";
      if (top <= 0 || (j === 1 && times > 0.67 && times < 1.5)) return "This payment is unlike your others. No single detail stands out; its amount, vendor and timing are an uncommon mix.";
      return "This payment is unlike your others, mainly because " + [
        `the amount is high for this ledger (typical: ${money(Math.exp(typical[0]))}).`,
        `it is ${times.toFixed(1)} times what this vendor is usually paid (${money(f.mid)}).`,
        `this vendor is paid rarely (${f.count} ${f.count === 1 ? "payment" : "payments"} in the ledger).`,
        f.gap === 0 ? "it came on the same day as another payment to this vendor." : `it came ${f.gap} ${f.gap === 1 ? "day" : "days"} after the previous payment to this vendor, which is unusual here.`,
        `this vendor received ${f.day} ${f.day === 1 ? "payment" : "payments"} that day.`][j];
    }
    /* {scores, why(i)}: why is "" unless payment i is unusual. */
    function* scoring(rows) { const f = rows === list ? facts : yield* finding(rows, clean), s = rows === list ? scores : yield* scoresOf(f, rows.length); return { scores: s, why: i => (s[i] >= threshold - 1e-9 ? why(f.x(i), s[i], rows[i], f.info(i)) : "") }; }
    return { ...best, rows: list.length, trained: used.length, kept: scaler.kept, tried: GAMMAS.length * NUS.length, scoring,
      score(rows) { const s = root.ExpenseGuardCommon.finish(scoring(rows)); return rows.map((_, i) => { const text = s.why(i); return { score: s.scores[i], unusual: !!text, why: text }; }); } };
  }
  const train = (list, clean, settings) => root.ExpenseGuardCommon.finish(training(list, clean, settings));
  root.ExpenseGuardLearner = { train, training, trainSvm, fitScaler, features, averagePrecision, MIN_ROWS };
})(typeof window !== "undefined" ? window : globalThis);
