/* Transactions: understands any ledger layout, then runs audit tests on every payment. */
(function (root) {
  "use strict";
  /* key: [name, heading patterns in order of preference]. Columns not found by heading are found by their contents. */
  const FIELDS = {
    date: ["Date", [/^(payment|transaction|trans|txn|posting|voucher|vch|paid) ?(date|dt|time|timestamp|date time)$/, /^(date|dt)$/, /^(value|invoice|bill|entry|doc|document|order|expense) ?(date|dt)$/, /^(timestamp|date time|datetime)$/]],
    vendor: ["Paid to", [/^(vendor|party|payee|supplier|beneficiary|merchant|creditor)( ?name)?$/, /^(paid to|pay to|name of (the )?(party|vendor|supplier|payee))$/, /^(recipient|receiver|counterparty)( ?name)?$/, /^(ledger|account)( ?name)$/, /^name$/, /^(vendor|merchant|supplier|payee|party|customer|employee|recipient) ?(id|code|no)$/]],
    amount: ["Amount", [/^(amount|amt) ?(paid|debited)$|^paid ?(amount|amt)$|^payment ?(amount|amt)$/, /^(debit|debits|dr|withdrawal|withdrawals)( ?(amount|amt|inr|rs))?$/, /^(amount|amt)( ?(inr|rs|in rs|in inr|usd))?$/, /^(net|gross|total|invoice|bill|transaction|trans|txn|expense|spend) ?(amount|amt|value)$|^value$/]],
    ref: ["Invoice or voucher no.", [/^(invoice|inv|bill)( ?(no|number|num|id|ref))?$/, /^(voucher|vch)( ?(no|number|num|id))$|^voucher$/, /^(reference|ref|cheque|chq|utr)( ?(no|number|num|id))?$/]],
    note: ["Description", [/^(description|narration|purpose|remarks?|details|memo|item|notes?)$/, /^(transaction|payment|expense|item) ?(description|details|remarks?|purpose)$/, /^particulars$/, /^(expense |spend(ing)? )?(category|head|type)$|^type of expense$/]],
    mode: ["Payment mode", [/^(payment |pay )?(mode|method)( of payment)?$|^payment type$|^paid (by|via|through)$/]],
  };
  const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" "), DAY = 864e5, CASH_LIMIT = 10000;
  const RUPEES = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }), DATES = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const inr = v => "₹" + RUPEES.format(v), copy = s => (s.length < 13 ? s : (s + " ").slice(0, -1));   // copy: see sheet.js
  /* Remembers earlier answers, for values that repeat a lot such as dates and vendors. */
  const remember = (work, limit = 1e5) => { const known = new Map(); return v => { let r = known.get(v); if (r === undefined) { r = work(v); if (known.size < limit) known.set(v, r); } return r; }; };
  const shown = remember(t => DATES.format(t)), show = t => shown(+t);
  const clean = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const label = h => String(h || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/\(.*?\)|₹/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  const cleaned = remember(clean), text = v => String(v ?? "").trim();

  function toDate(v, monthFirst) {
    const s = text(v).replace(/[T ]\d{1,2}:\d{2}.*$/, ""); let m, y, mo, d;
    if (/^\d{5}(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) return new Date(Math.floor(+s - 25569) * DAY);   // Excel day number
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})$/))) [d, mo, y] = monthFirst ? [+m[2], +m[1], +m[3]] : [+m[1], +m[2], +m[3]];
    else if ((m = s.match(/^(\d{1,2})[\s\/-]*([a-z]{3})[a-z]*[\s,\/-]*(\d{4}|\d{2})$/i))) [d, mo, y] = [+m[1], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[3]];
    else if ((m = s.match(/^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})$/i))) [mo, d, y] = [MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2], +m[3]];
    else return null;
    if (y < 100) y += 2000;
    const t = new Date(Date.UTC(y, mo - 1, d));
    return y > 1950 && y < 2100 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t : null;
  }
  /* A signed number, or null. "Cr" and brackets count as negative. */
  function toAmount(v) {
    let s = text(v), sign = 1; if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
    if (/\bcr\.?$/i.test(s)) sign = -1;
    s = s.replace(/\s*\b(cr|dr)\.?$/i, "").replace(/^(inr|rs\.?|₹)\s*/i, "").replace(/\s*(inr|\/-)$/i, "").replace(/[,₹\s]/g, "");
    if (/^\(.+\)$/.test(s)) { s = s.slice(1, -1); sign = -sign; }
    if (/^[-−]/.test(s)) { s = s.slice(1); sign = -sign; } else if (/-$/.test(s)) { s = s.slice(0, -1); sign = -sign; }
    return /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(s) ? sign * Number(s) : null;
  }

  /* Finds the heading row, even below company or bank details, and works out which column is which. Nothing is asked of the user. */
  function layout(rows) {
    const blank = () => Object.fromEntries(Object.keys(FIELDS).map(k => [k, -1]));
    const byHeading = r => { const heads = Array.from(r, label), col = blank(), taken = new Set(); for (const k in FIELDS) for (const p of FIELDS[k][1]) { const j = heads.findIndex((h, n) => h && !taken.has(n) && p.test(h)); if (j >= 0) { col[k] = j; taken.add(j); break; } } return col; };
    const found = col => Object.values(col).filter(j => j >= 0).length;
    let row = -1, col = blank();
    rows.slice(0, 40).forEach((r, i) => { const c = byHeading(r); if (found(c) > Math.max(1, found(col))) { row = i; col = c; } });
    if (row < 0) {
      row = Math.max(0, rows.findIndex(r => r.filter(c => text(c)).length > 1)); const first = Array.from(rows[row] || [], text).filter(Boolean);
      if (first.some(v => toDate(v) && !/^\d+$/.test(v)) || first.filter(v => toAmount(v) !== null).length > first.length / 2) row--;   // the file starts straight with data
      else col = byHeading(rows[row] || []);
    }
    const heads = Array.from(rows[row] || [], text), body = rows.slice(row + 1).filter(r => r.filter(c => text(c)).length > 1).slice(0, 400), width = Math.max(heads.length, ...body.map(r => r.length)), used = new Set(Object.values(col));
    const stats = [...Array(width).keys()].map(j => {
      const v = body.map(r => text(r[j])).filter(Boolean), share = f => (v.length ? v.filter(f).length / v.length : 0), nums = v.map(toAmount);
      return { j, h: label(heads[j]), full: v.length / Math.max(body.length, 1), kinds: new Set(v.map(x => x.toLowerCase())).size, n: v.length, dates: share(x => toDate(x) && !/^\d+(\.\d+)?$/.test(x)), serials: share(x => /^\d{5}(\.\d+)?$/.test(x) && toDate(x)),
        numbers: share(x => toAmount(x) !== null), words: share(x => (x.match(/\p{L}/gu) || []).length > 1), plain: share(x => !/\d/.test(x)), decimals: share(x => /\.\d/.test(x)), long: share(x => /^\d{9,}$/.test(x)), length: v.reduce((a, x) => a + x.length, 0) / Math.max(v.length, 1),
        counter: nums.length > 3 && nums.every((x, i) => !i || x === nums[i - 1] + 1) };
    });
    const pick = (k, score) => { if (col[k] >= 0) return; let best = null, top = 0; for (const c of stats) { if (used.has(c.j) || !c.n) continue; const s = score(c); if (s > top) { top = s; best = c; } } if (best) { col[k] = best.j; used.add(best.j); } };
    const NOT_MONEY = /\b(id|no|num|number|code|phone|mobile|pin|pincode|zip|qty|quantity|units?|balance|c?gst|sgst|igst|tds|tax|rate|percent|percentage|discount|year|month|day|hour|time|age|lat|long|latitude|longitude|account|acct|serial|sr|sl|index|row|class|label|score|hsn|credit|deposits?)\b/;
    const NOT_NAME = /\b(status|type|currency|mode|method|category|class|city|state|country|location|region|gender|department|dept|branch|remarks?|comments?|time|email|approved|approver|by|basis|unit)\b/;
    pick("date", c => (c.dates > 0.8 ? 2 + c.dates + (/date|time|day/.test(c.h) ? 2 : 0) : c.serials > 0.8 && /date|day/.test(c.h) ? 1 : 0));
    const MONEY = /\b(amount|amt|paid|debits?|withdrawals?|spent|spend|expenses?|price|cost|value|total|net|gross|payment|fare|salary|charges?|inr|rs|usd)\b/;
    pick("amount", c => (c.numbers < 0.8 || c.full < 0.3 || c.counter || c.long > 0.5 || (c.kinds < 3 && c.n > 5) || NOT_MONEY.test(c.h) ? 0 : 1 + (/\b(amount|amt)\b/.test(c.h) ? 6 : 0) + (MONEY.test(c.h) ? 4 : 0) + 2 * c.decimals + (c.kinds > 0.3 * c.n ? 1 : 0)));
    pick("vendor", c => (c.words < 0.7 || c.dates > 0.5 || c.length > 60 || NOT_NAME.test(c.h) ? 0 : /\b(vendor|merchant|party|payee|supplier|beneficiary|name|company|store|shop|customer|client|employee|recipient|receiver|counterparty|user)\b/.test(c.h) ? 5 : heads.length ? 0 : c.kinds > 1 ? 1 + c.plain : 0));
    if (col.vendor < 0) { const j = col.note >= 0 && !/category|head|type/.test(label(heads[col.note])) ? col.note : (stats.filter(c => !used.has(c.j) && c.words > 0.7 && c.dates < 0.5 && c.kinds > (c.n > 10 ? 2 : 1) && !NOT_NAME.test(c.h)).sort((a, b) => b.plain - a.plain || b.kinds - a.kinds)[0] || { j: -1 }).j; col.vendor = j; }
    return { row, col, heads, complete: col.amount >= 0 && (col.date >= 0 || MONEY.test(label(heads[col.amount]))) };   // plain number tables are not payments
  }

  /* Reads the payments in two passes, so that the rows themselves need not stay in memory: look() at every row, then add() every row, then done(). */
  function reader({ row, col, heads = [] }) {
    const at = (r, k) => (col[k] < 0 ? "" : text(r[col[k]])), dated = col.date >= 0, same = col.note >= 0 && col.note === col.vendor, hasVendor = col.vendor >= 0;
    class Payment {
      constructor(n, date, amount, vendor, note, about, ref, mode) { this.n = n; this.date = date; this.amount = amount; this.vendor = vendor; this.note = note; this.about = about; this.ref = ref; this.mode = mode; this.flags = NONE; this.points = 0; this.risk = "Clear"; this.anomaly = null; }
      get row() { return `row ${this.n}`; }
      get name() { return this.vendor || (hasVendor ? "No vendor name" : this.note || `Row ${this.n}`); }
      get more() { return same ? "" : this.about; }
    }
    // First pass. A column that only says Dr or Cr decides the direction of each amount.
    let width = 0, seen = 0, first = 0, second = 0, plus = 0, minus = 0; const filled = [], other = [];
    function look(r, index) {
      if (index <= row) return; if (seen++ < 200) width = Math.max(width, r.length);
      for (let j = 0; j < r.length; j++) if (!other[j]) { const v = text(r[j]); if (v) { if (/^(dr|cr|debit|credit|d|c)\.?$/i.test(v)) filled[j] = (filled[j] || 0) + 1; else other[j] = true; } }
      const m = at(r, "date").match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-]\d{2,4}/); if (m) { if (+m[1] > 12) first++; if (+m[2] > 12) second++; } const a = toAmount(at(r, "amount")); if (a > 0) plus++; if (a < 0) minus++;
    }
    // Second pass.
    const list = [], unread = [], names = new Set(); let incoming = 0, ready = null, from = null, to = null;
    const vendorOf = remember(copy), noteOf = remember(copy, 5e4);
    function settle() {
      let dir = -1; for (let j = 0; j < width && dir < 0; j++) if (!other[j] && filled[j] > 1) dir = j;
      const monthFirst = second > 0 && first === 0, flip = dir < 0 && minus > plus;   // some exports show money out as negative
      // Every other text column is also searched for personal or improper spending.
      const mapped = new Set(Object.values(col)), others = [...Array(width).keys()].filter(j => !mapped.has(j) && !/\b(approved|approver|authorised|authorized|by|email|status|address|city|state|bank|branch)\b/.test(label(heads[j])));
      const dateOf = remember(v => ({ is: toDate(v, monthFirst) })); return { dir, monthFirst, flip, others, dateOf };
    }
    function add(r, index) {
      if (index <= row) return; if (!ready) ready = settle(); const { dir, flip, others, dateOf } = ready;
      const line = index + 1, d = at(r, "date"), raw = at(r, "amount"); if (!d && !raw && !r.some(c => text(c))) return;
      let amount = toAmount(raw); const date = dated ? dateOf(d).is : null;
      if (dated ? !date && ((!d && !raw) || /\b(sub ?total|total|balance|opening|closing|brought forward|carried forward)\b/i.test(Array.from(r, text).join(" "))) : r.some(c => /^((grand |sub ?)?totals?|(opening|closing) balance):?$/i.test(text(c)))) return;   // blank and total lines
      if ((date || !dated) && (!raw || amount === 0)) { incoming++; return; }
      if ((dated && !date) || amount === null) { unread.push(line); return; }
      if (dir >= 0) amount = /^d/i.test(text(r[dir])) ? Math.abs(amount) : -Math.abs(amount); else if (flip) amount = -amount;
      if (amount < 0) { incoming++; return; }
      const vendor = vendorOf(at(r, "vendor")), note = noteOf(at(r, "note")); let about = note;
      if (others.length) { const extra = others.map(j => text(r[j])).filter(c => /\p{L}{3}/u.test(c)); if (extra.length) about = noteOf([note, ...extra].filter(Boolean).join(" · ")); }
      list.push(new Payment(line, date, amount, vendor, note, about, copy(at(r, "ref")), vendorOf(at(r, "mode")))); if (names.size < 1e6) names.add(cleaned(vendor));
      if (date) { if (!from || date < from) from = date; if (!to || date > to) to = date; }
    }
    function done() {
      if (!list.length) throw new Error("No payments could be read from this file. It needs a column of amounts, and dates or names beside them.");
      return { list, unread, incoming, from, to, monthFirst: ready.monthFirst, manyNames: hasVendor && list.length >= 20 && names.size > 0.9 * list.length, has: { date: dated, vendor: hasVendor, ref: col.ref >= 0, note: col.note >= 0 && !same, mode: col.mode >= 0 } };
    }
    return { look, add, done };
  }
  function read(rows, layout) { const r = reader(layout); rows.forEach(r.look); rows.forEach(r.add); return r.done(); }
  /* source: see sheet.js. progress(0 to 1) */
  async function readFrom(source, layout, progress) { const r = reader(layout); await source.each(r.look, p => progress(p * 0.45)); await source.each(r.add, p => progress(0.45 + p * 0.55)); return r.done(); }

  /* Words that suggest a payment may not be a proper business expense: [title, points, pattern, where, step] */
  const WORDS = [
    ["Possible improper payment", 5, /\b(bribes?|kickbacks?|speed money|hush money|under the table|facilitation (fee|payment|charge)s?|unofficial (fee|payment)s?)\b/i, "both", "Stop and report it to a senior auditor. Get the agreement, the recipient's identity and the approval."],
    ["Possible personal expense", 4, /\b(personal(?! (protective|computers?|accident|care|loan|data))|family|birthday|wedding|marriage|honeymoon|vacation|school fees?|tuition fees?|household)\b/i, "note", "Ask who benefited and get the business reason in writing. Recover it if it was personal."],
    ["Possible non-business spending", 4, /\b(jewell?ery|jewell?ers?|liquor|alcohol|whisky|whiskey|wines?|beer|casino|gambling|betting|lottery|beauty (salon|parlou?r)|perfumes?|gaming)\b/i, "both", "Compare it with the expense policy and get the bill, attendees and business reason."],
    ["Gift or donation", 3, /\b(gifts?|gift ?cards?|hampers?|donations?)\b/i, "note", "Identify who received it, and check the policy limit and approval."],
    ["Penalty or fine", 3, /\b(penalt(y|ies)|late (filing )?fees?|traffic challan|fine (for|paid|imposed)|fines)\b/i, "note", "Find what caused it and who is responsible, and check the tax treatment."],
    ["Cash withdrawal", 3, /\b(cash withdraw(al|n)|atm (withdrawal|wdl|cash)|atw|self withdrawal|cash wdl)\b/i, "both", "Get the cash book showing how the money was spent."],
  ];
  const NONE = Object.freeze([]), both = n => WORDS.filter(w => n || w[3] === "both").map(w => w[2].source).join("|"), ANY_NOTE = new RegExp(both(true), "i"), ANY_VENDOR = new RegExp(both(false), "i");   // one quick test before the six exact ones
  const isCash = t => /^(by )?cash$/i.test(t.mode) || /\b(paid (in|by) cash|cash (payment|paid))\b/i.test(t.note);
  const NO_REF = new Set(["", "na", "nil", "none", "null", "cash", "0", "00", "nobill", "nobills", "notavailable", "notapplicable", "pending"]);

  /* opts: {has: which columns exist, model: trained model or null}. Adds flags to each payment and returns them, riskiest first. */
  function* checking(list, { has, model }) {
    const groups = new Map(), vendorWords = remember(v => ANY_VENDOR.test(v)); let step = 0;
    for (const t of list) { t.flags = NONE; const k = cleaned(t.vendor); if (k) { const g = groups.get(k); if (g) g.push(t); else groups.set(k, [t]); } if (!(++step & 8191)) yield; }
    const flag = (t, title, points, why, step, figures) => { if (t.flags === NONE) t.flags = []; if (!t.flags.some(f => f.title === title)) t.flags.push({ title, points, text: why, step, figures }); };   // figures: the numbers to draw, the one to notice last
    const pair = (o, t) => [[o.date ? show(o.date) : o.row, o.amount], [t.date && o.date && +t.date === +o.date ? "This payment, same day" : "This payment", t.amount]];
    const on = t => (t.date ? `on ${show(t.date)} (${t.row})` : `in ${t.row}`);
    for (const g of groups.values()) {
      if (g.length > 1) g.sort((a, b) => (a.date && b.date ? a.date - b.date : 0) || a.n - b.n);
      const refs = new Map(), repeats = new Map(), last = new Map(), times = new Map(), days = new Map();
      for (const t of g) { times.set(t.amount, (times.get(t.amount) || 0) + 1); if (!(++step & 8191)) yield; }
      for (const t of g) {
        const r = clean(t.ref), known = !NO_REF.has(r), start = known ? refs.get(r) : undefined, same = start && (start.amount === t.amount ? start : repeats.get(r + "|" + t.amount)), prev = last.get(t.amount);
        if (same) flag(t, "Invoice paid twice", 5, `${t.ref} for ${inr(t.amount)} was already paid to this vendor ${on(same)}.`, "Match both payments to the original invoice and recover any overpayment.", pair(same, t));
        else if (t.date && start && +start.date !== +t.date) flag(t, "Invoice number used again", 3, `${t.ref} was also used for ${inr(start.amount)} ${on(start)}.`, "Check whether these are part payments, and that together they do not exceed the invoice.", pair(start, t));
        else if (prev && t.date && ((+prev.date === +t.date) || (times.get(t.amount) < 4 && (t.date - prev.date) / DAY <= 25))) flag(t, "Possible duplicate", 3, `The same amount was paid to this vendor ${on(prev)}.`, "Get both invoices and confirm they are for different goods or services.", pair(prev, t));
        if (known) { if (!start) refs.set(r, t); else if (!same) repeats.set(r + "|" + t.amount, t); }
        last.set(t.amount, t); if (isCash(t)) { const day = t.date ? +t.date : "n" + t.n, d = days.get(day); if (d) d.push(t); else days.set(day, [t]); }
        if (!(++step & 8191)) yield;
      }
      for (const cash of days.values()) {
        const paid = cash.reduce((s, t) => s + t.amount, 0);
        if (paid > CASH_LIMIT) cash.forEach(t => flag(t, "Large cash payment", 4, `Cash paid to this vendor${t.date ? ` on ${show(t.date)}` : ""} totals ${inr(paid)}. Cash above ${inr(CASH_LIMIT)} a day to one person generally cannot be claimed as a business expense under Indian tax rules.`, "Ask why it was not paid through the bank, and check the tax treatment.", [["Daily limit for one person", CASH_LIMIT], ["Cash paid", paid]]));
      }
      if (g.length >= 5) { const v = Float64Array.from(g, t => t.amount).sort(), h = v.length >> 1, mid = v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2;
        const logs = Float64Array.from(g, t => Math.log(t.amount / mid)), dev = logs.map(Math.abs).sort()[g.length >> 1], usual = 3.5 * Math.max(1.4826 * dev, 0.1);   // allow for vendors whose amounts vary a lot
        g.forEach((t, i) => { if (t.amount > 4 * mid && logs[i] > usual) flag(t, "Unusually large", 3, `This vendor is usually paid about ${inr(mid)}. This payment is ${(t.amount / mid).toFixed(1)} times that.`, "Check the contract, purchase order and proof of delivery.", [["Usual payment", mid], ["This payment", t.amount]]); }); }
      yield;
    }
    groups.clear(); const scored = model ? yield* model.scoring(list) : null, ranked = scored && scored.scores.slice().sort();
    const below = v => { let a = 0, b = ranked.length; while (a < b) { const m = (a + b) >> 1; if (ranked[m] < v - 1e-9) a = m + 1; else b = m; } return (a / ranked.length) * 100; };   // share of the file that is less unusual
    for (let i = 0; i < list.length; i++) {
      const t = list[i], inNote = !!t.about && ANY_NOTE.test(t.about), inVendor = !!t.vendor && vendorWords(t.vendor); t.anomaly = scored ? below(scored.scores[i]) : null;
      if (inNote || inVendor) for (const [title, points, pattern, where, step] of WORDS) { const m = t.about.match(pattern) || (where === "both" ? t.vendor.match(pattern) : null); if (m) flag(t, title, points, `The entry mentions “${m[0]}”.`, step); }
      const why = scored ? scored.why(i) : ""; if (why) flag(t, "Unusual pattern", 3, why, "Compare it with other payments to this vendor and ask for supporting documents.");
      if (has.vendor && !cleaned(t.vendor)) flag(t, "No vendor name", 4, "The entry does not say who was paid.", "Trace it to the bank statement and identify who received it.");
      if (has.note && !(t.note && /[\p{L}\p{N}]/u.test(t.note))) flag(t, "No description", 1, "The entry does not say what it was for.", "Ask for the invoice and the reason for the payment.");
      if (t.date && t.date.getUTCDay() === 0) flag(t, "Sunday entry", 1, "It is dated on a Sunday.", "Check who recorded it and why.");
      if (t.amount >= 10000 && t.amount % 10000 === 0) flag(t, "Round amount", 1, "Exact round amounts can be estimates, or have no invoice.", "Agree it to an invoice.");
      t.points = 0; if (t.flags !== NONE) { for (const f of t.flags) t.points += f.points; t.flags.sort((a, b) => b.points - a.points); }
      t.risk = t.points >= 5 ? "High" : t.points >= 3 ? "Medium" : t.points ? "Low" : "Clear";
      if (!(i & 4095)) yield;
    }
    return yield* root.ExpenseGuardCommon.sorting(list, (a, b) => b.points - a.points || b.amount - a.amount || a.n - b.n);
  }
  const check = (list, options) => root.ExpenseGuardCommon.finish(checking(list, options));

  const TEMPLATE = [["Date", "Vendor", "Amount", "Invoice no", "Description", "Payment mode"]];   // headings only

  root.ExpenseGuardLedger = { FIELDS, layout, read, readFrom, check, checking, toAmount, toDate, show, inr, clean, cleaned, TEMPLATE };
})(typeof window !== "undefined" ? window : globalThis);
