/* Audit red flags: accounting tests on one company's statement, written in rupees.
   They explain what an auditor should look at. The model alone decides which companies are flagged. */
(function (root) {
  "use strict";
  const has = v => v !== null && v !== undefined && Number.isFinite(v);
  const rs = v => { const a = Math.abs(v); return (v < 0 ? "−" : "") + "₹" + a.toLocaleString("en-IN", { maximumFractionDigits: a < 10 ? 1 : 0, minimumFractionDigits: a < 10 && a % 1 ? 1 : 0 }) + " crore"; };
  const pct = v => Math.round(Math.abs(v) * 100).toLocaleString("en-IN") + "%";

  /* id: [title, statement area, audit steps] */
  const TESTS = {
    negative_equity: ["Owes more than it owns", "Going concern", ["Get management's 12-month cash forecast and test its main assumptions.", "Obtain lender and owner support letters, and check loan terms for defaults.", "Decide whether the audit report needs a going-concern paragraph."]],
    vanishing_profit: ["Profit nearly disappears after tax", "Tax", ["Compare both profit figures with the signed annual report first.", "Recalculate current and deferred tax, and agree them to the tax computation.", "Ask for the breakdown of any large deferred tax adjustment."]],
    mismatch: ["Figures do not add up", "Statement accuracy", ["Agree income, expenses and profit before tax to the signed annual report.", "Find the missing item, such as an exceptional gain or a share of joint venture profit."]],
    loss: ["Large loss", "Going concern", ["Break the loss down by business and by one-off items.", "Test assets for impairment, since losses can mean they are overvalued."]],
    cash_drain: ["Profit without cash", "Revenue and receivables", ["Trace the largest year-end sales to invoices, delivery proof and later bank receipts.", "Age the customer balances and test whether old ones can be collected.", "Check inventory that built up during the year."]],
    exceptional: ["Large one-off items", "Exceptional items", ["Read the agreement or board approval behind each one-off item.", "Check that it belongs in this year and is disclosed separately."]],
    other_income: ["Income is mostly not from sales", "Other income", ["Get a list of the non-sales income and agree it to contracts and bank receipts.", "Check whether it will happen again or is a one-time gain."]],
    cash_pile: ["Unusually large cash balance", "Cash and bank", ["Confirm every balance directly with the bank.", "Check for restrictions, liens or deposits pledged for others.", "Ask why the money is held and not used."]],
    receivables: ["Customers owe much more than last year", "Revenue and receivables", ["Age the customer balances and check receipts after year end.", "Look for sales recorded just before year end and reversed after it."]],
    liquidity: ["Short of money for bills due this year", "Liquidity", ["Review payments due in the next 12 months against available cash and credit.", "Check for overdue supplier and tax payments."]],
    debt: ["Very high borrowing", "Borrowings", ["Confirm balances with lenders and recalculate interest.", "Check loan conditions for any breach."]],
    revenue_swing: ["Sharp change in revenue", "Revenue", ["Compare monthly sales with last year and explain the main movements.", "Test sales on both sides of the year end for correct timing."]],
    low_expenses: ["Expenses look too low", "Expenses", ["Search payments after year end for expenses that were not recorded.", "Check whether running costs were recorded as assets."]],
    excess_cash: ["Cash flow far above profit", "Cash flow", ["Reconcile profit to operating cash flow line by line.", "Check large non-cash charges and any delay in paying suppliers."]],
  };

  function audit(r) {
    const a = r.amounts, p = r.prev, fin = ["bank", "insurer", "nbfc"].includes(r.sector), out = [];
    const add = (id, weight, text, figures) => out.push({ id, weight, text, figures,   // figures: the numbers to draw, the one to notice last
      title: TESTS[id][0], area: TESTS[id][1], steps: TESTS[id][2] });
    const { revenue_from_operations: rev, total_income: inc, total_expenses: exp, profit_before_tax: pbt, profit_for_year: pat, exceptional_items: one, cfo, cash_and_equivalents: cash, total_assets: assets, total_equity: equity } = a;
    const debt = has(a.current_borrowings) || has(a.non_current_borrowings) ? (a.current_borrowings || 0) + (a.non_current_borrowings || 0) : null;

    if (has(equity) && equity < 0) add("negative_equity", 100, `It owes ${rs(-equity)} more than it owns.`, has(assets) ? [["What it owns", assets], ["What it owes", assets - equity]] : null);
    if (has(pbt) && has(pat) && pbt > 1 && pat < 0.3 * pbt) add("vanishing_profit", 90, `Profit before tax was ${rs(pbt)}, but only ${rs(pat)} is left after tax. One of these figures may be wrong.`, [["Profit before tax", pbt], ["Profit after tax", pat]]);
    if (!fin && has(inc) && has(exp) && has(pbt)) {
      const gap = inc - exp, e = one || 0, off = Math.min(Math.abs(gap - pbt), Math.abs(gap + e - pbt), Math.abs(gap - e - pbt));
      if (off > Math.max(0.05 * Math.abs(pbt), 0.02 * Math.abs(inc), 1)) add("mismatch", 80, `Income less expenses gives ${rs(gap)}, but profit before tax is shown as ${rs(pbt)}.`, [["Income less expenses", gap], ["Profit before tax shown", pbt]]);
    }
    const result = has(pat) ? pat : pbt;
    if (has(result) && result < 0) { const big = has(rev) && rev > 0 && -result > 0.2 * rev; add("loss", big ? 85 : 45, `It lost ${rs(-result)}${has(pat) ? "" : " before tax"}${has(rev) ? ` on revenue of ${rs(rev)}` : ""}.`, has(rev) ? [["Revenue", rev], [has(pat) ? "Loss after tax" : "Loss before tax", result]] : null); }
    if (r.sameUnit && has(pat) && has(cfo) && pat > 0 && cfo < -0.1 * pat) add("cash_drain", -cfo > pat ? 75 : 50, `It reported a profit of ${rs(pat)}, but its operations used up ${rs(-cfo)} of cash.`, [["Profit after tax", pat], ["Cash from operations", cfo]]);
    if (has(one) && has(pbt) && Math.abs(one) > Math.max(0.3 * Math.abs(pbt), 1)) add("exceptional", Math.abs(one) > Math.abs(pbt) ? 70 : 40, `One-off items of ${rs(Math.abs(one))} are large next to a ${pbt < 0 ? "loss" : "profit"} before tax of ${rs(Math.abs(pbt))}.`, [[pbt < 0 ? "Loss before tax" : "Profit before tax", pbt], ["One-off items", one]]);
    if (!fin && has(rev) && has(inc) && inc > 0 && (inc - rev) / inc > 0.5) add("other_income", 72, `${rs(inc - rev)} of its ${rs(inc)} income did not come from sales.`, [["Income from sales", rev], ["Other income", inc - rev]]);
    if (!fin && has(cash) && has(assets) && assets > 0 && cash / assets > 0.18) add("cash_pile", cash / assets > 0.3 ? 60 : 42, `Cash of ${rs(cash)} makes up ${pct(cash / assets)} of everything it owns.`, [["Everything it owns", assets], ["Cash", cash]]);
    if (p && has(rev) && has(p.revenue_from_operations) && p.revenue_from_operations > 0 && has(a.trade_receivables) && p.trade_receivables > 0) {
      const g = a.trade_receivables / p.trade_receivables - 1, s = rev / p.revenue_from_operations - 1;
      if (g > 0.3 && g > s + 0.3 && a.trade_receivables > 0.1 * rev) add("receivables", 55, `Money owed by customers grew ${pct(g)} to ${rs(a.trade_receivables)}, while sales ${s >= 0 ? "grew" : "fell"} ${pct(s)}.`, [["Owed last year", p.trade_receivables], ["Owed this year", a.trade_receivables]]);
    }
    if (!fin && has(a.total_current_assets) && has(a.total_current_liabilities) && a.total_current_assets > 0 && a.total_current_liabilities > 0 && a.total_current_assets < 0.75 * a.total_current_liabilities) add("liquidity", 58, `It has ${rs(a.total_current_assets)} of short-term assets to cover ${rs(a.total_current_liabilities)} due within a year.`, [["Due within a year", a.total_current_liabilities], ["Short-term assets", a.total_current_assets]]);
    if (!fin && has(debt) && has(equity) && equity > 0 && debt > 3 * equity) add("debt", 52, `It has borrowed ${rs(debt)}, which is ${(debt / equity).toFixed(1)} times its own funds.`, [["Its own funds", equity], ["Borrowed", debt]]);
    if (has(r.revenueChange) && Math.abs(r.revenueChange) > 0.5 && Math.max(rev, p.revenue_from_operations) > 10) add("revenue_swing", 44, `Revenue ${r.revenueChange > 0 ? "rose" : "fell"} ${pct(r.revenueChange)}, from ${rs(p.revenue_from_operations)} to ${rs(rev)}.`, [["Revenue last year", p.revenue_from_operations], ["Revenue this year", rev]]);
    if (!fin && has(inc) && has(exp) && inc > 0 && exp / inc < 0.49) add("low_expenses", 38, `Expenses are only ${pct(exp / inc)} of income (${rs(exp)} against ${rs(inc)}).`, [["Income", inc], ["Expenses", exp]]);
    if (r.sameUnit && has(pat) && has(cfo) && pat > 0 && cfo > 5 * pat) add("excess_cash", 30, `Operations brought in ${rs(cfo)} of cash, against a profit of only ${rs(pat)}.`, [["Profit after tax", pat], ["Cash from operations", cfo]]);
    return out.sort((x, y) => y.weight - x.weight);
  }

  /* What the auditor should do first, so that data errors are not mistaken for risk. */
  function firstStep(r, flags) {
    if (flags.some(f => f.id === "vanishing_profit" || f.id === "mismatch")) return ["Check the figures first", "Some figures conflict. Compare them with the signed annual report before going further, because this may be a data error."];
    if (["bank", "insurer", "nbfc"].includes(r.sector)) return ["Allow for the sector", `This is ${r.sector === "insurer" ? "an insurer" : r.sector === "bank" ? "a bank" : "an NBFC"}. Its accounts follow a different format, so some unusual ratios may be normal.`];
    return ["Investigate", "No conflicts were found in the figures available. Start with the first red flag."];
  }
  /* A common starting point: 5% of profit before tax, or 1% of revenue when there is a loss. */
  function materiality(r) {
    const { profit_before_tax: p, revenue_from_operations: v } = r.amounts;
    return has(p) && p > 0 ? [rs(p * 0.05), "5% of profit before tax"] : has(v) && v > 0 ? [rs(v * 0.01), "1% of revenue"] : null;
  }
  root.ExpenseGuardRedFlags = { audit, firstStep, materiality, rs, TESTS };
})(typeof window !== "undefined" ? window : globalThis);
