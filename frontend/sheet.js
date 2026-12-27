/* Reads CSV, Excel (.xlsx) and web-table files in the browser, a piece at a time, so that files up to 500 MB fit in memory. No library needed. */
(function (root) {
  "use strict";
  const LIMIT = 500 * 1024 * 1024, HEAD = 3000, PIECE = 4e6;
  const later = () => new Promise(done => setTimeout(done, 0));
  /* A short text cut from a big one keeps the big one in memory. This makes a separate copy. */
  const copy = s => (s.length < 13 ? s : (s + " ").slice(0, -1));

  /* ---------- text files ---------- */
  /* Separated text with quotes. push(text, last) returns the rows completed so far. */
  function parser(mark) {
    const M = mark.charCodeAt(0); let buf = "";
    return function push(text, last) {
      buf = buf ? buf + text : text; const n = buf.length, rows = []; let i = 0, start = 0, row = [];
      if (n > 64e6 + text.length) throw new Error("This file could not be split into rows. Check for a quotation mark that is never closed.");
      scan: while (i < n) {
        let j = i, c = 0, value;
        while (j < n && ((c = buf.charCodeAt(j)) === 32 || c === 160 || c === 0xfeff || (c === 9 && M !== 9))) j++;
        if (j < n && c === 34) {
          let k = j + 1, quoted = true; value = "";
          for (;;) {
            if (quoted) {
              const q = buf.indexOf('"', k);
              if (q < 0) { if (!last) break scan; value += buf.slice(k); k = n; break; }
              if (q + 1 >= n && !last) break scan;
              if (buf.charCodeAt(q + 1) === 34) { value += buf.slice(k, q + 1); k = q + 2; } else { value += buf.slice(k, q); k = q + 1; quoted = false; }
            } else {
              if (k >= n) break; const d = buf.charCodeAt(k); if (d === M || d === 10 || d === 13) break;
              if (d === 34 && !value.trim()) { value = ""; quoted = true; } else value += buf[k];
              k++;
            }
          }
          j = k;
        } else { while (j < n && (c = buf.charCodeAt(j)) !== M && c !== 10 && c !== 13) j++; value = buf.slice(i, j); }
        if (j >= n) { if (!last) break; if (value || row.length) { row.push(value); rows.push(row); } row = []; i = start = n; break; }
        c = buf.charCodeAt(j);
        if (c === M) { row.push(value); i = j + 1; continue; }
        if (c === 13) { if (j + 1 >= n && !last) break; if (buf.charCodeAt(j + 1) === 10) j++; }
        row.push(value); rows.push(row); row = []; i = start = j + 1;
      }
      if (last && row.length) { row.push(""); rows.push(row); }
      buf = last ? "" : buf.slice(start); return rows;
    };
  }
  function markOf(text) {
    const head = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 30);
    return [",", ";", "\t", "|"].map(m => [m, head.filter(l => l.split(m).length > 2).length]).sort((a, b) => b[1] - a[1])[0][0];
  }
  function parseText(text) { text = text.replace(/^\uFEFF/, ""); return parser(markOf(text))(text, true); }

  /* The text of a file in pieces. at(bytes read) reports progress. */
  async function* pieces(blob, encoding, at) {
    const reader = blob.stream().getReader(), decode = new TextDecoder(encoding); let held = [], size = 0, done = 0;
    try {
      for (;;) {
        const part = await reader.read(); if (part.value) { held.push(decode.decode(part.value, { stream: true })); size += part.value.length; done += part.value.length; }
        if (part.done) { held.push(decode.decode()); yield held.join(""); return; }
        if (size >= PIECE) { const text = held.join(""); held = []; size = 0; if (at) at(done); yield text; }
      }
    } finally { reader.cancel().catch(() => {}); }
  }

  /* ---------- Excel files ---------- */
  const BROKEN = "This Excel file could not be read. Save it again as .xlsx or CSV.";
  async function unzip(file) {
    const tail = new DataView(await file.slice(Math.max(0, file.size - 66000)).arrayBuffer()), from = Math.max(0, file.size - 66000); let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error(BROKEN);
    let count = tail.getUint16(e + 10, true), start = tail.getUint32(e + 16, true); const big = (v, p) => Number(v.getBigUint64(p, true));
    if ((start === 0xffffffff || count === 0xffff) && e >= 20 && tail.getUint32(e - 20, true) === 0x07064b50) { const p = big(tail, e - 12), v = new DataView(await file.slice(p, p + 56).arrayBuffer()); count = big(v, 32); start = big(v, 48); }
    const v = new DataView(await file.slice(start, from + e).arrayBuffer()), files = new Map(); let p = 0;
    for (; count > 0 && p + 46 <= v.byteLength; count--) {
      const len = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), f = { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) };
      for (let x = p + 46 + len, end = x + extra; x + 4 <= end; x += 4 + v.getUint16(x + 2, true)) if (v.getUint16(x, true) === 1) { let y = x + 4; if (v.getUint32(p + 24, true) === 0xffffffff) y += 8; if (f.size === 0xffffffff) { f.size = big(v, y); y += 8; } if (f.at === 0xffffffff) f.at = big(v, y); }
      files.set(new TextDecoder().decode(new Uint8Array(v.buffer, p + 46, len)), f); p += 46 + len + extra + v.getUint16(p + 32, true);
    }
    const open = async name => {
      const f = files.get(name); if (!f) return null;
      const h = new DataView(await file.slice(f.at, f.at + 30).arrayBuffer()), at = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), body = file.slice(at, at + f.size);
      return f.method === 0 ? body : { stream: () => body.stream().pipeThrough(new DecompressionStream("deflate-raw")) };
    };
    return { open, async xml(name) { const f = await open(name); return f && new DOMParser().parseFromString(await new Response(f.stream()).text(), "application/xml"); } };
  }
  const all = (n, t) => [...n.getElementsByTagNameNS("*", t)];
  const column = ref => { let s = 0; for (let i = 0; i < ref.length; i++) { const c = ref.charCodeAt(i); if (c > 64 && c < 91) s = s * 26 + c - 64; } return s - 1; };
  const SIGNS = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
  const plain = s => { if (s.includes("\r")) s = s.replace(/\r\n?/g, "\n"); return copy(s.includes("&") ? s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : SIGNS[n] ?? m)) : s); };
  const attribute = (s, name) => { const m = s.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)); return m ? m[1] ?? m[2] : null; };
  const words = s => { if (/<(?:\w+:)?rPh\b/.test(s)) s = s.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, ""); let out = ""; for (const m of s.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)) out += m[1]; return plain(out); };
  /* Calls each(attributes, content) for every <tag> in a large XML part. */
  async function blocks(part, tag, at, each) {
    const block = new RegExp(`<(?:\\w+:)?${tag}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${tag}>)`, "g"), opening = new RegExp(`<(?:\\w+:)?${tag}[\\s>/]`); let buf = "";
    for await (const text of pieces(part, "utf-8", at)) { buf += text; let end = 0, m; block.lastIndex = 0; while ((m = block.exec(buf))) { each(m[1] || "", m[2] || ""); end = block.lastIndex; } if (!end) { end = buf.search(opening); if (end < 0) end = Math.max(0, buf.lastIndexOf("<")); } buf = buf.slice(end); await later(); }
  }

  async function readXlsx(file, progress) {
    if (!(file instanceof Blob)) file = new Blob([file]); const say = progress || (() => {}), zip = await unzip(file), book = await zip.xml("xl/workbook.xml"), rels = await zip.xml("xl/_rels/workbook.xml.rels");
    if (!book || !rels) throw new Error(BROKEN);
    const styles = await zip.xml("xl/styles.xml"), strings = await zip.open("xl/sharedStrings.xml"), shared = [];
    if (strings) await blocks(strings, "si", null, (a, s) => shared.push(words(s)));
    const custom = new Map(styles ? all(styles, "numFmt").map(f => [f.getAttribute("numFmtId"), f.getAttribute("formatCode").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")]) : []);
    const xfs = styles ? all(styles, "cellXfs")[0] : null, dates = xfs ? [...xfs.children].map(x => { const id = x.getAttribute("numFmtId"); return (+id >= 14 && +id <= 17) || +id === 22 || /[dy]/i.test(custom.get(id) || ""); }) : [];
    const shift = all(book, "workbookPr").some(w => /^(1|true)$/.test(w.getAttribute("date1904") || "")) ? 1462 : 0, days = new Map();
    const day = raw => { let d = days.get(raw); if (!d) { d = new Date(Math.round((+raw + shift - 25569) * 864e5)).toISOString().slice(0, 10); if (days.size < 1e5) days.set(raw, d); } return d; };
    const target = new Map(all(rels, "Relationship").map(r => [r.getAttribute("Id"), r.getAttribute("Target")]));
    for (const sheet of all(book, "sheet")) {
      const id = [...sheet.attributes].find(a => a.localName === "id" && a.prefix), t = id && target.get(id.value); if (!t) continue;
      const part = await zip.open(t.startsWith("/") ? t.slice(1) : "xl/" + t); if (!part) continue;
      const rows = []; let used = 0; const cell = /<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
      await blocks(part, "row", null, (a, s) => {
        const cells = []; let m; cell.lastIndex = 0;
        while ((m = cell.exec(s))) {
          const about = m[1] || "", inner = m[2] || "", ref = /\sr="([A-Z]+)\d+"/.exec(about), i = ref ? column(ref[1]) : cells.length, type = attribute(about, "t"), v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner), raw = v ? plain(v[1]) : "";
          while (cells.length < i) cells.push("");
          cells[i] = type === "s" ? shared[+raw] || "" : type === "inlineStr" ? words(inner) : type === "e" ? "" : !type || type === "n" ? (raw && dates[+attribute(about, "s")] ? day(raw) : raw) : raw;
        }
        const at = +(attribute(a, "r") || rows.length + 1) - 1; if (at > 2e6) return; while (rows.length < at) rows.push([]); rows[at] = cells; if (cells.some(Boolean)) used++;
        if (!(at & 16383)) say(Math.min(0.99, at / 1048576), at);
      });
      if (used > 1) return rows;
    }
    throw new Error("No sheet in this workbook has any rows.");
  }

  /* ---------- any file ---------- */
  /* Rows already in memory. */
  const fromRows = rows => ({ head: rows.slice(0, HEAD), async* rows(keep) { yield rows.filter(keep); }, async each(fn, progress) { for (let i = 0; i < rows.length; i++) { fn(rows[i], i); if (!((i + 1) & 16383)) { if (progress) progress(i / rows.length); await later(); } } } });

  /* Goes by content, because banks often name web tables or text files .xls. Returns the first rows and a way to go through all of them:
     {head, each(fn(row, index), progress(0 to 1))}. Text files are read again each time, so their rows never all sit in memory. */
  async function open(file, progress) {
    if (file.size > LIMIT) throw new Error("This file is larger than 500 MB. Split it into smaller periods.");
    if (!file.size) throw new Error("This file is empty.");
    const b = new Uint8Array(await file.slice(0, 1e6).arrayBuffer());
    if (b[0] === 0x50 && b[1] === 0x4b) return fromRows(await readXlsx(file, progress));
    if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error("This is an old or password-protected Excel file. Open it in Excel and save it as .xlsx without a password.");
    if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44) throw new Error("PDF files cannot be read. Export the ledger as Excel or CSV.");
    let encoding = b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : "utf-8";
    if (/<table[\s>]/i.test(new TextDecoder(encoding).decode(b))) {
      if (file.size > 40e6) throw new Error("This is a web page saved as Excel, and it is too large to read. Open it in Excel and save it as .xlsx or CSV.");
      let text = new TextDecoder(encoding).decode(await file.arrayBuffer()); if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(await file.arrayBuffer());
      const tables = [...new DOMParser().parseFromString(text, "text/html").querySelectorAll("table")].map(t => [...t.rows].map(r => [...r.cells].map(c => c.textContent.trim())));
      return fromRows(tables.sort((x, y) => y.length - x.length)[0]);
    }
    for await (const text of pieces(file, encoding, done => progress && progress(done / file.size))) if (text.includes("\uFFFD")) { encoding = "windows-1252"; break; }
    let mark = null, head = null;
    for await (const text of pieces(file, encoding)) { mark = markOf(text.replace(/^\uFEFF/, "").slice(0, 2e6)); head = parser(mark)(text, file.size < PIECE).slice(0, HEAD); break; }
    return { head, async* rows(keep) {   // the rows that keep(row, index) wants, in groups
      const push = parser(mark); let i = 0; for await (const text of pieces(file, encoding)) yield push(text, false).filter(r => keep(r, i++)); yield push("", true).filter(r => keep(r, i++));
    }, async each(fn, report) {
      const push = parser(mark); let i = 0;
      const pass = rows => { for (const r of rows) fn(r, i++); };
      for await (const text of pieces(file, encoding, done => report && report(done / file.size))) { pass(push(text, false)); await later(); }
      pass(push("", true));
    } };
  }
  /* Every row at once, for small files and tests. */
  async function readFile(file) { const rows = []; await (await open(file)).each(r => rows.push(r)); return rows; }
  root.ExpenseGuardSheet = { open, readFile, readXlsx, parseText, parser, copy };
})(typeof window !== "undefined" ? window : globalThis);
