/* Нови задачи от Claude: по граматичните правила на нивото и с думите от речника.
   Работи само ако потребителят е въвел свой API ключ. Ключът стои в този браузър и отива единствено към Anthropic. */
(function () {
  "use strict";
  const C = window.Core, STORE = "rechnik.ai";
  const MODELS = {                                             // $ за милион токена: вход, изход
    "claude-opus-5-6": { name: "Opus 5.6 (най-точен)", price: [4, 20] },
    "claude-sonnet-5-6": { name: "Sonnet 5.6 (на половин цена)", price: [2, 10] }
  };
  const BATCH = 14, MAX_WORDS = 3000;

  function settings() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { /* няма настройки */ }
    return { key: typeof s.key === "string" ? s.key : "", model: MODELS[s.model] ? s.model : "claude-opus-5-6", spent: +s.spent || 0 };
  }
  const saveSettings = s => localStorage.setItem(STORE, JSON.stringify({ ...settings(), ...s }));
  const forget = () => localStorage.removeItem(STORE);

  let sdk;
  function loadSdk() {
    return sdk || (sdk = new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "ai-sdk.js";
      s.onload = () => ok(window.Anthropic);
      s.onerror = () => { sdk = null; no(new Error("Няма връзка. Опитайте пак.")); };
      document.head.append(s);
    }));
  }

  const strings = { type: "array", items: { type: "string" } };
  const object = props => ({ type: "object", properties: props, required: Object.keys(props), additionalProperties: false });
  const SCHEMA = object({
    tasks: {
      type: "array", items: object({
        n: { type: "integer" }, type: { type: "string", enum: ["choose", "fill", "fix"] }, text: { type: "string" }, bg: { type: "string" },
        options: strings, answers: strings, wrong: { type: "string" }, explain: { type: "string" },
        words: { type: "array", items: object({ form: { type: "string" }, lemma: { type: "string" }, bg: { type: "string" }, level: { type: "string", enum: C.LEVELS } }) }
      })
    }
  });

  const SYSTEM = `You write Turkish grammar exercises for a Bulgarian speaker. Every sentence must be natural, correct modern Turkish that a native speaker would say, and must practise exactly the rule given for that task at the given CEFR level. Vary people, situations, tenses and persons.

Vocabulary. The learner's own dictionary is given. A task marked new_word=false uses only dictionary words plus basic function words (pronouns, conjunctions, postpositions, question particles, numbers). A task marked new_word=true contains exactly one content word that is not in the dictionary; it must be common and useful, at or below the learner's level, and its sentence should be longer, so that about nine words in ten are familiar. A synonym of a known word is welcome as the new word when it is an everyday one; bookish or rare synonyms are not.

Fields of a task:
- n: the number of the requested task. type: as requested.
- text: the Turkish sentence. For choose and fill it contains the gap ___ exactly once. For fill it ends with the base form in brackets, for example: Dün eve geç ___. (gelmek)
- choose: options has 4 different real Turkish forms with different grammar (another tense, case, person or suffix), all plausible, none invented; exactly one fits both the sentence and the translation, and answers contains it. Vary the position of the right one.
- fill: answers lists every correct form; options is empty.
- fix: text has exactly one realistic mistake and no gap; wrong is that word, occurring once; answers has its corrected form; options is empty. For the other types wrong is an empty string.
- bg: a natural Bulgarian translation that makes the answer unambiguous.
- explain: one short sentence in Bulgarian on why the answer is right.
- words: every content word of the finished correct sentence in order, without function words and proper names. form is written exactly as in the sentence. lemma is the dictionary form; when the word is in the learner's dictionary, copy that headword exactly. bg is the Bulgarian meaning, level its CEFR level.

Before answering, solve each task yourself and replace any task with a second possible answer or an unnatural sentence.`;

  function prompt(plan, level, entries) {
    const side = C.turkishSide(entries), other = side === "a" ? "b" : "a";
    const words = (entries.length > MAX_WORDS ? C.shuffle(entries.slice()).slice(0, MAX_WORDS) : entries).map(e => `${e[side]} = ${e[other]}`);
    const topics = [...new Set(plan.map(p => p.topic))].map(t => ({ topic: t.key, title: t.title_tr, pattern: t.pattern, rule: t.rule_bg, usage: t.usage_bg,
      forms: t.forms.map(f => `${f.label}: ${f.form}`), exceptions: t.exceptions_bg, common_mistakes: t.mistakes_bg }));
    return `<level>${level}</level>\n<dictionary>\n${words.join("\n")}\n</dictionary>\n<rules>\n${JSON.stringify(topics)}\n</rules>\n<tasks>\n`
      + plan.map((p, i) => `n=${i + 1} topic=${p.topic.key} type=${p.type} new_word=${p.fresh}`).join("\n") + "\n</tasks>";
  }

  /* Кои теми: първо сгрешените и най-малко упражняваните */
  function plan(topics, data, level, types) {
    const seen = t => Object.keys(data.grammar).filter(id => id.startsWith(t.key + "#"));
    const order = C.shuffle(topics.slice()).map(t => {
      const recs = seen(t).map(id => data.grammar[id]);
      return [recs.length - 4 * recs.filter(r => C.level(r) === "weak").length, t];
    }).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    const rate = C.newRate(level, data.entries.length);
    return Array.from({ length: BATCH }, (_, i) => ({ topic: order[i % order.length], type: types[i % types.length],
      fresh: Math.floor((i + 1) * rate) > Math.floor(i * rate) }));
  }

  function explain(e, A) {
    if (e instanceof A.AuthenticationError || e instanceof A.PermissionDeniedError) return "Ключът не е приет. Проверете го в „AI задачи“.";
    if (e instanceof A.RateLimitError) return "Достигнат е лимитът на ключа. Опитайте по-късно.";
    if (e instanceof A.BadRequestError) return "Заявката е отказана. Проверете дали в профила в Anthropic има кредит.";
    if (e instanceof A.APIConnectionError) return "Няма връзка с Anthropic. Опитайте пак.";
    if (e instanceof A.APIError) return "Услугата на Anthropic не отговаря. Опитайте по-късно.";
    return e.message;
  }

  /* Връща новите задачи; хвърля грешка с разбираем текст. */
  async function generate(topics, data, level, types) {
    const { key, model } = settings(), A = await loadSdk(), wanted = plan(topics, data, level, types);
    try {
      const client = new A({ apiKey: key, dangerouslyAllowBrowser: true });      // ключът е на самия потребител
      const reply = await client.beta.messages.stream({
        model, max_tokens: 64000, system: SYSTEM,
        output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
        betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        messages: [{ role: "user", content: prompt(wanted, level, data.entries) }]
      }).finalMessage();
      const u = reply.usage, [inp, out] = MODELS[model].price;
      saveSettings({ spent: settings().spent + (u.input_tokens * inp + u.output_tokens * out) / 1e6 });
      if (reply.stop_reason !== "end_turn") throw new Error("Този път не се получиха задачи. Опитайте пак.");
      const lex = C.lexicon(data.entries), stamp = Date.now().toString(36), texts = new Set((data.ai || []).map(q => q.text));
      const parsed = JSON.parse(reply.content.filter(b => b.type === "text").map(b => b.text).join(""));
      const good = [];
      for (const raw of parsed.tasks) {
        const want = wanted[raw.n - 1], q = want && C.checkTask(raw, want.topic.key, level, lex);
        if (!q || q.type !== want.type || texts.has(q.text)) continue;
        texts.add(q.text);
        good.push({ id: `${q.topic}#ai-${stamp}-${raw.n}`, live: true, ...q });
      }
      if (!good.length) throw new Error("Този път не се получиха годни задачи. Опитайте пак.");
      return good;
    } catch (e) {
      throw new Error(e instanceof SyntaxError ? "Този път не се получиха задачи. Опитайте пак." : explain(e, A));
    }
  }

  window.AI = { MODELS, settings, saveSettings, forget, generate, plan, prompt, SYSTEM, SCHEMA };
})();
