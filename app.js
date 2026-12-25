/* Екраните на сайта. Думите и напредъкът се пазят в браузъра (localStorage). */
(function () {
  "use strict";
  const C = window.Core, STORE = "rechnik.data", OWNER = "rechnik.owner";
  const LEVEL = { new: "Нова", weak: "Не я знам", learning: "Уча я", known: "Знам я" };
  const LEVELS = C.LEVELS, TR_LETTERS = "çğıöşüâİ";
  const $ = id => document.getElementById(id);

  /* h("button.main", {onclick}, "текст", дете): прави елемент; текстът никога не се чете като HTML */
  function h(tag, props, ...kids) {
    const [name, ...cls] = tag.split("."), el = document.createElement(name);
    if (cls.length) el.className = cls.join(" ");
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k in el && k !== "list") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat().filter(k => k != null && k !== false));
    return el;
  }
  let toastTimer;
  function toast(text) {
    $("toast").textContent = text;
    $("toast").classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("on"), 3500);
  }

  // ---------------------------------------------------------------- данни
  const blank = () => ({ lang_a: "Турски", lang_b: "Български", entries: [], grammar: {}, recent: [], ai: [] });
  let data = blank(), locked = false;

  function warn(text, action, onclick) {
    $("warning").replaceChildren(text, ...(action ? [" ", h("button", { onclick }, action)] : []));
    $("warning").hidden = !text;
  }
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(STORE); } catch (e) { /* save() ще предупреди */ }
    if (!raw) return;
    try { data = C.normalizeData(JSON.parse(raw)); } catch (e) {
      try { localStorage.setItem(STORE + ".damaged", raw); } catch (e2) { /* няма място */ }
      warn("Записаните думи не могат да се прочетат. Заредете резервно копие от „Копие и пренасяне“.");
    }
  }
  function save() {
    if (locked) return false;
    try {
      localStorage.setItem(STORE, JSON.stringify(data));
      if ($("warning").dataset.save) { delete $("warning").dataset.save; warn(""); }
      return true;
    } catch (e) {
      $("warning").dataset.save = "1";
      warn("Промените НЕ са записани: браузърът не позволява или няма място. Свалете резервно копие, преди да затворите.");
      return false;
    }
  }
  /* Два отворени раздела биха презаписвали думите си. Работи само последно отвореният. */
  function claim() {
    try { localStorage.setItem(OWNER, String(Math.random())); } catch (e) { return; }
    addEventListener("storage", e => {
      if (e.key !== OWNER && e.key !== STORE && e.key !== null) return;
      locked = true;
      document.querySelectorAll("main, .top nav, #data-btn").forEach(x => { x.inert = true; });
      warn("Речникът е отворен в друг раздел на браузъра.", "Използвай тук", () => location.reload());
    });
  }

  // ---------------------------------------------------------------- прозорчета
  function dialog(title, build) {
    return new Promise(done => {
      let result = null;
      const d = h("dialog", { onclose: () => { d.remove(); done(result); } });
      const close = value => { result = value === undefined ? null : value; d.close(); };
      d.append(h("h2", {}, title), build(close));
      document.body.append(d);
      d.showModal();
    });
  }
  const ask = (title, text, yes, danger) => dialog(title, close => h("div.stack", {},
    h("p", {}, text),
    h("div.foot", {}, h("button", { onclick: () => close(false) }, "Отказ"),
      h("button" + (danger ? ".danger" : ".main"), { onclick: () => close(true) }, yes))));
  const tell = (title, text) => dialog(title, close => h("div.stack", {}, h("p", { style: "white-space:pre-line" }, text),
    h("div.foot", {}, h("button.main", { onclick: () => close() }, "Добре"))));

  const field = props => h("input", { type: "text", autocomplete: "off", spellcheck: false, autocapitalize: "off", ...props });

  function entryDialog(e) {
    return dialog(e ? "Редакция" : "Нова дума", close => {
      const a = field({ value: e ? e.a : "", required: true }), b = field({ value: e ? e.b : "", required: true });
      const alts = ["a", "b"].map(side => [side, e && C.altsOf(e, side).length ? field({ value: C.altsOf(e, side).join("; ") }) : null]);
      return h("form", {
        onsubmit: ev => {
          ev.preventDefault();
          if (!a.value.trim() || !b.value.trim()) return;
          close({ a: a.value.trim(), b: b.value.trim(),
            alt: Object.fromEntries(alts.filter(x => x[1]).map(([s, el]) => [s, el.value.split(";").map(x => x.trim()).filter(Boolean)])) });
        }
      },
      h("label", {}, data.lang_a, a), h("label", {}, data.lang_b, b),
      alts.filter(x => x[1]).map(([s, el]) => h("label", {}, `Други верни отговори (${data["lang_" + s]}), разделени с „;“`, el)),
      h("div.foot", {},
        e && h("button.danger.left", { type: "button", onclick: () => close("delete") }, "Изтрий"),
        h("button", { type: "button", onclick: () => close() }, "Отказ"),
        h("button.main", { type: "submit" }, e ? "Запази" : "Добави")));
    });
  }

  // ---------------------------------------------------------------- речник
  const words = { sort: "a", query: "", picked: new Set() };

  function counts() {
    const c = { new: 0, weak: 0, learning: 0, known: 0 };
    data.entries.forEach(e => c[C.level(e)]++);
    return c;
  }
  const countText = () => {
    const c = counts();
    return `Знам: ${c.known}, уча: ${c.learning}, не знам: ${c.weak}, нови: ${c.new}`;
  };
  function sorted() {
    const k = words.sort, o = k === "a" ? "b" : "a";
    const tr = { a: C.isTurkish(data.entries.map(e => e.a)), b: C.isTurkish(data.entries.map(e => e.b)) };
    return { tr: tr[k], list: data.entries.map(e => [C.alphaKey(e[k], tr[k]), C.alphaKey(e[o], tr[o]), e])
      .sort((x, y) => C.compareKeys(x[0], y[0]) || C.compareKeys(x[1], y[1])).map(x => x[2]) };
  }
  const withAlt = (e, s) => e[s] + (C.altsOf(e, s).length ? `  (+ ${C.altsOf(e, s).join("; ")})` : "");

  function drawWords() {
    const root = $("view-words");
    words.picked.clear();
    if (!data.entries.length) {
      root.replaceChildren(h("div.empty", {}, h("h2", {}, "Речникът още е празен"),
        h("p", {}, "Внесете думи от PDF или Word, добавете ги ръчно или пренесете речника от програмата за Windows (файла rechnik.json)."),
        h("div.choices", {}, h("button.main", { onclick: importWords }, "Внеси от файл"),
          h("button", { onclick: restore }, "Пренеси от програмата"), h("button", { onclick: addEntry }, "Добави дума")),
        h("p.soft.small", {}, "Граматиката работи и с празен речник.")));
      return;
    }
    const lang = s => h("input", { type: "text", value: data["lang_" + s], "aria-label": s === "a" ? "Ляв език" : "Десен език",
      onchange: e => { data["lang_" + s] = e.target.value.trim() || (s === "a" ? "Език А" : "Език Б"); save(); drawWords(); } });
    root.replaceChildren(
      h("div.bar", {}, h("button.main", { onclick: importWords }, "Внеси от файл"), h("button", { onclick: addEntry }, "Добави дума"),
        h("button", { onclick: exportCsv }, "Свали за Excel (CSV)")),
      h("div.langs", {}, h("label", {}, "Ляв език", lang("a")), h("label", {}, "Десен език", lang("b"))),
      h("div.bar", {},
        h("input.grow", { type: "search", id: "word-search", placeholder: "Търсене в двата езика", "aria-label": "Търсене", value: words.query,
          oninput: e => { words.query = e.target.value; drawList(); } }),
        h("button", { onclick: () => { words.sort = words.sort === "a" ? "b" : "a"; drawWords(); } }, `Подредени по: ${data["lang_" + words.sort]}`)),
      h("p.soft.small", { id: "word-count" }), h("div", { id: "word-list" }));
    drawList();
  }
  function drawList() {
    const q = C.searchKey(words.query), { tr, list } = sorted();
    const shown = q ? list.filter(e => C.searchKey(withAlt(e, "a")).includes(q) || C.searchKey(withAlt(e, "b")).includes(q)) : list;
    $("word-count").textContent = `Думи: ${data.entries.length}. ${countText()}.` + (q ? ` Показани: ${shown.length}.` : "");
    const groups = new Map();
    for (const e of shown) {
      const l = C.firstLetter(e[words.sort], tr);
      if (!groups.has(l)) groups.set(l, []);
      groups.get(l).push(e);
    }
    const bar = h("div.picked", { hidden: true }, h("span", {}), h("button.danger", { onclick: () => remove([...words.picked]) }, "Изтрий"));
    const mark = (e, on) => {
      if (on) words.picked.add(e); else words.picked.delete(e);
      bar.hidden = !words.picked.size;
      bar.firstChild.textContent = `Избрани: ${words.picked.size}`;
    };
    words.picked.clear();
    const heads = [];
    const blocks = [...groups].map(([l, items]) => {
      const head = h("h2.letter", {}, l);
      heads.push([l, head]);
      return h("section", {}, head, h("ul.list", {}, items.map(e => {
        const lv = C.level(e);
        return h("li.entry", {}, h("input", { type: "checkbox", "aria-label": `Избери ${e.a}`, onchange: ev => mark(e, ev.target.checked) }),
          h("button", { title: "Редактирай", onclick: () => editEntry(e) }, h("span.a", {}, withAlt(e, "a")), h("span", {}, withAlt(e, "b")), h("span.lv." + lv, {}, LEVEL[lv])));
      })));
    });
    $("word-list").replaceChildren(
      heads.length > 1 ? h("div.index", { role: "navigation", "aria-label": "Букви" }, heads.map(([l, el]) => h("button", { onclick: () => el.scrollIntoView() }, l))) : "",
      ...blocks, shown.length ? "" : h("p.soft", {}, "Няма такава дума в речника."), bar);
  }

  async function addEntry() {
    const r = await entryDialog();
    if (!r) return;
    if (C.addPairs(data.entries, [[r.a, r.b]])) { save(); drawWords(); toast("Думата е добавена."); }
    else toast("Тази двойка вече я има в речника.");
  }
  async function editEntry(e) {
    const r = await entryDialog(e);
    if (!r) return;
    if (r === "delete") return remove([e]);
    e.a = r.a; e.b = r.b;
    if (e.alt) Object.assign(e.alt, r.alt);
    save(); drawList();
  }
  async function remove(list) {
    const what = list.length === 1 ? `„${list[0].a}“ и напредъкът за нея ще бъдат изтрити.` : `${list.length} думи и напредъкът за тях ще бъдат изтрити.`;
    if (!await ask("Изтриване", what, "Изтрий", true)) return;
    const gone = new Set(list);
    data.entries = data.entries.filter(e => !gone.has(e));
    save(); drawWords();
  }

  function chooseFile(accept) {
    return new Promise(done => {
      const input = h("input", { type: "file", accept, hidden: true, onchange: () => { done(input.files[0]); input.remove(); }, oncancel: () => { done(null); input.remove(); } });
      document.body.append(input);
      input.click();
    });
  }
  async function importWords() {
    const file = await chooseFile(".pdf,.docx,.txt,.csv,.tsv");
    if (file) await importFile(file);
  }
  async function importFile(file) {
    toast("Чета файла…");
    let found;
    try { found = await Files.parseFile(file); } catch (e) { return tell("Файлът не може да бъде прочетен", e.message); }
    const header = C.sortKey(data.lang_a) + "|" + C.sortKey(data.lang_b);
    let pairs = found.pairs.filter(p => C.sortKey(p[0]) + "|" + C.sortKey(p[1]) !== header);
    if (!pairs.length) return tell("Не открих двойки думи",
      "Файлът трябва да съдържа таблица с две колони или редове от вида:\nдума - превод\nдума = превод\n\nСканирани PDF файлове (само снимка, без текст) не могат да се четат.");
    const ok = await dialog("Преглед преди внасяне", close => {
      const body = h("tbody", {});
      const fill = () => body.replaceChildren(...pairs.map(p => h("tr", {}, h("td", {}, p[0]), h("td", {}, p[1]))));
      fill();
      return h("div.stack", {},
        h("p", {}, `Намерени двойки: ${pairs.length}. Проверете дали колоните са на правилните места.`),
        found.skipped.length > 0 && h("p.small.lv.learning", {}, `Неразпознати редове: ${found.skipped.length}. Например: ${found.skipped.slice(0, 3).map(s => s.slice(0, 40)).join(" | ")}`),
        h("div.preview", {}, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, data.lang_a), h("th", {}, data.lang_b))), body)),
        h("div.foot", {}, h("button.left", { onclick: () => { pairs = pairs.map(([a, b]) => [b, a]); fill(); } }, "Размени колоните"),
          h("button", { onclick: () => close() }, "Отказ"), h("button.main", { onclick: () => close(true) }, "Добави в речника")));
    });
    if (!ok) return;
    const added = C.addPairs(data.entries, pairs);
    save(); drawWords();
    toast(`Добавени думи: ${added}. Пропуснати повторения: ${pairs.length - added}.`);
  }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type })), a = h("a", { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function exportCsv() {
    const cell = s => /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    const rows = [[data.lang_a, data.lang_b], ...sorted().list.map(e => [e.a, e.b])];
    download("rechnik.csv", "\ufeff" + rows.map(r => r.map(cell).join(";")).join("\r\n") + "\r\n", "text/csv;charset=utf-8");
  }
  async function restore() {
    const file = await chooseFile(".json,.bak");
    if (file) await restoreFile(file);
  }
  async function restoreFile(file) {
    let next;
    try { next = C.normalizeData(JSON.parse((await file.text()).replace(/^\ufeff/, ""))); } catch (e) {
      return tell("Файлът не може да бъде прочетен", "Изберете rechnik.json от папката на програмата или копие, свалено от този сайт.");
    }
    if ((data.entries.length || Object.keys(data.grammar).length) && !await ask("Замяна на речника",
      `Сега тук има ${data.entries.length} думи. Те и напредъкът ще бъдат заменени с тези от файла (${next.entries.length} думи).`, "Замени", true)) return;
    data = next;
    practice.stop(); grammar.stop();
    if (save()) toast(`Заредени думи: ${data.entries.length}.`);
    show("words");
  }
  function dataDialog() {
    dialog("Копие и пренасяне", close => h("div.stack", {},
      h("p", {}, "Думите и напредъкът се пазят само в този браузър. Ако изчистите данните му, те се губят, затова от време на време сваляйте копие."),
      h("p", {}, "Файлът е същият като rechnik.json на програмата за Windows. С него пренасяте речника между програмата, сайта и други устройства."),
      h("div.foot", {}, h("button", { onclick: () => { close(); restore(); } }, "Зареди от файл"),
        h("button.main", { onclick: () => { download("rechnik.json", JSON.stringify(data, null, 1), "application/json"); close(); } }, "Свали копие"))));
  }

  // ---------------------------------------------------------------- общо за двете упражнения
  function letterKeys(input) {
    return h("div.keys", { role: "group", "aria-label": "Турски букви" }, [...TR_LETTERS].map(ch => h("button", {
      type: "button", tabIndex: -1, onmousedown: e => e.preventDefault(),
      onclick: () => { if (!input.readOnly) { input.setRangeText(ch, input.selectionStart, input.selectionEnd, "end"); input.focus(); } }
    }, ch)));
  }
  const radios = (name, legend, options, value, onpick) => h("fieldset", {}, h("legend", {}, legend), h("div.choices", {},
    options.map(([v, text]) => h("label", {}, h("input", { type: "radio", name, value: v, checked: v === value, onchange: () => onpick(v) }), text))));
  const progressBar = part => h("div.track", {}, h("div", { style: `width:${Math.round(100 * part)}%` }));
  const later = (queue, item, gap) => queue.splice(Math.max(0, queue.length - gap), 0, item);

  // ---------------------------------------------------------------- упражнение с думи
  const practice = {
    root: $("view-practice"), dir: "ab", mode: "smart", count: "20", run: null,

    draw() { if (!this.run) this.setup(); },
    stop() { this.run = null; },
    setup() {
      const a = data.lang_a, b = data.lang_b;
      this.root.replaceChildren(h("div.setup", {}, h("h2", {}, "Упражнение с думи"),
        radios("dir", "Посока", [["ab", `${a} → ${b}`], ["ba", `${b} → ${a}`], ["mix", "Смесено"]], this.dir, v => { this.dir = v; }),
        radios("mode", "Кои думи", [["smart", "Умно, като Anki"], ["weak", "Само тези, които не знам"], ["all", "Всички разбъркани"]], this.mode, v => { this.mode = v; }),
        radios("count", "Брой", [["10", "10"], ["20", "20"], ["50", "50"], ["all", "Всички"]], this.count, v => { this.count = v; }),
        h("div", {}, h("button.main", { onclick: () => this.begin() }, "Започни"))));
    },
    begin() {
      if (!data.entries.some(C.askable)) return tell("Няма думи за упражнение", "Първо добавете думи в речника.");
      const p = C.pickWords(data.entries, this.mode, this.count === "all" ? "all" : +this.count);
      if (!p.picked.length) return tell("Няма сбъркани думи", "Изберете „Умно, като Anki“ за нови думи и повторение.");
      this.start(p.picked, p.due === undefined ? "" : `За повторение: ${p.due}, нови: ${p.fresh}`);
    },
    start(entries, note) {
      const queue = C.shuffle(entries.map(e => [e, this.dir === "mix" ? (Math.random() < .5 ? "ab" : "ba") : this.dir]));
      this.run = { queue, note, total: queue.length, graded: new Set(), mistakes: [], first: new Map(), correct: 0 };
      this.next();
    },
    next() {
      const r = this.run, alive = new Set(data.entries);
      for (const [e] of r.queue) if (!alive.has(e) && !r.graded.has(e)) r.total--;
      r.queue = r.queue.filter(it => alive.has(it[0]));
      if (!r.queue.length) return this.finish();
      Object.assign(r, { current: r.queue.pop(), answered: false, pending: null, requeued: null });
      const [e, d] = r.current, from = d === "ab" ? "a" : "b", to = d === "ab" ? "b" : "a";
      r.target = e[to];
      this.input = field({ "aria-label": `Превод на ${data["lang_" + to]}`, enterKeyHint: "go" });
      this.feedback = h("div.feedback", { role: "status" });
      this.mainBtn = h("button.main", { onclick: () => this.main() }, "Провери");
      this.skipBtn = h("button", { onclick: () => this.giveUp() }, "Не знам");
      this.ownBtn = h("button", { hidden: true, onclick: () => this.acceptOwn() }, "Моят отговор също е верен");
      this.root.replaceChildren(
        h("div.head", {}, h("span.name.small", {}, r.graded.has(e) ? "Отново: сбъркахте я преди малко" : r.note),
          h("span.small", { id: "word-score" }), h("button", { onclick: () => { this.stop(); this.setup(); } }, "Край")),
        progressBar(1 - (r.queue.length + 1) / Math.max(1, r.total + r.mistakes.length)),
        h("div.card", {}, h("div.task", {}, `Напишете на ${data["lang_" + to]}`),
          h("div.body", {}, h("span.soft.small", {}, data["lang_" + from]), h("div.sentence", {}, e[from]), h("span.lv.small." + C.level(e), {}, LEVEL[C.level(e)]))),
        h("div.type", {}, this.input, letterKeys(this.input)),
        h("div.actions", {}, this.mainBtn, this.skipBtn, this.ownBtn), this.feedback);
      this.score();
      this.input.focus();
    },
    score() { const r = this.run; $("word-score").textContent = `Остават ${r.queue.length + (r.answered ? 0 : 1)}, верни ${r.correct}, грешни ${r.mistakes.length}`; },
    say(kind, text) { this.feedback.replaceChildren(h("div.big." + kind, {}, text)); },
    main() {
      const r = this.run;
      if (!r || !r.current) return this.begin();
      if (r.answered) this.next();
      else if (r.pending) { this.say("ok", `Прието, с правописна грешка. Пише се: ${r.pending}`); this.grade(true, true); }
      else this.check();
    },
    check() {
      const r = this.run, [e, d] = r.current, text = this.input.value.trim();
      if (!text) return;
      const [verdict, info] = C.judge(text, e, d, data.entries);
      if (verdict === "ok") {
        const same = C.isCorrect(text, C.answerForms(r.target));
        this.say("ok", "Правилно!" + (same ? "" : `\nВ речника: ${r.target}`));
        this.grade(true);
      } else if (verdict === "near") {
        r.pending = info;
        this.say("ask", `Имахте предвид „${info}“?`);
        this.input.readOnly = true;
        this.mainBtn.textContent = "Да";
        this.skipBtn.textContent = "Не";
        this.mainBtn.focus();
      } else this.wrong(verdict === "other" ? `\n(„${text}“ означава: ${info})` : "");
    },
    wrong(extra = "") {
      this.say("no", `Грешно. Правилно е: ${this.run.target}${extra}`);
      this.grade(false);
      this.ownBtn.hidden = false;
    },
    giveUp() {
      const r = this.run;
      if (r.answered) return;
      if (r.pending) return this.wrong();
      this.say("no", `Отговорът е: ${r.target}`);
      this.grade(false);
    },
    grade(ok, hard) {
      const r = this.run, [e] = r.current;
      r.answered = true; r.pending = null; r.requeued = null;
      this.input.readOnly = true;
      this.mainBtn.textContent = "Следваща";
      this.skipBtn.hidden = true;
      if (!r.graded.has(e)) {
        const before = e.srs ? { ...e.srs } : undefined;
        r.graded.add(e);
        C.review(e, ok, hard);
        if (ok) r.correct++;
        else { r.mistakes.push(e); r.first.set(e, [this.input.value.trim(), before]); }
      } else if (ok) C.relearned(e);
      if (!ok) later(r.queue, r.requeued = r.current, 6);
      save(); this.score();
      this.mainBtn.focus();
    },
    acceptOwn() {
      const r = this.run, [e, d] = r.current, own = this.input.value.trim(), side = d === "ab" ? "b" : "a";
      if (!r.requeued || !own) return;
      e.alt = { a: [], b: [], ...e.alt };
      if (!e.alt[side].includes(own)) e.alt[side].push(own);
      r.queue = r.queue.filter(x => x !== r.requeued);
      this.ownBtn.hidden = true;
      const [first, before] = r.first.get(e) || ["", undefined];
      if (first && C.isCorrect(first, C.answerForms(own))) {      // грешката в кръга е била само този отговор
        if (before) e.srs = before; else delete e.srs;
        r.mistakes = r.mistakes.filter(x => x !== e);
        r.graded.delete(e);
        this.grade(true);
      } else { r.requeued = null; save(); }
      this.say("ok", `Запомних: „${own}“ вече също е верен отговор.`);
      this.score();
    },
    finish() {
      const r = this.run, alive = new Set(data.entries), wrong = r.mistakes.filter(e => alive.has(e));
      r.current = null;
      this.mainBtn = h("button.main", { onclick: () => this.begin() }, "Още думи");
      this.root.replaceChildren(progressBar(1), h("div.card", {}, h("div.task", {}, "Край на упражнението"),
        h("div.body", {}, h("div.score", {}, `${r.correct} от ${r.total}`),
          wrong.length ? h("p", {}, "За повторение: " + wrong.slice(0, 8).map(e => `${e.a} – ${e.b}`).join(", ") + (wrong.length > 8 ? " …" : ""))
            : h("p", {}, r.total ? "Без нито една грешка!" : ""), h("p.soft.small", {}, `Целият речник. ${countText()}.`))),
      h("div.actions", {}, this.mainBtn, wrong.length > 0 && h("button", { onclick: () => this.start(wrong, "Само грешните") }, "Упражни само грешните"),
        h("button", { onclick: () => { this.stop(); this.setup(); } }, "Други настройки")));
      this.mainBtn.focus();
    }
  };

  // ---------------------------------------------------------------- граматика
  const TOPICS = window.TOPICS, byTopic = new Map(TOPICS.map(t => [t.key, t])), questionsOf = new Map(TOPICS.map(t => [t.key, []]));
  window.QUESTIONS.forEach(q => { if (questionsOf.has(q.topic)) questionsOf.get(q.topic).push(q); });
  const KINDS = { all: ["choose", "fill", "fix"], choose: ["choose"], write: ["fill", "fix"] };
  const TASK = { choose: "Изберете верния вариант за празното място", fill: "Напишете липсващата дума", fix: "Има една грешка. Напишете сгрешеното правилно" };

  const grammar = {
    root: $("view-grammar"), level: null, kind: "all", count: "10", query: "", run: null,

    rec: q => data.grammar[q.id] || {},
    live: keys => (data.ai || []).filter(q => keys.has(q.topic)),
    /* готовите задачи на темите заедно с новите от AI */
    all(topics) { return [...topics.flatMap(t => questionsOf.get(t.key)), ...this.live(new Set(topics.map(t => t.key)))]; },
    topicsOf: l => TOPICS.filter(t => t.level === l),
    ofLevel: l => TOPICS.filter(t => t.level === l).flatMap(t => questionsOf.get(t.key)),
    learned(list) { return list.filter(q => ["learning", "known"].includes(C.level(this.rec(q)))).length; },
    draw() { if (!this.run) this.home(); },
    stop() { this.run = null; this.level = null; hideRule(); },
    home() {
      if (!this.level) this.level = LEVELS.find(l => this.learned(this.ofLevel(l)) < .8 * this.ofLevel(l).length) || "C2";
      const pct = l => { const list = this.ofLevel(l), n = this.learned(list); return Math.floor(100 * n / list.length) || (n ? 1 : 0); };
      this.root.replaceChildren(
        h("div.levels", { role: "group", "aria-label": "Ниво" }, LEVELS.map(l => h("button", { "aria-pressed": String(l === this.level),
          onclick: () => { this.level = l; this.query = ""; this.home(); } }, h("strong", {}, l), h("span.small", {}, `${pct(l)}%`)))),
        h("div.go", {}, h("button.main", { onclick: () => this.practiseTopics(this.topicsOf(this.level), `Ниво ${this.level}`) }, `Упражнявай ${this.level}`),
          h("div.bar", {},
            h("select", { "aria-label": "Вид задачи", onchange: e => { this.kind = e.target.value; } }, [["all", "Всички задачи"], ["choose", "Само с A, B, C, D"], ["write", "Само с писане"]]
              .map(([v, t]) => h("option", { value: v, selected: v === this.kind }, t))),
            h("select", { "aria-label": "Брой задачи", onchange: e => { this.count = e.target.value; } }, ["10", "20", "40"].map(v => h("option", { value: v, selected: v === this.count }, `${v} задачи`))),
            h("button", { onclick: () => this.practiseWeak() }, "Само сгрешените"), h("button", { onclick: () => aiDialog() }, "AI задачи")),
          h("p.plan.soft.small", {}, this.wordPlan(this.level)), h("p.plan.small", { id: "ai-status", role: "status" })),
        h("div.bar", {}, h("strong", {}, "Или само една тема"),
          h("input.grow", { type: "search", placeholder: "Търсене във всички нива", "aria-label": "Търсене на тема", value: this.query, oninput: e => { this.query = e.target.value; this.topics(); } })),
        h("div", { id: "topics" }));
      this.topics();
      this.aiStatus();
    },
    /* Колко нови думи дава упражнението според нивото и големината на речника */
    wordPlan(l) {
      const n = data.entries.length, [, enough] = C.LEVEL_WORDS[l], rate = C.newRate(l, n);
      const when = !rate ? "нови думи вече не се дават, упражнявате само граматика" : rate === .5 ? "във всяка втора задача има по една нова дума"
        : `по една нова дума на около ${Math.round(1 / rate)} задачи`;
      return `В речника имате ${n} думи, а за ${l} стигат около ${enough}: ${when}.`;
    },
    aiStatus() {
      const el = $("ai-status");
      if (!el) return;
      const ready = this.live(new Set(this.topicsOf(this.level).map(t => t.key))).filter(q => !this.rec(q).srs).length;
      el.textContent = this.aiBusy ? "Claude пише нови задачи…" : this.aiError || (ready ? `Нови задачи от Claude за ${this.level}: ${ready}` : "");
      el.className = "plan small" + (this.aiError && !this.aiBusy ? " lv weak" : " soft");
    },
    /* Докато решавате, Claude подготвя задачите за следващия път */
    async refill(topics, level, force) {
      if (this.aiBusy || !AI.settings().key || !data.entries.length) return;
      const ready = this.live(new Set(topics.map(t => t.key))).filter(q => !this.rec(q).srs).length;
      if (!force && ready >= 14) return;
      this.aiBusy = true; this.aiError = "";
      this.aiStatus();
      const target = data;
      try {
        const kinds = { all: ["choose", "fill", "choose", "fill", "fix"], choose: ["choose"], write: ["fill", "fill", "fix"] }[this.kind];
        const fresh = await AI.generate(topics, data, level, kinds);
        if (target === data) {                                 // речникът не е сменен междувременно
          data.ai = [...(data.ai || []), ...fresh];
          for (const q of data.ai.splice(0, Math.max(0, data.ai.length - 400))) delete data.grammar[q.id];
          save();
        }
      } catch (e) { this.aiError = e.message; }
      this.aiBusy = false;
      this.aiStatus();
    },
    topics() {
      const q = C.searchKey(this.query);
      const shown = TOPICS.filter(t => q ? C.searchKey(`${t.title_bg} ${t.title_tr} ${t.pattern}`).includes(q) : t.level === this.level);
      $("topics").replaceChildren(shown.length ? h("ul.list", {}, shown.map(t => {
        const list = questionsOf.get(t.key), n = this.learned(list), weak = list.some(x => C.level(this.rec(x)) === "weak");
        const lv = !list.some(x => this.rec(x).srs) ? "new" : n >= .8 * list.length ? "known" : weak ? "weak" : "learning";
        return h("li.topic", {}, h("button.t", { title: "Упражнявай темата", onclick: () => this.practiseTopics([t], t.title_bg) }, (q ? `${t.level}  ` : "") + t.title_bg),
          h("span.small.lv." + lv, { title: "Верни задачи" }, `${n} / ${list.length}`), h("button.quiet", { "aria-label": `Правило: ${t.title_bg}`, onclick: () => showRule(t.key) }, "Правило"));
      })) : h("p.soft", {}, "Няма такава тема."));
    },
    pick(list, level) { return C.pickTasks(list.filter(q => KINDS[this.kind].includes(q.type)), +this.count, data, level); },
    practiseTopics(topics, title) {
      const level = topics[0].level;
      this.practise(() => this.all(topics), title, undefined, level);
      const refill = () => this.refill(topics, level);
      if (this.run) this.run.refill = refill;
      refill();
    },
    practise(source, title, empty = "Няма такива задачи.", level) {
      const again = () => this.pick(source(), level), list = again();
      if (!list.length) return tell("Няма задачи", empty);
      this.run = { title, again };
      this.start(list);
      scrollTo(0, 0);
    },
    practiseWeak() {
      const weak = l => this.all(this.topicsOf(l)).filter(q => C.level(this.rec(q)) === "weak"), l = this.level;
      const others = LEVELS.filter(x => x !== l && weak(x).length);
      this.practise(() => weak(l), `Сгрешени ${l}`, weak(l).length ? "Сгрешените задачи са от друг вид. Изберете „Всички задачи“."
        : others.length ? `В ниво ${l} няма сгрешени задачи. Има в: ${others.join(", ")}.` : "Няма сгрешени задачи за повторение.");
    },
    start(list) {
      Object.assign(this.run, { queue: list.slice().reverse(), total: list.length, correct: 0, graded: new Set(), mistakes: [], first: new Map(), seen: new Map(), stats: [0, 0] });
      this.next();
    },
    /* [както е в изречението, основна форма, превод, запис в речника] */
    wordsOf(q) { const lex = C.lexicon(data.entries); return (q.words || []).map(([s, l, bg]) => [s, l, bg, lex.get(C.wordKey(l))]); },

    next() {
      const r = this.run;
      hideRule();
      if (!r.queue.length) return this.finish();
      const q = r.queue.pop(), [text, hint] = C.splitHint(q);
      Object.assign(r, { current: q, text, answered: false, hinted: false, requeued: false });
      const asks = C.isQuestion(q);
      this.sentence = h("div.sentence", { lang: "tr" });
      this.meaning = h("div.meaning", { hidden: !asks }, q.bg);
      this.trBtn = h("button.quiet", { title: "F2", hidden: asks, onclick: () => this.translate() }, "Превод");
      this.wordbar = h("div.wordbar");
      this.feedback = h("div.feedback", { role: "status" });
      this.mainBtn = h("button.main", { onclick: () => this.main() }, "Провери");
      this.skipBtn = h("button", { onclick: () => this.giveUp() }, "Не знам");
      this.ownBtn = h("button", { hidden: true, onclick: () => this.acceptOwn() }, "Моят отговор също е верен");
      this.input = null; this.options = [];
      let area;
      if (q.type === "choose") {
        this.options = C.shuffle(q.options.slice());
        area = h("div.answers", { lang: "tr" }, this.options.map((o, i) => h("button", { onclick: () => this.choose(i) }, h("b", {}, "ABCD"[i]), h("span", {}, o))));
        this.mainBtn.hidden = true;
      } else {
        this.input = field({ lang: "tr", "aria-label": "Отговор", enterKeyHint: "go" });
        area = h("div.type", {}, this.input, letterKeys(this.input));
      }
      this.area = area;
      const task = q.type === "fill" && q.answers[0].includes(" ") ? "Напишете липсващите думи" : TASK[q.type];
      this.card = h("div.card", { tabIndex: -1 }, h("div.task", {}, (r.graded.has(q.id) ? "Отново: " : "") + task),
        h("div.body", {}, this.sentence, this.meaning, hint && h("div.hint", {}, `Използвайте: ${hint}`), h("div.side", {}, this.trBtn)));
      this.root.replaceChildren(
        h("div.head", {}, h("span.name.small", {}, r.title), h("span.small", { id: "task-score" }),
          h("button", { onclick: () => showRule(q.topic) }, "Правило"), h("button", { onclick: () => { this.stop(); this.home(); } }, "Край")),
        h("div", { id: "task-bar" }), this.card, this.wordbar, area,
        h("div.actions", {}, this.mainBtn, this.skipBtn, this.ownBtn), this.feedback);
      this.drawSentence(false);
      this.score();
      (this.input || this.card).focus({ preventScroll: true });
    },
    score() {
      const r = this.run, left = r.queue.length + (r.answered ? 0 : 1);
      $("task-score").textContent = `Остават ${left}, верни ${r.correct}, грешни ${r.mistakes.length}`;
      $("task-bar").replaceChildren(progressBar(Math.max(0, 1 - left / Math.max(1, r.total))));
    },
    /* Изречението с думи, които се натискат; done: с верния отговор в зелено. */
    drawSentence(done) {
      const q = this.run.current, gap = q.type === "fix" ? q.wrong : "___";
      let text = this.run.text, good = [-1, -1];
      if (done) {
        const at = text.indexOf(gap);
        text = text.replace(gap, () => q.answers[0]);
        good = [at, at + q.answers[0].length];
      }
      const spans = [];
      let from = 0;
      for (const w of this.wordsOf(q)) {
        const at = text.indexOf(w[0], from);
        if (at < 0) continue;                                  // още е в празното място
        from = at + w[0].length;
        spans.push([at, from, w]);
      }
      const cuts = [...new Set([0, text.length, ...good.filter(x => x >= 0), ...spans.flatMap(s => [s[0], s[1]])])].sort((a, b) => a - b);
      const out = [];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const [a, b] = [cuts[i], cuts[i + 1]], piece = text.slice(a, b), s = spans.find(x => x[0] <= a && b <= x[1]);
        const green = a >= good[0] && b <= good[1];
        if (s) out.push(h("button" + (s[2][3] ? "" : ".new") + (green ? ".good" : ""), { onclick: () => this.showWords([s[2]]) }, piece));
        else if (green) out.push(h("span.good", {}, piece));
        else piece.split("___").forEach((p, j) => { if (j) out.push(h("span.gap", { role: "img", "aria-label": "празно място" })); out.push(p); });
      }
      this.sentence.replaceChildren(...out);
    },
    showWords(list, note) {
      const lex = C.lexicon(data.entries);
      this.wordbar.replaceChildren(...(note ? [h("span.soft.small", {}, note)] : []), ...list.map(([, lemma, bg]) => {
        const e = lex.get(C.wordKey(lemma));
        if (e) return h("span", {}, `${lemma} – ${bg} `, h("span.small.lv." + C.level(e), {}, LEVEL[C.level(e)]));
        const b = h("button", { onclick: () => {
          this.addWords([[lemma, bg]]);
          this.run.seen.delete(C.wordKey(lemma));
          b.disabled = true; b.textContent = `Добавена: ${lemma} – ${bg}`;
          this.refocus();
        } }, `＋ ${lemma} – ${bg}`);
        return b;
      }));
    },
    addWords(list) {
      const pairs = list.map(([tr, bg]) => [C.trCapital(tr), bg]);
      C.addPairs(data.entries, C.turkishSide(data.entries) === "a" ? pairs : pairs.map(([a, b]) => [b, a]));
      save();
    },
    translate() {
      const r = this.run;
      if (!r || !r.current || C.isQuestion(r.current)) return;
      this.meaning.hidden = !this.meaning.hidden;
      this.trBtn.textContent = this.meaning.hidden ? "Превод" : "Скрий превода";
      this.refocus();
    },
    refocus() { const r = this.run; (r.answered ? this.mainBtn : this.input || this.card).focus({ preventScroll: true }); },
    say(kind, text, more) { this.feedback.replaceChildren(h("div.big." + kind, {}, text), more ? h("p.soft", {}, more) : ""); },

    main() {
      const r = this.run;
      if (!r) return;
      if (!r.current) { const more = r.again(); if (more.length) this.start(more); if (r.refill) r.refill(); }
      else if (r.answered) this.next();
      else if (this.input) this.check();
    },
    choose(i) {
      const r = this.run;
      if (!r || !r.current || r.answered || !this.options[i]) return;
      const ok = this.options[i] === r.current.answers[0];
      if (!ok) this.area.children[i].classList.add("bad");
      this.result(ok);
    },
    check() {
      const r = this.run, q = r.current, text = this.input.value.trim();
      if (!text) return;
      if (q.type === "fix" && [...C.grammarForms(text)].some(f => C.grammarForms(q.wrong).has(f)))
        return this.say("ask", "Точно това е сгрешеното. Напишете го поправено.");
      const verdict = C.judgeGrammar(text, q, this.rec(q).alt);
      if (verdict === "letters" && !r.hinted) {
        r.hinted = true;
        return this.say("ask", "Почти! Проверете турските букви (ı/i, ş/s …), интервала или апострофа.");
      }
      this.result(verdict === "ok");
    },
    giveUp() { if (!this.run.answered) { if (this.input) this.input.value = ""; this.result(false); } },
    result(ok) {
      const r = this.run, q = r.current, rec = data.grammar[q.id] || (data.grammar[q.id] = {}), found = this.wordsOf(q);
      r.answered = true;
      if (!r.graded.has(q.id)) {
        const before = rec.srs ? { ...rec.srs } : undefined;
        r.graded.add(q.id);
        found.forEach(w => { r.stats[w[3] ? 0 : 1]++; });
        C.review(rec, ok, r.hinted);
        C.remember(data, q);
        if (ok) r.correct++;
        else { r.mistakes.push(q); r.first.set(q.id, [this.input ? this.input.value.trim() : "", before]); }
      } else if (ok) C.relearned(rec);
      const right = q.answers.join(" / ");
      this.say(ok ? "ok" : "no", ok ? "Правилно!" : `Правилно е: ${q.type === "fix" ? `${q.wrong} → ${right}` : right}`, q.explain);
      if (!ok) {
        later(r.queue, q, 5);
        r.requeued = true;
        this.ownBtn.hidden = !(this.input && this.input.value.trim());
      }
      save();
      this.drawSentence(true);
      const fresh = new Map(found.filter(w => !w[3]).map(w => [C.wordKey(w[1]), w]));
      fresh.forEach((w, k) => r.seen.set(k, w));
      this.showWords([...fresh.values()].slice(0, 3), fresh.size ? "Нови думи:" : "");
      if (this.input) this.input.readOnly = true;
      else [...this.area.children].forEach((b, i) => { b.disabled = true; if (this.options[i] === q.answers[0]) b.classList.add("right"); });
      this.skipBtn.hidden = true;
      this.mainBtn.hidden = false;
      this.mainBtn.textContent = "Следваща";
      this.score();
      this.mainBtn.focus({ preventScroll: true });
      this.mainBtn.scrollIntoView({ block: "nearest" });
    },
    acceptOwn() {
      const r = this.run, q = r.current, own = this.input.value.trim(), rec = data.grammar[q.id];
      if (!r.requeued || !own) return;
      rec.alt = rec.alt || [];
      if (!rec.alt.includes(own)) rec.alt.push(own);
      r.queue = r.queue.filter(x => x.id !== q.id);
      r.requeued = false;
      const [first, before] = r.first.get(q.id) || ["", undefined];
      if (first && [...C.grammarForms(first)].some(f => C.grammarForms(own).has(f))) {
        if (before) rec.srs = before; else delete rec.srs;
        C.review(rec, true);
        r.mistakes = r.mistakes.filter(x => x.id !== q.id);
        r.first.delete(q.id);
        r.correct++;
      }
      save();
      this.ownBtn.hidden = true;
      this.say("ok", `Запомних: „${own}“ вече също е верен отговор.`);
      this.score();
      this.mainBtn.focus();
    },
    finish() {
      const r = this.run, topics = [...new Set(r.mistakes.map(q => byTopic.get(q.topic).title_bg))];
      r.current = null;
      this.mainBtn = h("button.main", { onclick: () => this.main() }, "Още задачи");
      const addAll = r.seen.size > 0 && h("button", { onclick: () => {
        const n = r.seen.size;
        this.addWords([...r.seen.values()].map(w => [w[1], w[2]]));
        r.seen.clear();
        addAll.disabled = true; addAll.textContent = `Добавени думи: ${n}`;
        this.mainBtn.focus();
      } }, `＋ Добави новите в речника (${r.seen.size})`);
      this.root.replaceChildren(progressBar(1), h("div.card", {}, h("div.task", {}, "Край на упражнението"),
        h("div.body", {}, h("div.score", {}, `${r.correct} от ${r.total}`),
          h("p", {}, topics.length ? "Грешки в: " + topics.slice(0, 5).join("; ") + (topics.length > 5 ? " …" : "") : "Без нито една грешка!"),
          h("p.soft.small", {}, `Думи в задачите: ${r.stats[0]} от речника, ${r.stats[1]} нови`))),
      addAll ? h("div.wordbar", {}, addAll) : "",
      h("div.actions", {}, this.mainBtn, r.mistakes.length > 0 && h("button", { onclick: () => this.start(r.mistakes.slice()) }, "Упражни само грешните"),
        h("button", { onclick: () => { this.stop(); this.home(); } }, "Към нивата")));
      this.mainBtn.focus();
    }
  };

  // ---------------------------------------------------------------- задачи от Claude
  function aiDialog() {
    const s = AI.settings();
    dialog("AI задачи", close => {
      const key = field({ type: "password", value: s.key, placeholder: "sk-ant-…", name: "anthropic-key" });
      const model = h("select", {}, Object.entries(AI.MODELS).map(([id, m]) => h("option", { value: id, selected: id === s.model }, m.name)));
      const keep = () => AI.saveSettings({ key: key.value.trim(), model: model.value });
      return h("form", { onsubmit: e => { e.preventDefault(); keep(); close(); grammar.aiError = ""; grammar.aiStatus(); } },
        h("p", {}, "Сайтът вече има хиляди готови задачи, писани от AI. С ваш ключ Claude пише и съвсем нови, по правилата на избраното ниво и с думите от речника ви."),
        h("p.small.soft", {}, "Ключът се създава на platform.claude.com и се плаща отделно. Пази се само в този браузър, не влиза в копието на речника. Към Anthropic се изпращат думите от речника и правилата на темите."),
        h("label", {}, "API ключ", key), h("label", {}, "Модел", model),
        s.spent > 0 && h("p.small", {}, `Изразходвано досега в този браузър: около ${s.spent.toFixed(2)} $`),
        h("p.small.soft", {}, "Тези задачи минават автоматична проверка на формата, но никой не ги е решавал преди вас. Възможни са грешки."),
        h("div.foot", {}, s.key && h("button.danger.left", { type: "button", onclick: () => { AI.forget(); close(); grammar.aiStatus(); } }, "Изтрий ключа"),
          h("button", { type: "button", onclick: () => close() }, "Отказ"),
          s.key && h("button", { type: "button", onclick: () => {
            keep(); close();
            if (!data.entries.length) return tell("Речникът е празен", "Първо добавете думи, за да има с какво да се пишат задачите.");
            grammar.refill(grammar.topicsOf(grammar.level), grammar.level, true);
          } }, `Напиши за ${grammar.level}`),
          h("button.main", { type: "submit" }, "Запази")));
    });
  }

  // ---------------------------------------------------------------- правило
  function hideRule() { $("rule").hidden = true; }
  function showRule(key) {
    const t = byTopic.get(key), box = $("rule");
    const part = (title, body) => body ? [h("h3", {}, title), body] : [];
    const list = items => items && items.length ? h("ul", {}, items.map(x => h("li", {}, x))) : null;
    const close = () => { hideRule(); if (view === "grammar" && grammar.run && grammar.run.current) grammar.refocus(); };
    box.replaceChildren(h("button.close", { onclick: close }, "Затвори"), h("h2", {}, t.title_bg), h("p.soft", {}, `${t.title_tr}, ${t.level}`),
      ...part("Строеж", t.pattern && h("p", {}, t.pattern)), ...part("Правило", t.rule_bg && h("p", {}, t.rule_bg)),
      ...part("Кога се използва", t.usage_bg && h("p", {}, t.usage_bg)),
      ...part("Примери", h("dl", {}, t.examples.map(e => h("div", {}, h("dt", { lang: "tr" }, e.tr), h("dd", {}, e.bg))))),
      ...part("Форми", t.forms && t.forms.length ? h("dl.forms", {}, t.forms.flatMap(f => [h("dt", {}, f.label), h("dd", { lang: "tr" }, f.form)])) : null),
      ...part("Изключения", list(t.exceptions_bg)), ...part("Чести грешки", list(t.mistakes_bg)));
    box.hidden = false;
    box.scrollTop = 0;
    box.querySelector(".close").focus();
  }

  // ---------------------------------------------------------------- раздели и клавиши
  let view = "words";
  function show(name) {
    view = name;
    hideRule();
    for (const v of ["words", "practice", "grammar"]) $("view-" + v).hidden = v !== name;
    document.querySelectorAll(".top nav button").forEach(b => { if (b.dataset.view === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    if (name === "words") drawWords(); else (name === "practice" ? practice : grammar).draw();
    if (name === "grammar" && grammar.run && grammar.run.current) grammar.refocus();
    if (name === "practice" && practice.run && practice.run.current) (practice.run.answered ? practice.mainBtn : practice.input).focus();
  }
  document.querySelectorAll(".top nav button").forEach(b => b.addEventListener("click", () => show(b.dataset.view)));
  $("data-btn").addEventListener("click", dataDialog);

  const KEYS = ["1aа", "2bб", "3cсцв", "4dдг"];
  addEventListener("keydown", e => {
    if (locked || e.isComposing || document.querySelector("dialog[open]")) return;
    if (e.key === "Escape" && !$("rule").hidden) return $("rule").querySelector(".close").click();
    const run = view === "grammar" ? grammar.run : view === "practice" ? practice.run : null;
    if (!run) return;
    if (e.key === "F2" && view === "grammar") { e.preventDefault(); grammar.translate(); }
    else if (e.key === "Enter" && !e.target.closest("button, select, a")) {
      e.preventDefault();                                    // иначе Enter натиска и бутона, който получава фокуса
      if (!e.repeat) (view === "grammar" ? grammar : practice).main();
    } else if (view === "grammar" && run.current && run.current.type === "choose" && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && $("rule").hidden) {
      const i = KEYS.findIndex(k => k.includes(e.key.toLowerCase()));
      if (i >= 0) grammar.choose(i);
    }
  });

  load();
  claim();
  show("words");
  window.App = { get data() { return data; }, practice, grammar, show, importFile, restoreFile };   // за проверки
})();
