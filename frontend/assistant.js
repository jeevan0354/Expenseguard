/* The assistant: answers questions about the uploaded file. Uses Gemini when app.py has a key; otherwise answers from the results and guide.js. */
(function (root) {
  "use strict";
  const { GUIDE, TOPICS } = root.ExpenseGuardGuide;
  const clean = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const bullets = xs => xs.map(x => `- ${x}`).join("\n"), numbers = xs => xs.map((x, i) => `${i + 1}. ${x}`).join("\n"), uniq = xs => [...new Set(xs)];
  const advice = f => (GUIDE[f.title] || { mean: "", fix: [] });
  const CARE = "These suggestions are general, so confirm the cause before acting.";

  /* ctx: {kind: "payments" | "companies", file, scope, checked, high, items: flagged, selected, find(question)} or null before a file is uploaded.
     item: {id, name, about, risk, flagged, flags: [{title, text, steps}]} */
  const title = i => `**${i.name}** (${i.about})`;
  const why = i => (i.flags.length ? bullets(i.flags.map(f => `**${f.title}:** ${f.text}`)) : "No warning signs were found in its figures.");
  const checks = i => uniq(i.flags.flatMap(f => f.steps)), fixes = i => uniq(i.flags.flatMap(f => advice(f).fix.slice(0, 2)));
  const MINOR = new Set(["Sunday entry", "Round amount", "No description"]);
  const topReasons = ctx => { const n = new Map(); ctx.items.forEach(i => i.flags.forEach(f => n.set(f.title, (n.get(f.title) || 0) + 1))); return [...n].sort((a, b) => MINOR.has(a[0]) - MINOR.has(b[0]) || b[1] - a[1]); };
  const thing = (ctx, n) => (ctx.kind === "payments" ? (n === 1 ? "payment" : "payments") : n === 1 ? "company" : "companies");

  function note(i, ctx) {
    return `**Draft audit note: ${i.name}, ${i.about}**\n**Observation:** ${i.flags.map(f => f.text).join(" ") || "No exceptions noted."}\n**Why it matters:** ${uniq(i.flags.map(f => advice(f).mean)).filter(Boolean).slice(0, 2).join(" ") || "Not applicable."}\n**Work to do:** ${checks(i).slice(0, 4).join(" ") || "None beyond normal procedures."}\n**Recommendation:** ${fixes(i).slice(0, 3).join(" ") || "None."}\n**Management response:** (to be added)\nSource: ${ctx.file}. Add your evidence before you use this note.`;
  }

  /* Picks a sample from what was not flagged. groups: [{why, items, share}] are taken first; the remainder is random. The same file and round give the same sample. */
  function pick(all, groups, size, seed) {
    let s = 7; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) % 2147483647; const next = () => (s = (s * 48271) % 2147483647 || 1) / 2147483647, out = new Map(), n = Math.min(size, all.length);
    for (const g of groups) { let left = Math.round(n * g.share); for (const t of g.items) { if (left <= 0 || out.size >= n) break; if (!out.has(t)) { out.set(t, g.why); left--; } } }
    const rest = all.filter(t => !out.has(t)); while (out.size < n) out.set(rest.splice(Math.floor(next() * rest.length), 1)[0], "random pick");
    return out;
  }
  const sampleSize = n => Math.min(n, 25, Math.max(5, Math.ceil(Math.sqrt(n))));

  /* Answers about what was not flagged. r: ctx.rest, see the two context() functions. */
  function aboutRest(q, ctx) {
    const r = ctx.rest, watching = r.watchCount ?? r.watch.length, many = thing(ctx, 2), n = r.total.toLocaleString("en-IN"), flat = r.notes.length ? bullets(r.notes) : "", line = i => `${title(i)}${i.why ? `: ${i.why}` : ""}`;
    const list = { label: "Show those that look normal", go: "normal" }, out = { label: "Download the unflagged report", go: "exportRest" };
    if (!r.total) return { text: `Everything in ${ctx.scope} was flagged, so there is nothing left over.` };
    if (/\b(export|download|save)\b|separate file/.test(q) && !/\bsampl/.test(q)) return { text: `The ${n} ${many} that were not flagged can be saved as a separate file, with the result for each one.`, actions: [out] };
    const amount = q.match(/\b(?:above|over|more than|greater than|at least|bigger than)\s*(?:₹|rs\.?|inr)?\s*([\d,]*\.?\d+)\s*(k|thousand|lakhs?|lacs?|crores?|cr)?\b/);
    if (amount) { const v = Number(amount[1].replace(/,/g, "")) * ({ k: 1e3, t: 1e3, l: 1e5, c: 1e7 }[(amount[2] || "")[0]] || 1), found = r.over(v, !!amount[2]), hits = found.top || found, count = found.count ?? hits.length; return { subject: hits[0], text: count ? `**${count.toLocaleString("en-IN")}** ${thing(ctx, count)} that ${count === 1 ? "was" : "were"} not flagged ${count === 1 ? "is" : "are"} above that ${r.measure}. The largest:\n${numbers(hits.slice(0, 8).map(line))}\n\nCheck the largest ones against their documents.` : `None of the ${many} that were not flagged are above that ${r.measure}.`, actions: hits.length ? [list] : [] }; }
    if (/\b(sampl\w*|pick|random\w*|select|choose|which .*(check|test|verify|look))\b/.test(q)) {
      const size = Number((q.match(/\b(\d{1,5})\b/) || [])[1]) || 0, s = r.sample(Math.min(size, 200), /\b(another|new|different|again|more)\b/.test(q));
      return { text: `**Sample to check: ${s.items.length} of the ${n} ${many} not flagged**\n${numbers(s.items.slice(0, 10).map(line))}${s.items.length > 10 ? `\n\nand ${s.items.length - 10} more in the list.` : ""}\n\nFor each one, agree the ${ctx.kind === "payments" ? "date, name and amount to its bill and bank entry" : "main figures to the signed annual report"}. If you find a problem, check a larger sample. The size is a starting point, so use your own judgement.`, actions: [{ label: "Show the sample", go: "sample" }, { label: "Download the sample", go: "exportSample" }] };
    }
    if (/\b(warning|risk\w*|problems?|issues?|miss(ed|ing)?|suspicious|borderline|close|nearly|almost|doubt\w*|concern\w*|attention)\b/.test(q)) return r.watch.length ? { subject: r.watch[0], text: `${r.watchText}\n${numbers(r.watch.slice(0, 8).map(line))}${watching > 8 ? `\n\nand ${(watching - 8).toLocaleString("en-IN")} more.` : ""}\n\nCheck these before the others that were not flagged.`, actions: [{ label: "Show in the list", go: "look" }] } : { text: `None of the ${n} ${many} that were not flagged has a warning sign. Check a sample to be sure.`, actions: [{ label: "Pick a sample", ask: "Pick a sample of what was not flagged" }] };
    if (/\b(safe|ignore|skip|fine|correct|clean|genuine|trust|okay|ok)\b/.test(q)) return { text: `Not automatically. "Not flagged" means nothing unusual was found, but some problems can be missed, such as a false bill for a normal amount. Check a sample of the ${n} before you rely on them.`, actions: [{ label: "Pick a sample", ask: "Pick a sample of what was not flagged" }] };
    return { text: `**${n} ${many} in ${ctx.scope} were not flagged${r.value ? `, worth ${r.value}` : ""}.**${flat ? `\n${flat}` : ""}\n\n**How to manage them**\n${numbers([r.watch.length ? `Look at the ${watching.toLocaleString("en-IN")} with a ${r.watchName} first.` : `None has a ${r.watchName}, so go straight to a sample.`, `Check a sample of about ${sampleSize(r.total)}, mixing the largest with random ones.`, "Download the unflagged report and keep it with your audit file."])}`, actions: [...(r.watch.length ? [{ label: `Show those with a ${r.watchName}`, go: "look" }] : []), { label: "Pick a sample", ask: "Pick a sample of what was not flagged" }, out] };
  }

  /* Returns {text, subject, actions}. actions: buttons, either {label, go: name in ctx.go} or {label, ask: question}. subject is what follow-up questions such as "how do I fix it?" refer to. */
  function reply(question, ctx, subject) {
    const q = " " + question.toLowerCase().replace(/(\d),(?=\d)/g, "$1").replace(/[?!,;:"“”]/g, " ").replace(/\s+/g, " ").trim() + " ";
    if (/\b(should|can|shall) (i|we) (buy|sell|invest|hold)\b|\b(buy|sell|hold)\b.*\b(shares?|stocks?)\b|\b(shares?|stocks?)\b.*\b(buy|sell|hold|invest)\b|good investment|share price|stock price|mutual funds?|target price|portfolio|where (to|should i) invest/.test(q))
      return { text: "I can't advise on buying, selling or investing. I can explain a company's warning signs, suggest audit checks and suggest ways the business could fix a problem. For investments, speak to a SEBI-registered adviser." };
    const want = { fix: /\b(fix|improve|improv\w*|solve|financial (suggestion|advice|help)s?|finance|suggest\w*|advice|advise|recommend\w*|prevent|avoid|reduce|better|management do)\b/.test(q), audit: /\b(audit\w*|check\w*|verify|test|procedures?|steps?|evidence|documents?|plan|checklist|investigate|do next|should i do)\b/.test(q), note: /\b(note|report|letter|memo|draft|write|observation)\b/.test(q), why: /\b(why|reasons?|explain|wrong|problems?|issues?|flagged|happened)\b/.test(q), compare: /\b(compare|vs|versus|difference|between)\b/.test(q) };

    if (/\bscores?\b/.test(q)) {
      const it = ctx && (ctx.find(question)[0] || (/\b(this|its|it|that)\b/.test(q) && (subject || ctx.selected))), any = ctx && (it || ctx.items[0] || ctx.selected);
      if (it && it.score) return { subject: it, text: `${title(it)} has an anomaly score of **${it.score} out of 100**. It is more unusual than ${it.score === "100" ? "all" : `${it.score}% of`} ${it.scoreOf}.\n\n${why(it)}` };
      return { text: any ? any.scoreHelp : "The anomaly score runs from 0 to 100. The higher it is, the more unusual the item. Upload a file to see the scores." };
    }
    const REST = /\b(un ?-?flagged|(not|never|weren t|wasn t|weren't|wasn't|isn't|aren't) (been )?flagged|non[\s-]?flagged|remaining|the rest|left ?over|normal ones|the other (payments|transactions|companies|ones))\b/;
    const aboutUnflagged = ctx && (REST.test(q) || /\bsampl\w*\b/.test(q)) && !ctx.find(question).length;
    if (aboutUnflagged && !/\b(what is|meaning of|explain) (a )?sampl/.test(q)) return aboutRest(q, ctx);
    if (/\b(fraud\w*|scam|cheat\w*|guilty|crime|illegal|stole\w*|accura\w+|trust|reliable|certain|prove[ns]?)\b/.test(q)) return { text: "A flag is a reason to check, not proof of fraud or an error. Some flags will turn out to be fine, and some problems can be missed. Confirm each one with documents before you report it." };
    if (/^ (thanks?|thank you|ok|okay|great|good job)\b/.test(q)) return { text: "You're welcome. Ask me anything else about the results." };
    if (/what (can|do) you (do|know)|who are you|how (can|do) (you|i) (help|use)|^ help $/.test(q)) return { text: `I can:\n- say what to check first and why something was flagged\n- suggest audit steps and documents to ask for\n- suggest how the business could fix a financial problem\n- help you manage what was not flagged, such as picking a sample to check\n- draft an audit note${ctx ? "" : "\n\nUpload a CSV or Excel file to ask about its results."}` };
    if (ctx) {
      const named = ctx.find(question);
      const pointed = !named.length && /\b(this|it|its|that|selected|they|their|them)\b/.test(q) ? (/\b(this (payment|company|one|item|row|entry)|selected)\b/.test(q) && ctx.selected) || subject || ctx.selected : null, it = named[0] || pointed;
      if (named.length > 1 && (want.compare || ctx.kind === "companies")) return { subject: named[0], text: named.slice(0, 3).map(i => `${title(i)}: ${i.flagged ? `${i.risk.toLowerCase()} risk` : "not flagged"}\n${why(i)}`).join("\n\n") };
      if (it && !/\b(file|all|every|overall|summary|summar\w+)\b/.test(q)) {
        const same = named.length > 1 ? `\n\n${named.length - 1} more flagged ${thing(ctx, named.length - 1)} for ${it.name} ${named.length === 2 ? "is" : "are"} in the list.` : "";
        if (want.note) return { subject: it, text: note(it, ctx) };
        const head = `${title(it)} is ${it.flagged ? `**${it.risk.toLowerCase()} risk**` : "**not flagged**"}.`;
        if (!it.flags.length) return { subject: it, text: `${head} ${ctx.kind === "payments" ? "No test was triggered." : "Nothing in its figures needs special attention."} Normal checks are enough.` };
        if (want.fix && want.audit) return { subject: it, text: `${head}\n${why(it)}\n\n**Audit suggestions**\n${numbers(checks(it).slice(0, 5))}\n\n**Financial suggestions**\n${bullets(fixes(it).slice(0, 5))}\n\n${CARE}${same}` };
        if (want.fix) return { subject: it, text: `**Financial suggestions for ${it.name}**\n${it.flags.slice(0, 4).map(f => `**${f.title}**\n${bullets(advice(f).fix)}`).join("\n")}\n\n${CARE}${same}` };
        if (want.audit && !want.why) return { subject: it, text: `**What to check for ${it.name}**\n${numbers(checks(it))}${same}` };
        return { subject: it, text: `${head}\n${why(it)}\n\n**Check first:** ${checks(it)[0]}\n**Suggestion:** ${fixes(it)[0] || "Ask management to explain it."}${same}` };
      }
      if (/\b(first|start|begin|priorit\w+|most (risky|serious|important|unusual)|top|worst|biggest|highest)\b/.test(q)) {
        if (!ctx.items.length) return { text: `Nothing was flagged in ${ctx.file}. Check a random sample of the ${thing(ctx, 2)}, with more from the largest amounts.` };
        return { subject: ctx.items[0], text: `${ctx.items.length === 1 ? "Start with this one" : `Start with these ${Math.min(5, ctx.items.length)}`}:\n${numbers(ctx.items.slice(0, 5).map(i => `${title(i)}: ${i.flags[0] ? i.flags[0].text : "unusual overall."}`))}\n\nBegin with ${ctx.items[0].name}: ${(checks(ctx.items[0])[0] || "confirm its figures.").replace(/^./, c => c.toLowerCase())}` };
      }
    }
    const kind = ctx && ctx.kind === "payments" ? 1 : 0, all = Object.entries(GUIDE), hit = !/\b(summar\w+|overview|this file|how many)\b/.test(q) && (all.find(([, g]) => (ctx ? !!g.pay === !!kind : true) && g.words.test(q)) || all.find(([, g]) => g.words.test(q)));
    const topic = TOPICS.find(([re]) => re.test(q));
    if (topic && !(hit && ctx && ctx.items.some(i => i.flags.some(f => f.title === hit[0])))) return { text: topic[1] };
    if (hit) {
      const [name, g] = hit, mine = ctx ? ctx.items.filter(i => i.flags.some(f => f.title === name)) : [], steps = mine.length ? mine[0].flags.find(f => f.title === name).steps : g.check || (Object.values(root.ExpenseGuardRedFlags.TESTS).find(t => t[0] === name) || [, , []])[2];
      return { subject: mine[0], text: `**${name}:** ${g.mean}${ctx ? `\n\n${mine.length ? `Found in ${mine.length} flagged ${thing(ctx, mine.length)}: ${uniq(mine.map(i => i.name)).slice(0, 6).join(", ")}${mine.length > 6 ? " and others" : ""}.` : "None of the flagged items in this file have it."}` : ""}${steps.length ? `\n\n**Audit suggestions**\n${numbers(steps)}` : ""}\n\n**Financial suggestions**\n${bullets(g.fix)}` };
    }
    if (ctx && (want.fix || want.audit || want.note || want.why || /\b(summar\w+|overview|results?|how many|file|found|flags?|risky|unusual|inappropriate)\b/.test(q))) {
      const reasons = topReasons(ctx), n = ctx.items.length; if (!n) return { text: `Nothing was flagged in the ${ctx.checked.toLocaleString("en-IN")} ${thing(ctx, ctx.checked)} checked. That does not prove everything is correct, so still check a random sample.` };
      const head = `**${n.toLocaleString("en-IN")} of ${ctx.checked.toLocaleString("en-IN")}** ${thing(ctx, ctx.checked)} in ${ctx.scope} ${n === 1 ? "was" : "were"} flagged, ${ctx.high} of them high risk.`, main = reasons.slice(0, 4).map(([t, c]) => `${t} (${c})`);
      const flagOf = t => ctx.items.flatMap(i => i.flags).find(f => f.title === t);
      if (want.fix && !want.audit) return { text: `${head} The main problems and what the business can do:\n${reasons.slice(0, 4).map(([t]) => `**${t}**\n${bullets(advice({ title: t }).fix.slice(0, 2))}`).join("\n")}\n\n${CARE}` };
      if (want.audit || want.note) return { text: `${head}\n\n**${want.note ? "Points for your report" : "Audit plan"}**\n${numbers(reasons.slice(0, 5).map(([t]) => `**${t}:** ${flagOf(t).steps[0]}`))}\n\nFinish the high-risk items first, and record the evidence for each one.` };
      return { text: `${head}\n\n**Main reasons**\n${bullets(main)}\n\n**Most serious:** ${ctx.items.slice(0, 3).map(i => i.name).join(", ")}. Ask me about any of them by name.` };
    }
    if (/^ (hi|hello|hey|namaste|good (morning|afternoon|evening))\b/.test(q)) return { text: ctx ? "Hello. Ask me what to check first, why something was flagged, or how the business could fix it." : "Hello. Upload a file and I can explain what was flagged. You can also ask general audit and finance questions." };
    if (!ctx && (want.audit || want.fix || want.why || /\b(help|can you|do you)\b/.test(q))) return { text: "Upload a CSV or Excel file first, and I can suggest what to check and how to fix the problems found. Until then, try a general question, such as how to audit cash payments or what materiality means." };
    return { text: "I don't have a built-in answer for that. Try asking what to check first, why a name was flagged, how to fix a problem, or for an audit note.", unknown: true };
  }

  /* Safe, minimal formatting: paragraphs, bullets, numbers and bold. */
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function format(text) {
    let html = "", list = ""; const bold = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>"), close = () => { if (list) html += `</${list}>`; list = ""; };
    for (const raw of text.split("\n")) { const line = raw.trim(), m = line.match(/^(?:([-•*])|(\d+)[.)])\s+(.*)$/); if (!line) { close(); continue; }
      if (m) { const tag = m[1] ? "ul" : "ol"; if (list !== tag) { close(); html += `<${tag}>`; list = tag; } html += `<li>${bold(m[3])}</li>`; } else { close(); html += `<p>${bold(line.replace(/^#+\s*/, ""))}</p>`; } }
    close(); return html;
  }

  /* A different greeting each time the chat is opened. time counts the openings, from 1. */
  function greeting(c, name, time, hour = new Date().getHours()) {
    const day = hour >= 4 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening", what = c && c.kind === "companies" ? "companies" : "payments";
    const list = !c ? [day, "What's next?", "Where should we start?", "What would you like to check?"] : [`Ready to review your ${what}?`, c.items.length ? "Shall we go through what was flagged?" : "Nothing was flagged. What next?", "What should we check first?", "Where should we start?"];
    const text = list[(Math.max(time, 1) - 1) % list.length], end = text.endsWith("?") ? "?" : ""; return name ? `${end ? text.slice(0, -1) : text}, ${name}${end}` : text;
  }

  /* context(): current results or null. forAi(): the results to send, with a hide/show pair for private names. */
  function create({ context, forAi }) {
    const $ = id => document.getElementById(id), box = $("bot"), log = $("bot-log"); let turns = [], subject = null, seen = null, ai = false, busy = null, fileKey = "", models = [], model = "fast", person = "", opened = 0;
    const add = (who, html) => { const d = document.createElement("div"); d.className = "msg " + who; d.innerHTML = html; log.append(d); log.scrollTop = log.scrollHeight; return d; };
    function chips() {
      const c = context(), i = c && (c.selected || c.items[0]);
      const list = !c ? ["How do I audit cash payments?", "What is materiality?", "How can a business improve cash flow?"] : i ? ["What should I check first?", i.flagged ? `Why was ${i.name} flagged?` : `What should I check for ${i.name}?`, `Financial suggestions for ${i.name}`, `Write an audit note for ${i.name}`, "How do I manage what was not flagged?", "Summarise this file"] : ["Summarise this file", "How do I manage what was not flagged?"];
      $("bot-chips").innerHTML = list.map(t => `<button type="button">${esc(t)}</button>`).join(""); box.classList.toggle("fresh", log.children.length < 2);
    }
    function refresh() {   // a new file starts a new conversation
      const c = context(), k = c ? c.file + c.checked : ""; if (k !== fileKey || !log.children.length) { fileKey = k; turns = []; subject = seen = null; log.innerHTML = ""; add("bot hello", `<span class="star" aria-hidden="true"></span><h3>${esc(greeting(c, person, opened))}</h3>` + format(c ? `I have the results for **${c.file}**: ${c.items.length.toLocaleString("en-IN")} of ${c.checked.toLocaleString("en-IN")} ${thing(c, c.checked)} flagged. Ask me for audit or financial suggestions.` : "I can give audit and financial suggestions. Upload a file to ask about its results, or ask a general question.")); }
      if (c && c.selected && c.selected.id !== seen) { seen = c.selected.id; subject = c.selected; }
      $("bot-file").textContent = c ? `Using '${c.file}'` : "No file uploaded yet"; $("bot-file").className = c ? "on" : "";
      $("bot-live").textContent = ai ? "Powered by Gemini" : "Gemini is not connected yet. Using the built-in guide."; $("bot-live").className = ai ? "on" : ""; $("bot-about").textContent = ai ? "Your questions and part of the results, flagged and not flagged, are sent to Gemini, Google's AI. Vendor names are replaced with codes. On Google's free plan, Google may use what is sent to improve its products." : "Answers come from your results and a built-in audit guide. Nothing is sent anywhere."; chips();
    }
    const show = open => { if (open && box.hidden) { opened++; if (log.children.length < 2) log.innerHTML = ""; } box.hidden = !open; $("bot-open").setAttribute("aria-expanded", open); if (open) { refresh(); $("bot-input").focus(); } else $("bot-open").focus(); };

    /* The model menu. The choice is kept in this browser. */
    const named = id => models.find(m => m.id === id), menu = (open, back) => { $("bot-models").hidden = !open; $("bot-model").setAttribute("aria-expanded", open); if (open) $("bot-models").querySelector("[aria-checked=true]").focus(); else if (back) $("bot-model").focus(); };
    function drawModels() {
      $("bot-pick").hidden = !ai || models.length < 2; if ($("bot-pick").hidden) return; if (!named(model)) model = models[0].id;
      $("bot-model").firstElementChild.textContent = named(model).label; $("bot-model").setAttribute("aria-label", `Model: ${named(model).label}. Change model`);
      $("bot-models").innerHTML = models.map(m => `<button type="button" role="menuitemradio" tabindex="-1" aria-checked="${m.id === model}" data-model="${esc(m.id)}"><strong>${esc(m.label)}</strong><small>${esc(m.about)}</small><small>${esc(m.name)}</small></button>`).join("");
    }
    $("bot-model").addEventListener("click", () => menu($("bot-models").hidden));
    $("bot-models").addEventListener("click", e => { const b = e.target.closest("[data-model]"); if (!b) return; model = b.dataset.model; try { localStorage.setItem("expenseguard:model", model); } catch {} drawModels(); menu(false, true); });
    $("bot-pick").addEventListener("keydown", e => {
      if ($("bot-models").hidden) return; const all = [...$("bot-models").children], at = all.indexOf(document.activeElement), to = { ArrowDown: at + 1, ArrowUp: at - 1 + all.length, Home: 0, End: all.length - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); all[to % all.length].focus(); } else if (e.key === "Escape") { e.stopPropagation(); menu(false, true); } else if (e.key === "Tab") menu(false);
    });
    document.addEventListener("click", e => { if (!$("bot-models").hidden && !e.target.closest("#bot-pick")) menu(false); });
    const sending = on => { box.classList.toggle("working", on); $("bot-send").classList.toggle("busy", on); $("bot-send").setAttribute("aria-label", on ? "Stop" : "Send"); };
    async function viaAi(question, bubble) {
      const c = context(), { results, hide, back } = forAi(question), stop = new AbortController(), chosen = model; let by = chosen; busy = stop; sending(true); let text = "";
      try {
        const res = await fetch("api/chat", { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: chosen, results: c ? results : null, messages: [...turns.slice(-12), { role: "user", text: question }].map(t => ({ role: t.role, text: hide(t.text) })) }) });
        if (res.status === 401) { location.assign("/login"); return null; } if (!res.ok) throw new Error((await res.json()).error || "The AI service returned an error.");
        const reader = res.body.getReader(), decode = new TextDecoder(); let rest = "", done = false;
        for (;;) { const part = await reader.read(); if (part.done) break; rest += decode.decode(part.value, { stream: true }); const lines = rest.split("\n"); rest = lines.pop();
          for (const l of lines) { if (!l) continue; const m = JSON.parse(l); if (m.error) throw new Error(m.error); if (m.done) done = true; if (m.model) by = m.model; if (m.text) { text += m.text; bubble.innerHTML = format(back(text)); log.scrollTop = log.scrollHeight; } } }
        if (!done) throw new Error("The answer was cut off. Ask again.");
        if (by !== chosen && named(by) && named(chosen)) bubble.insertAdjacentHTML("beforeend", `<p class="by">${esc(named(chosen).label)} did not respond, so ${esc(named(by).label)} answered this.</p>`); return back(text);
      } catch (e) {
        if (e.name === "AbortError") { bubble.innerHTML = format((back(text) || "") + "\n\nStopped."); return text ? back(text) : null; }
        bubble.innerHTML = `<p class="bad">${esc(e instanceof TypeError || e instanceof SyntaxError ? "The assistant could not be reached." : e.message)}</p><div class="acts"><button type="button">Try again</button></div>`; bubble.querySelector("button").addEventListener("click", () => ask(question)); bubble.failed = true; return null;
      } finally { busy = null; sending(false); }
    }
    /* The built-in guide answers at once. A short pause shows that it is working, and can be stopped. */
    async function moment() { const stop = new AbortController(); busy = stop; sending(true); await new Promise(done => { setTimeout(done, 1100); stop.signal.addEventListener("abort", done); }); busy = null; sending(false); return !stop.signal.aborted; }
    async function ask(question) {
      question = question.trim().slice(0, 1000); if (!question || busy) return; refresh(); add("me", `<p>${esc(question)}</p>`); $("bot-input").value = "";
      const bubble = add("bot", `<div class="think" role="status"><p>${context() ? "Looking through your results" : "Thinking"}</p><i></i><i></i><i></i></div>`), own = reply(question, context(), subject); let text;
      if (ai) text = await viaAi(question, bubble); else { if (await moment()) { text = own.text; bubble.innerHTML = format(text); } else { bubble.innerHTML = "<p>Stopped.</p>"; return; } if (!bubble.isConnected) return; }
      if (own.subject) subject = own.subject;
      if (own.actions && own.actions.length && !bubble.failed) { const row = document.createElement("div"); row.className = "acts"; own.actions.forEach(a => { const b = document.createElement("button"); b.type = "button"; b.textContent = a.label; b.addEventListener("click", () => { const c = context(); if (a.ask) ask(a.ask); else if (c && c.go[a.go]) { c.go[a.go](); if (!a.go.startsWith("export") && innerWidth <= 1000) show(false); } }); row.append(b); }); bubble.append(row); }
      if (text) turns.push({ role: "user", text: question }, { role: "assistant", text }); bubble.scrollIntoView({ block: "nearest" }); if (bubble.offsetHeight > log.clientHeight) log.scrollTop = bubble.offsetTop - log.offsetTop - 8; chips();
    }
    $("bot-open").addEventListener("click", () => show(box.hidden)); $("bot-shut").addEventListener("click", () => show(false));
    box.addEventListener("keydown", e => { if (e.key === "Escape") show(false); });
    $("bot-form").addEventListener("submit", e => { e.preventDefault(); if (busy) busy.abort(); else ask($("bot-input").value); });
    $("bot-chips").addEventListener("click", e => { if (e.target.tagName === "BUTTON") ask(e.target.textContent); });
    document.addEventListener("click", e => { const b = e.target.closest("[data-ask]"); if (b) { document.body.classList.remove("open-detail"); show(true); ask(b.dataset.ask); } });
    return { connected(on, list) { ai = on; models = list || []; try { model = localStorage.getItem("expenseguard:model") || model; } catch {} drawModels(); if (!box.hidden) refresh(); }, changed() { if (!box.hidden) refresh(); }, meet(name) { person = name.split(" ")[0]; if (log.children.length < 2) log.innerHTML = ""; if (!box.hidden) refresh(); } };
  }
  root.ExpenseGuardAssistant = { create, greeting, reply, format, pick, sampleSize };
})(typeof window !== "undefined" ? window : globalThis);
