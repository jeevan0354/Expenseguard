/* Small helpers shared by the screens. */
(function (root) {
  "use strict";
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const whole = v => v.toLocaleString("en-IN"), plural = (n, a, b) => `${whole(n)} ${n === 1 ? a : b}`;
  const hl = t => esc(t).replace(/−?₹[\d,.]*\d( crore)?/g, "<mark>$&</mark>");
  let blocked = false;
  const store = {   // the auditor's own record, kept in this browser
    get(k) { try { return JSON.parse(localStorage.getItem("expenseguard:" + k)) || {}; } catch { return {}; } },
    set(k, v) { try { localStorage.setItem("expenseguard:" + k, JSON.stringify(v)); } catch { if (!blocked) { blocked = true; const n = document.getElementById("notice"); n.hidden = false; n.textContent = "This browser is blocking storage, so your notes will be lost when you close the page."; } } },
  };
  /* Long work is written as a generator that pauses often. run() keeps the page responsive while it works; finish() does it in one go. */
  async function run(work, alive = () => true) { for (;;) { const until = performance.now() + 60; let step; do step = work.next(); while (!step.done && performance.now() < until); if (step.done) return step.value; await new Promise(done => setTimeout(done, 0)); if (!alive()) throw new Error("stopped"); } }
  function finish(work) { let step; do step = work.next(); while (!step.done); return step.value; }
  function* sorting(list, compare) {   // merge sort, so that millions of rows do not freeze the page
    const n = list.length, SIZE = 32768; let from = [];
    for (let i = 0; i < n; i += SIZE) { for (const x of list.slice(i, i + SIZE).sort(compare)) from.push(x); yield; }
    for (let width = SIZE; width < n; width *= 2) {
      const to = new Array(n); let made = 0;
      for (let lo = 0; lo < n; lo += 2 * width) { const mid = Math.min(lo + width, n), hi = Math.min(lo + 2 * width, n); let a = lo, b = mid; while (a < mid || b < hi) { to[made++] = b >= hi || (a < mid && compare(from[a], from[b]) <= 0) ? from[a++] : from[b++]; if (!(made & 32767)) yield; } }
      from = to;
    }
    return from;
  }
  function largest(list, count, size) {   // the biggest few, without sorting everything
    const top = []; for (const x of list) { const v = size(x); if (top.length === count && v <= top[count - 1][0]) continue; let k = top.length; while (k && top[k - 1][0] < v) k--; top.splice(k, 0, [v, x]); if (top.length > count) top.pop(); }
    return top.map(t => t[1]);
  }
  /* rows: an array, a generator, or an async generator that gives groups of rows. */
  async function save(name, rows) {
    const cell = v => { let s = v === null || v === undefined ? "" : String(v); if (typeof v === "string" && /^[=+\-@\t]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const parts = ["\uFEFF"]; let lines = [], first = true; const pack = () => { if (lines.length) { parts.push(new Blob([(first ? "" : "\r\n") + lines.join("\r\n")])); first = false; lines = []; } };
    if (rows[Symbol.asyncIterator]) for await (const group of rows) { for (const r of group) lines.push(r.map(cell).join(",")); pack(); }
    else for (const r of rows) { lines.push(r.map(cell).join(",")); if (lines.length === 20000) { pack(); await new Promise(done => setTimeout(done, 0)); } }
    pack(); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(parts, { type: "text/csv" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const PATHS = { flag: "M6 21V4m0 1c4-2.500 7 2.500 12 0v9c-5 2.500-8-2.500-12 0", eye: "M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.200a2.800 2.800 0 1 0 0 5.600 2.800 2.800 0 0 0 0-5.600z", check: "m5 12.500 4.500 4.500L19 7.500", alert: "M12 5v8.500m0 4.500v.1", clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 4v4.500l3 1.800", list: "M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1", down: "M12 4v11m-5-5 5 5 5-5M5 20h14" };
  const icon = n => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n].replace(/(\.\d)00/g, "$1")}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  root.ExpenseGuardCommon = { esc, whole, plural, hl, store, save, icon, run, finish, sorting, largest };
})(window);
