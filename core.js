/* Правилата на речника: проверка на отговори, повторение като в Anki, подреждане, четене на файлове.
   Същите правила като в програмата за Windows (rechnik.py). Без интерфейс. */
(function (root) {
  "use strict";

  const nfc = s => s.normalize("NFC");
  const nfd = s => s.normalize("NFD");
  const collapse = s => s.replace(/\s+/g, " ");
  const isLetter = ch => /\p{L}/u.test(ch);
  const noBrackets = s => s.replace(/\(.*?\)/g, " ");
  const meets = (a, b) => { for (const x of a) if (b.has(x)) return true; return false; };

  function strip(s, chars) {
    let i = 0, j = s.length;
    while (i < j && chars.includes(s[i])) i++;
    while (j > i && chars.includes(s[j - 1])) j--;
    return s.slice(i, j);
  }

  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  // ---------------------------------------------------------------- подреждане и търсене
  function sortKey(word) {
    let out = "";
    for (const ch of word.trim().toLowerCase()) {
      const base = nfd(ch)[0];
      out += /[a-z]/i.test(base) ? base : ch;
    }
    return out;
  }
  const searchKey = word => sortKey(word).replace(/\u0307/g, "").replace(/ı/g, "i");

  const TURKISH = "abcçdefgğhıijklmnoöpqrsştuüvwxyz";
  const isTurkish = words => words.some(w => /[ğışĞİŞ]/.test(w));

  function alphaKey(word, turkish) {
    let w = nfc(word.trim());
    w = turkish ? w.replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase() : sortKey(w);
    const out = [];
    for (let ch of w) {
      if (turkish && !TURKISH.includes(ch)) {
        const base = nfd(ch)[0];
        if (TURKISH.includes(base)) ch = base;
      }
      if (turkish && TURKISH.includes(ch)) out.push([1, TURKISH.indexOf(ch)]);
      else out.push([isLetter(ch) ? 2 : 0, ch.codePointAt(0)]);
    }
    return out;
  }
  function compareKeys(a, b) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const d = a[i][0] - b[i][0] || a[i][1] - b[i][1];
      if (d) return d;
    }
    return a.length - b.length;
  }
  function firstLetter(word, turkish) {
    let ch = [...word.trim()][0] || "";
    if (!ch || !isLetter(ch)) return "#";
    if (turkish) ch = { "i": "İ", "ı": "I", "â": "A", "Â": "A" }[ch] || ch;
    return ch.toUpperCase();
  }

  // ---------------------------------------------------------------- двойки от текст и таблици
  const SEPARATORS = [/\t+/, /\s+[—–-]\s+/, /\s*=\s*/, /\s+:\s+/, /\s*;\s*/, /\s*\|\s*/, /\s{2,}/,
    /:\s+/, /\s+[—–-](?=\S)/, /(?<=\S)[—–-]\s+/, /[—–]/];

  function clean(s) {
    s = nfc(collapse(s || "").trim());
    return s.length > 1 ? strip(s, " .,;•·*-–—").trim() : s;
  }
  function splitLine(line) {
    line = line.trim().replace(/^(\d+[.)]\s*|[•·*▪-]\s+)/, "");
    if (!line) return null;
    for (const sep of SEPARATORS) {
      const m = sep.exec(line);
      if (!m) continue;
      const a = clean(line.slice(0, m.index)), b = clean(line.slice(m.index + m[0].length));
      if (a && b) return [a, b];
    }
    return null;
  }
  function pairsFromLines(lines, skipped) {
    const out = [];
    for (const line of lines) {
      const p = splitLine(line);
      if (p) out.push(p);
      else if (line.trim()) skipped.push(line.trim());
    }
    return out;
  }
  function pairsFromRows(rows, skipped) {
    rows = rows.map(r => r.map(clean)).filter(r => r.some(Boolean));
    if (rows.length && rows[0].length >= 3) {                 // колона с номера
      const first = rows.map(r => r[0]).filter(Boolean);
      if (first.length && first.filter(c => /^\d+$/.test(c)).length >= 0.7 * first.length)
        rows = rows.map(r => r.slice(1));
    }
    rows = rows.filter(r => r.some(Boolean));
    const third = rows.filter(r => r.length === 4 && r[2] && r[3]).map(r => r[2]);
    const double = third.length > 0 && third.length >= 0.5 * rows.length
      && third.reduce((n, t) => n + t.length, 0) / third.length <= 25;
    const out = [];
    for (const r of rows) {
      const cells = r.filter(Boolean);
      if (cells.length > 1 && new Set(cells).size === 1) continue;       // слята заглавна клетка
      if (double && r.length === 4) {
        for (const [a, b] of [[r[0], r[1]], [r[2], r[3]]]) if (a && b) out.push([a, b]);
      } else if (cells.length >= 2) out.push([cells[0], cells[1]]);
      else out.push(...pairsFromLines(cells, skipped));
    }
    return out;
  }
  const splitLines = text => text.split(/\r\n|\r|\n|\v|\f/);

  function parseCsv(text, delim) {
    const rows = [];
    let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"' && !cell) quoted = true;
      else if (c === delim) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function pairsFromText(text, isCsv, skipped) {
    if (isCsv) {
      const count = c => splitLines(text).filter(l => l.includes(c)).length;
      const delim = [";", "\t", ","].reduce((best, c) => count(c) > count(best) ? c : best, ";");
      if (text.includes(delim)) return pairsFromRows(parseCsv(text, delim), skipped);
    }
    return pairsFromLines(splitLines(text), skipped);
  }

  // ---------------------------------------------------------------- проверка на отговори за думи
  function caseForms(s) {
    s = nfc(s).replace(/’/g, "'").replace(/İ/g, "i");
    return new Set([s, s.replace(/I/g, "ı")].map(x => collapse(x.toLowerCase().replace(/ё/g, "е")).trim()));
  }
  function answerForms(s) {
    s = nfc(noBrackets(s)).replace(/’/g, "'").replace(/[^\p{L}\p{N}_\s'-]/gu, " ");
    return new Set([...caseForms(s)].filter(Boolean));
  }
  function variants(text) {
    const out = new Set([...answerForms(text), ...answerForms(text.replace(/[()]/g, " "))]);
    for (const part of noBrackets(text).split(/[,;/]/)) for (const f of answerForms(part)) out.add(f);
    return out.size ? out : caseForms(text);
  }
  function isCorrect(answer, accepted) {
    const f = answerForms(answer);
    return meets(f.size ? f : caseForms(answer), accepted);
  }
  const UNCLEAR = "неясно";
  const askable = e => !!e.a.trim() && !!e.b.trim() && e.b.trim().toLowerCase() !== UNCLEAR;

  function meanings(text) {
    const out = new Set();
    for (const part of text.replace(/\(\s*-[^)]*\)/g, " ").split(/[,;/](?![^(]*\))/))
      for (const x of caseForms(part)) out.add(strip(x, " .?!"));
    out.delete(""); out.delete(UNCLEAR);
    return out;
  }
  const sides = d => d === "ab" ? ["a", "b"] : ["b", "a"];
  const altsOf = (e, side) => (e.alt && e.alt[side]) || [];

  function translations(e, d, entries) {
    const [key, other] = sides(d), src = meanings(e[key]);
    const same = [e, ...entries.filter(x => x !== e && meets(meanings(x[key]), src))];
    return same.flatMap(x => [x[other], ...altsOf(x, other)]);
  }
  function distance(a, b) {
    a = [...a]; b = [...b];
    let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
        if (prev2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        row.push(v);
      }
      prev2 = prev; prev = row;
    }
    return prev[prev.length - 1];
  }
  const allowedTypos = w => w.length <= 3 ? 0 : w.length <= 6 ? 1 : w.length <= 11 ? 2 : 3;
  const letters = s => [...s].sort().join("");

  /* ["ok"], ["near", предложение], ["other", значение на написаната дума] или ["wrong"] */
  function judge(answer, e, d, entries) {
    const texts = translations(e, d, entries), accepted = new Set();
    for (const s of texts) for (const v of variants(s)) accepted.add(v);
    const parts = noBrackets(answer).split(/[,;/]/).filter(p => p.trim());
    if (isCorrect(answer, accepted) || (parts.length > 1 && parts.every(p => isCorrect(p, accepted)))) return ["ok"];
    const [key, other] = sides(d);
    for (const x of entries) if (isCorrect(answer, variants(x[other]))) return ["other", x[key]];
    let best = null;
    for (const s of texts) {
      const plain = noBrackets(s);
      for (let part of [...plain.split(/[,;/]/), plain]) {
        part = strip(collapse(part), " .?!");
        for (const w of answerForms(part)) for (const a of answerForms(answer)) {
          const x = searchKey(a), y = searchKey(w);
          if (x === "не" + y || y === "не" + x) continue;     // обратното значение не е печатна грешка
          let n = distance(x, y);
          if (x + " се" === y || x === y + " се") n = 1;
          else if (n > allowedTypos(w) && !(y.length === 3 && n === 1 && letters(x) === letters(y))) continue;
          if (!best || n < best[0]) best = [n, part];
        }
      }
    }
    return best ? ["near", best[1]] : ["wrong"];
  }

  // ---------------------------------------------------------------- повторение като в Anki (SM-2)
  const pad = n => String(n).padStart(2, "0");
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const clock = { now: () => new Date() };
  const today = () => iso(clock.now());
  function inDays(n) {
    const d = clock.now();
    return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
  }
  const daysSince = day => {
    const [y, m, d] = day.split("-").map(Number), n = clock.now();
    return Math.round((Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - Date.UTC(y, m - 1, d)) / 864e5);
  };
  const srs = e => e.srs || (e.srs = { ease: 2.5, interval: 0, reps: 0, due: null, right: 0, wrong: 0 });
  const round = x => { const r = Math.round(x); return r - x === 0.5 && r % 2 ? r - 1 : r; };      // 2.5 -> 2, както в програмата
  const lessEase = (s, by) => { s.ease = Math.max(1.3, Math.round((s.ease - by) * 100) / 100); };

  function review(e, correct, hard) {
    const s = srs(e), now = today();
    s.last = now;
    if (!correct) {
      s.wrong++;
      if (s.reps) lessEase(s, 0.2);                          // докато думата още се учи, лекотата не пада
      s.reps = s.interval = 0;
      s.due = now;
      return;
    }
    s.right++;
    if (s.due && s.due > now) return;                        // предсрочно повторение
    const old = s.interval;
    let days = 1;
    if (old) {
      const late = s.due ? Math.max(0, daysSince(s.due)) : 0;
      days = round(hard ? old * 1.2 : (old + late / 2) * s.ease);
      if (days >= 3) {                                       // научените заедно не идват все в един ден
        const spread = Math.max(1, round(days * 0.1));
        days += Math.floor(Math.random() * (2 * spread + 1)) - spread;
      }
      days = Math.max(old + 1, days);
      if (hard) lessEase(s, 0.15);
    }
    s.reps++;
    s.interval = days;
    s.due = inDays(days);
  }
  function relearned(e) {                                    // сбърканата е позната при повторното питане
    const s = srs(e);
    if (s.reps === 0 && s.interval === 0) { s.interval = 1; s.due = inDays(1); }
  }
  function level(e) {
    const s = e && e.srs;
    if (!s || s.right + s.wrong === 0) return "new";
    if (s.reps === 0) return "weak";
    return s.interval >= 7 ? "known" : "learning";
  }
  const isDue = e => !!(e && e.srs && e.srs.due && e.srs.due <= today());
  function byKey(items, key) {
    return items.map(x => [key(x), Math.random(), x])
      .sort((p, q) => p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] - q[1]).map(p => p[2]);
  }
  const dueOrder = (items, rec = e => e) => byKey(items.filter(x => isDue(rec(x))), x => rec(x).srs.due);
  const restOrder = (items, rec = e => e) => byKey(items, x => ((rec(x) || {}).srs || {}).last || "");

  const NEW_SHARE = 0.25;
  /* mode: "smart" | "weak" | "all"; връща {picked, due, fresh} */
  function pickWords(entries, mode, count) {
    const all = entries.filter(askable), n = count === "all" ? all.length : count;
    if (mode === "all") return { picked: shuffle(all.slice()).slice(0, n) };
    if (mode === "weak") return { picked: restOrder(all.filter(e => level(e) === "weak")).slice(0, n) };
    const due = dueOrder(all), fresh = shuffle(all.filter(e => level(e) === "new"))
      .slice(0, Math.max(n - due.length, round(n * NEW_SHARE)));
    let picked = [...due.slice(0, Math.max(0, n - fresh.length)), ...fresh];
    const reviews = picked.length - fresh.length;
    if (picked.length < n) {
      const have = new Set(picked);
      picked = [...picked, ...restOrder(all.filter(e => !have.has(e))).slice(0, n - picked.length)];
    }
    return { picked, due: reviews, fresh: fresh.length };
  }

  // ---------------------------------------------------------------- граматика
  const noHats = s => s.replace(/[âîû]/g, c => ({ "â": "a", "î": "i", "û": "u" })[c]);
  const grammarForms = s => new Set([...answerForms(s)].map(noHats));

  function phrases(before, after) {
    const words = s => s.split(/\s+/).map(x => strip(x, ".,?!;:…„“”\"")).filter(Boolean);
    const old = words(before), now = words(after), m = Math.min(old.length, now.length);
    let p = 0, s = 0;
    while (p < m && old[p] === now[p]) p++;
    while (s < m - p && old[old.length - 1 - s] === now[now.length - 1 - s]) s++;
    const end = now.length - s, out = [];
    if (p === end) {
      for (let i = 0; i < p; i++) for (let j = p + 1; j <= now.length; j++) out.push(now.slice(i, j).join(" "));
      return out.length ? out : [now.join(" ")];
    }
    for (let i = 0; i <= p; i++) for (let j = end; j <= now.length; j++) out.push(now.slice(i, j).join(" "));
    return out;
  }
  function judgeGrammar(answer, q, extra = []) {
    const frame = q.text.replace(/\([^()]*\)\s*$/, "").trim(), gap = q.type === "fix" ? q.wrong : "___";
    const base = [...q.answers, ...extra];
    const good = [...base, ...base.flatMap(a => phrases(frame, frame.split(gap).join(a)))];
    const mine = grammarForms(answer);
    if (good.some(g => meets(mine, grammarForms(g)))) return "ok";
    const loose = s => new Set([...grammarForms(s)].map(f => searchKey(f).replace(/['\s]/g, "")));
    const near = loose(answer);
    return good.some(g => meets(near, loose(g))) ? "letters" : "wrong";
  }
  const isQuestion = q => ["alfabe", "vurgu", "sozcuk-turleri"].includes(q.topic) ||
    /^((От )?[Кк]оя (турска )?дума (губи|може|получава|запазва|образува|се)|Коя от тези думи|Кое прилагателно се|Само (един|една) от тези|Избере(те|и) )/.test(q.bg);
  function splitHint(q) {
    const m = q.type === "fill" && /\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*$/.exec(q.text);
    return m ? [q.text.slice(0, m.index), m[1]] : [q.text, ""];
  }

  function wordKey(s) {
    s = nfc(noBrackets(s)).replace(/’/g, "'").replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();
    return strip(collapse(noHats(s)), " .,;!?");
  }
  function turkishSide(entries) {
    const n = side => entries.filter(e => /[ğışçöüĞİŞÇÖÜ]/.test(e[side])).length;
    return n("b") > n("a") ? "b" : "a";
  }
  function lexicon(entries) {
    const side = turkishSide(entries), out = new Map();
    for (const e of entries) for (const part of noBrackets(e[side]).split(/[,/;]/)) {
      const k = wordKey(part);
      if (k && !out.has(k)) out.set(k, e);
    }
    return out;
  }
  const trCapital = s => (s[0] === "i" ? "İ" : s[0].toUpperCase()) + s.slice(1);

  const NEW_WORDS = 0.10, WEIGHT = { weak: 2.0, learning: 1.6, new: 1.4, known: 0.6 };
  /* До половината за повторение; останалите според думите: предимно от речника и около 10% непознати. */
  function pickTasks(questions, n, data) {
    const rec = q => data.grammar[q.id] || {}, lex = lexicon(data.entries);
    const due = dueOrder(questions, rec), fresh = questions.filter(q => level(rec(q)) === "new");
    const taken = new Set([...due, ...fresh]);
    const rest = restOrder(questions.filter(q => !taken.has(q)), rec);
    const chosen = due.slice(0, Math.max(Math.floor(n / 2), n - fresh.length));
    const used = new Map(), seen = data.recent || [], recent = new Map(seen.map((k, i) => [k, (i + 1) / seen.length]));
    let known = 0, unknown = 0;
    const keysOf = q => (q.words || []).map(w => wordKey(w[1]));
    const count = keys => keys.forEach(k => {
      used.set(k, (used.get(k) || 0) + 1);
      if (lex.has(k)) known++; else unknown++;
    });
    chosen.forEach(q => count(keysOf(q)));
    const info = shuffle(fresh.slice()).slice(0, 400).map(q => {
      const keys = keysOf(q);
      return { q, keys, ws: keys.filter(k => lex.has(k)).map(k => WEIGHT[level(lex.get(k))]), luck: Math.random() };
    });
    const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
    while (chosen.length < n && info.length) {
      let best = 0, top = -Infinity;
      info.forEach((it, i) => {
        const k = known + it.ws.length, u = unknown + it.keys.length - it.ws.length, len = Math.max(1, it.keys.length);
        const share = k + u ? u / (k + u) : 1;
        const score = sum(it.ws, w => w) / Math.max(1, it.ws.length) + it.luck - 80 * Math.abs(share - NEW_WORDS)
          - 2 * sum(it.keys, x => used.get(x) || 0) / len - 3 * sum(it.keys, x => recent.get(x) || 0) / len;
        if (score > top) { top = score; best = i; }
      });
      const [it] = info.splice(best, 1);
      chosen.push(it.q);
      count(it.keys);
    }
    const have = new Set(chosen);
    chosen.push(...[...due, ...rest].filter(q => !have.has(q)).slice(0, Math.max(0, n - chosen.length)));
    return shuffle(chosen);
  }
  function remember(data, q) {                               // думите от последните задачи отстъпват на други
    const keys = (q.words || []).map(w => wordKey(w[1]));
    data.recent = [...(data.recent || []).filter(k => !keys.includes(k)), ...keys].slice(-400);
  }

  // ---------------------------------------------------------------- данни
  function addPairs(entries, pairs) {
    const id = (a, b) => sortKey(a) + "\u0001" + sortKey(b), seen = new Set(entries.map(e => id(e.a, e.b)));
    let added = 0;
    for (const [a, b] of pairs) {
      if (seen.has(id(a, b))) continue;
      seen.add(id(a, b));
      entries.push({ a, b });
      added++;
    }
    return added;
  }
  const isObject = x => !!x && typeof x === "object" && !Array.isArray(x);
  const goodSrs = s => isObject(s) && ["ease", "interval", "reps", "right", "wrong"].every(k => Number.isFinite(s[k]))
    && (s.due == null || /^\d{4}-\d\d-\d\d$/.test(s.due));
  /* Чете rechnik.json от програмата или резервно копие от сайта. Хвърля грешка, ако не е такъв файл. */
  function normalizeData(d) {
    if (!isObject(d) || !Array.isArray(d.entries)) throw new Error("Това не е файл с речник.");
    const text = x => typeof x === "string" ? x : "";
    const list = x => Array.isArray(x) ? x.filter(s => typeof s === "string" && s.trim()) : [];
    const entries = d.entries.filter(isObject).map(e => {
      const out = { ...e, a: text(e.a), b: text(e.b) };
      if (!goodSrs(out.srs)) delete out.srs;
      if (isObject(e.alt)) out.alt = { a: list(e.alt.a), b: list(e.alt.b) }; else delete out.alt;
      return out;
    });
    const grammar = {};
    for (const [id, r] of Object.entries(isObject(d.grammar) ? d.grammar : {})) {
      if (!isObject(r)) continue;
      grammar[id] = { ...(goodSrs(r.srs) ? { srs: r.srs } : {}), ...(list(r.alt).length ? { alt: list(r.alt) } : {}) };
    }
    return { ...d, lang_a: text(d.lang_a) || "Език А", lang_b: text(d.lang_b) || "Език Б", entries, grammar, recent: list(d.recent) };
  }

  const Core = { strip, shuffle, sortKey, searchKey, isTurkish, alphaKey, compareKeys, firstLetter, clean, splitLine,
    pairsFromLines, pairsFromRows, pairsFromText, splitLines, caseForms, answerForms, variants, isCorrect, askable, altsOf, judge,
    clock, today, srs, review, relearned, level, isDue, pickWords, grammarForms, phrases, judgeGrammar, isQuestion, splitHint,
    wordKey, turkishSide, lexicon, trCapital, pickTasks, remember, addPairs, normalizeData };
  if (typeof module !== "undefined" && module.exports) module.exports = Core; else root.Core = Core;
})(this);
