/* Recognises company accounts (one row per company and year) and reads them for the company check. */
(function (root) {
  "use strict";
  const NAMES = {
    symbol: ["symbol", "ticker", "company", "company name", "name of company", "name of the company", "company symbol", "stock", "firm", "entity", "name"],
    year: ["fy end year", "financial year", "fiscal year", "year", "fy", "period", "year ended"],
    revenue_from_operations: ["revenue from operations", "revenue", "sales", "net sales", "turnover", "total revenue", "operating revenue"],
    profit_for_year: ["profit for year", "profit for the year", "net profit", "profit after tax", "pat", "net income", "profit"],
    total_income: ["total income", "income"], total_expenses: ["total expenses", "total expense", "expenses", "total expenditure"],
    cfo: ["cfo", "operating cash flow", "cash flow from operations", "cash from operations", "cash flow from operating activities", "net cash from operating activities"],
    cash_and_equivalents: ["cash and equivalents", "cash and cash equivalents", "cash"], total_assets: ["total assets", "assets"],
    other_income: ["other income"], exceptional_items: ["exceptional items"], profit_before_tax: ["profit before tax", "pbt"], trade_receivables: ["trade receivables", "receivables", "debtors"], inventories: ["inventories", "inventory"],
    total_current_assets: ["total current assets", "current assets"], total_current_liabilities: ["total current liabilities", "current liabilities"], current_borrowings: ["current borrowings", "short term borrowings"], non_current_borrowings: ["non current borrowings", "long term borrowings"], total_equity: ["total equity", "equity", "net worth", "shareholders funds"],
    basis: ["basis"], period: ["period type"], qc: ["qc flags"], sector: ["sector format"], unitPl: ["declared unit pl"], unitCf: ["declared unit cf"] };
  const MAIN = ["revenue_from_operations", "profit_for_year", "total_income", "total_expenses", "cfo", "cash_and_equivalents", "total_assets"];
  const EXTRA = ["other_income", "exceptional_items", "profit_before_tax", "trade_receivables", "inventories", "total_current_assets", "total_current_liabilities", "current_borrowings", "non_current_borrowings", "total_equity"];   // used for the red flags only
  const label = h => String(h || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/\(.*?\)|₹/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

  /* Returns the heading row and columns, or null when the file is not company accounts. */
  function detect(rows) {
    for (let row = 0; row < Math.min(rows.length, 25); row++) {
      const heads = Array.from(rows[row], label), col = {};
      for (const k in NAMES) { col[k] = -1; for (const n of NAMES[k]) { const j = heads.indexOf(n); if (j >= 0) { col[k] = j; break; } } }
      if (col.symbol >= 0 && MAIN.filter(k => col[k] >= 0).length >= 3) return { row, col };
    }
    return null;
  }
  function toYear(v) {
    const s = String(v ?? "").trim(); let m;
    if ((m = s.match(/(\d{4})\s*[-–\/]\s*(\d{4}|\d{2})$/))) return +(m[2].length === 2 ? m[1].slice(0, 2) + m[2] : m[2]);
    if ((m = s.match(/^(?:FY\s*)?'?(\d{4})(?:\.0)?$/i))) return +m[1];
    if ((m = s.match(/^FY\s*'?(\d{2})$/i))) return 2000 + +m[1];
    const d = root.ExpenseGuardLedger.toDate(s); return d ? d.getUTCFullYear() : null;
  }
  /* fallbackYear: used when the file has no year column. */
  function read(rows, { row, col }, fallbackYear) {
    const at = (r, k) => (col[k] < 0 ? "" : String(r[col[k]] ?? "").trim()), num = root.ExpenseGuardLedger.toAmount, alerts = [], left = [], more = (n, one, many) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
    let body = rows.slice(row + 1).map((r, i) => ({ r, n: row + i + 2 })).filter(x => at(x.r, "symbol")); const total = body.length;
    const prefer = (k, want, otherwise, note) => { if (col[k] < 0) return; const good = body.filter(x => want(at(x.r, k).toLowerCase())), out = body.length - good.length; if (!good.length) return void alerts.push(otherwise); body = good; if (out) left.push(note(out)); };
    prefer("basis", v => v === "standalone", "This file has no standalone accounts, so consolidated ones were checked. Expect more unusual results.", n => `${more(n, "consolidated row was", "consolidated rows were")} left out, so group accounts are not mixed with single-company accounts.`);
    prefer("period", v => v === "fiscal", "This file has no full-year accounts, so shorter periods were checked.", n => `${more(n, "row was", "rows were")} left out because the period is not a full year.`);
    prefer("qc", v => !v, "Every row in this file already carries a data-quality warning, so the figures may be wrong. Confirm them before relying on a flag.", n => `${more(n, "row was", "rows were")} left out because the file marks them with a data-quality warning.`);
    if (col.year < 0) alerts.push("This file has no year column, so all rows were treated as the same year.");
    if (col.unitPl < 0) alerts.push("Amounts are read as ₹ crore. If your file uses another unit, the amounts shown here will be wrong.");
    const kept = new Map(); let unread = 0, repeated = 0;
    for (const { r, n } of body) {
      const symbol = at(r, "symbol").toUpperCase(), year = col.year < 0 ? fallbackYear : toYear(at(r, "year")); if (!year || year < 1950 || year > 2100) { unread++; continue; }
      if (kept.has(symbol + "|" + year)) repeated++;
      kept.set(symbol + "|" + year, { n, symbol, year, sector: at(r, "sector").toLowerCase() || "nonfinancial", sameUnit: col.unitPl < 0 || col.unitCf < 0 || (at(r, "unitPl") !== "" && at(r, "unitPl").toLowerCase() === at(r, "unitCf").toLowerCase()), amounts: Object.fromEntries([...MAIN, ...EXTRA].map(c => [c, col[c] === undefined ? null : num(at(r, c))])) });
    }
    if (!kept.size) throw new Error("No company accounts could be read. Each row needs a company name, a year and its figures.");
    if (unread) alerts.push(`${unread.toLocaleString("en-IN")} rows were left out because the year could not be read.`);
    if (repeated) left.push(`${more(repeated, "row was", "rows were")} replaced by a later row for the same company and year.`);
    return { statements: [...kept.values()], total, alerts, left };
  }
  root.ExpenseGuardStatements = { detect, read, toYear };
})(typeof window !== "undefined" ? window : globalThis);
