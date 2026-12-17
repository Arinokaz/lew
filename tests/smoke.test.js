import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";

describe("smoke test — components and pages", () => {
  let dom;

  before(async () => {
    dom = new JSDOM(
      `<!doctype html><html><body><div id="app"></div></body></html>`,
      {
        url: "http://localhost:8765/",
        pretendToBeVisual: true,
      }
    );
    Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true, writable: true });
    globalThis.document = dom.window.document;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.customElements = dom.window.customElements;
    globalThis.CustomEvent = dom.window.CustomEvent;
    globalThis.localStorage = dom.window.localStorage;
    globalThis.location = dom.window.location;
    globalThis.history = dom.window.history;
    Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
    globalThis.requestAnimationFrame = dom.window.requestAnimationFrame;
    globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame;
  });

  test("all components register custom elements", async () => {
    await import("../docs/src/components/toast.js");
    await import("../docs/src/components/word-card.js");
    await import("../docs/src/components/audio-player.js");
    await import("../docs/src/components/quiz-choice.js");
    await import("../docs/src/components/quiz-letters.js");
    await import("../docs/src/components/quiz-input.js");
    await import("../docs/src/components/quiz-cloze.js");
    await import("../docs/src/components/quiz-preview.js");
    await import("../docs/src/components/progress-bar.js");
    await import("../docs/src/components/streak-badge.js");
    await import("../docs/src/components/stat-tile.js");
    await import("../docs/src/components/toggle.js");
    await import("../docs/src/components/slider.js");
    await import("../docs/src/components/level-meter.js");

    const expected = [
      "toast-stack",
      "word-card",
      "audio-player",
      "quiz-choice",
      "quiz-letters",
      "quiz-input",
      "quiz-cloze",
      "quiz-preview",
      "progress-bar",
      "streak-badge",
      "stat-tile",
      "lew-toggle",
      "lew-slider",
      "level-meter",
    ];
    for (const tag of expected) {
      assert.ok(customElements.get(tag), `Custom element ${tag} not registered`);
    }
  });

  test("toggle component toggles on click", async () => {
    const t = document.createElement("lew-toggle");
    document.body.appendChild(t);
    assert.ok(!t.hasAttribute("checked"));
    t.click();
    assert.ok(t.hasAttribute("checked"));
    t.click();
    assert.ok(!t.hasAttribute("checked"));
  });

  test("progress-bar renders value/max", async () => {
    const p = document.createElement("progress-bar");
    p.setAttribute("value", "30");
    p.setAttribute("max", "100");
    document.body.appendChild(p);
    assert.ok(p.innerHTML.includes("progress-bar__fill"));
  });

  test("streak-badge shows count", async () => {
    const s = document.createElement("streak-badge");
    s.setAttribute("count", "5");
    document.body.appendChild(s);
    assert.ok(s.innerHTML.includes("5"));
  });

  test("quiz-choice renders prompt and options", async () => {
    const q = document.createElement("quiz-choice");
    q.setAttribute("prompt", "test");
    q.setAttribute("options", '["a","b","c","d"]');
    q.setAttribute("correct-index", "1");
    document.body.appendChild(q);
    const opts = q.querySelectorAll(".quiz__option");
    assert.equal(opts.length, 4);
  });

  test("quiz-preview renders headword, translation and got-it button", async () => {
    const word = {
      id: 1,
      word: "river",
      translations: { ru: "река", ua: "річка" },
      type: "noun",
      level: "A2",
      audio: { us_mp3: "https://example.com/a.mp3", uk_mp3: "https://example.com/b.mp3" },
      phonetics: { us: "/ˈrɪvər/", uk: "/ˈrɪvə/" },
      examples: [{ en: "Cross the river.", ru: "Пересеки реку." }],
    };
    const q = document.createElement("quiz-preview");
    q.setAttribute("word-data", JSON.stringify(word));
    q.setAttribute("lang", "ru");
    document.body.appendChild(q);
    assert.ok(q.querySelector(".quiz-preview__headword"), "headword missing");
    assert.ok(q.querySelector("audio-player"), "audio-player missing");
    assert.ok(q.innerHTML.includes("река"), "translation missing");
    assert.ok(q.innerHTML.includes("Cross the river."), "example missing");
    const btn = q.querySelector('[data-action="next"]');
    assert.ok(btn, "got-it button missing");
  });

  test("quiz-preview fires studied:true instantly on advance", async () => {
    const word = { id: 2, word: "cat", translations: { ru: "кот" }, type: "noun", level: "A1", audio: {}, phonetics: {}, examples: [] };
    const q = document.createElement("quiz-preview");
    q.setAttribute("word-data", JSON.stringify(word));
    q.setAttribute("lang", "ru");
    document.body.appendChild(q);
    let payload = null;
    q.setOnAnswer((p) => { payload = p; });
    q.querySelector('[data-action="next"]').click();
    assert.ok(payload, "onAnswer should fire synchronously for studied");
    assert.equal(payload.studied, true);
    assert.equal(payload.correct, true);
  });

  test("router module loads", async () => {
    const r = await import("../docs/src/router.js");
    assert.equal(typeof r.go, "function");
    assert.equal(typeof r.currentPath, "function");
  });

  test("placement tolerates a single slip, respects gaps and suggests C1 only after a perfect run", async () => {
    const { startPlacement } = await import("../docs/src/services/learning-card.js");
    const run = misses => {
      const probe = startPlacement("ua");
      let result;
      for (const [i, card] of probe.cards.entries()) {
        const answer = card.options.findIndex(option => option.correct);
        result = probe.answer(misses.includes(i) ? (answer + 1) % 4 : answer);
        if (i < 7) assert.equal(result, null);
      }
      return result;
    };
    for (let i = 0; i < 8; i++) assert.equal(run([i]).level, "B2");
    assert.deepEqual(run([5, 6, 7]), { level: "B1", correct: 5, total: 8, scores: { A1: 2, A2: 2, B1: 1, B2: 0 } });
    assert.equal(run([2, 3]).level, "A2");
    assert.equal(run([]).level, "C1");
  });

  test("placement can be abandoned, accepted or overridden without recording quiz attempts", async t => {
    const { default: db, clearAll } = await import("../docs/src/services/db.js");
    const { mount } = await import("../docs/src/pages/onboarding.js");
    const { placementCards } = await import("../docs/src/services/learning-card.js");
    const settings = await import("../docs/src/services/settings.js");
    await clearAll();
    const root = document.createElement("main");
    document.body.append(root);
    const cleanup = await mount(root);
    t.after(() => { cleanup(); root.remove(); });
    const click = selector => root.querySelector(selector).click();
    const next = () => click("[data-action=next]");
    const start = async () => {
      click("[data-placement]");
      await t.waitFor(() => assert.ok(root.querySelector("[data-probe]")));
    };
    next(); next(); next();
    click("[data-level=A2]");
    await start();
    click('[data-probe="-1"]');
    click("[data-manual]");
    assert.equal(root.querySelector("[data-level][aria-pressed=true]").dataset.level, "A2");
    await start();
    for (let i = 0; i < 8; i++) click('[data-probe="-1"]');
    assert.match(root.querySelector("h1").textContent, /A1/);
    click("[data-manual]");
    await start();
    for (const [i, card] of placementCards("ru").entries()) {
      const answer = card.options.find(option => option.correct).text;
      if (!i) click('[data-probe="-1"]');
      else [...root.querySelectorAll("[data-probe]")].find(btn => btn.textContent === answer).click();
    }
    assert.equal(document.activeElement, root.querySelector("h1"));
    assert.match(root.querySelector("[data-action=next]").textContent, /B2/);
    assert.deepEqual([...root.querySelectorAll(".placement-score dd")].map(el => el.textContent), ["1/2", "2/2", "2/2", "2/2"]);
    next();
    assert.ok(root.querySelector("[data-norm]"));
    click("[data-action=back]");
    click("[data-manual]");
    click("[data-level=B1]");
    next();
    click("[data-action=back]");
    assert.equal(root.querySelector("[data-level][aria-pressed=true]").dataset.level, "B1");
    assert.equal(settings.get("activeLevels")[0], "A1");
    for (const table of [db.progress, db.stats, db.achievements]) assert.equal(await table.count(), 0);
  });

  test("failed bonus and debt reads still show the recorded review and release the exit guard", async t => {
    const { default: db, clearAll } = await import("../docs/src/services/db.js");
    const { createProgress } = await import("../docs/src/services/srs.js");
    const { todayKey } = await import("../docs/src/services/date.js");
    const { mount } = await import("../docs/src/pages/repeat.js");
    const root = document.createElement("main");
    document.body.append(root);
    await clearAll();
    await db.words.put({ id: 36, word: "accompany", type: "verb", level: "B2", translations: { ru: "сопровождать" } });
    await db.progress.put({ ...createProgress(36), points: 20, nextReview: 1 });
    const cleanup = await mount(root);
    t.after(() => {
      cleanup();
      root.remove();
    });
    t.mock.method(window, "scrollTo", () => {});
    const put = db.stats.put.bind(db.stats);
    t.mock.method(db.stats, "put", async row => {
      if (row.minutes) throw new Error("bonus write failed");
      return put(row);
    });
    const errors = t.mock.method(console, "error", () => {});
    const waitFor = async selector => {
      await t.waitFor(() => assert.ok(root.querySelector(selector)), { interval: 10 });
      return root.querySelector(selector);
    };
    root.querySelector('[data-type="type-in"]').click();
    const input = await waitFor("quiz-input input");
    t.mock.method(db.progress, "toArray", async () => { throw new Error("remaining debt failed"); }, { times: 1 });
    input.value = "accompany";
    root.querySelector('[data-action="submit"]').click();
    await waitFor(".session-result [role=alert]");
    assert.equal(errors.mock.calls[0].arguments[1].message, "bonus write failed");
    assert.equal(errors.mock.calls[1].arguments[1].message, "remaining debt failed");
    assert.equal(document.body.dataset.quizActive, undefined);
    assert.ok(root.querySelector(".session-result a"));
    assert.ok(root.querySelector('.session-result [data-action="again"]'));
    assert.match(root.querySelector(".session-result__metrics").textContent, /\+10 XP/);
    assert.equal((await db.stats.get(todayKey())).xp, 10);
    assert.equal((await db.progress.get(36)).points, 40);
  });

  test("skips and stale answers give no bonus, accuracy or postcard", async () => {
    const { finishQuiz } = await import("../docs/src/quiz-session.js");
    const { showSessionResult } = await import("../docs/src/components/session-result.js");
    const word = { id: 123, word: "apple", type: "noun" };
    const answers = [{ word, correct: true, stale: true }, { word, skipped: true, correct: false }];
    const bonus = await finishQuiz(answers, Date.now());
    assert.equal(bonus, 0);
    const root = document.createElement("main");
    showSessionResult(root, answers, bonus);
    assert.equal(root.querySelector(".companion-postcard-token"), null);
    assert.doesNotMatch(root.querySelector(".session-result__metrics").textContent, /0 \/ 2|\+25/);
  });

  test("typing letter tiles leaves punctuation in place in both quiz modes", async () => {
    for (const target of ["ice cream", "T-shirt", "o'clock"]) {
      for (const audio of [false, true]) {
        const el = document.createElement("quiz-letters");
        el.setAttribute("target", target);
        if (audio) el.setAttribute("audio-url", "test.mp3");
        document.body.append(el);
        try {
          if (audio) {
            el._heardAudio = true;
            el._syncAudioGate();
          }
          const result = new Promise(resolve => el.setOnAnswer(resolve));
          assert.ok([...el.querySelectorAll("[data-tile]")].every(tile => /^[a-z]$/.test(tile.textContent)));
          for (const key of target) document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key }));
          assert.equal(el.querySelector(".tile-builder__slots").textContent.replaceAll("\u00a0", " "), target.toLowerCase());
          el.querySelector('[data-action=submit]').click();
          assert.equal((await result).correct, true);
        } finally {
          el.remove();
        }
      }
    }
  });

  test("settings module initializes with defaults", async () => {
    const s = await import("../docs/src/services/settings.js");
    assert.equal(s.get("theme"), "auto");
    assert.equal(s.get("dailyNorm"), 15);
    assert.equal(s.get("repeatSessionSize"), 15);
    assert.deepEqual(s.get("activeLevels"), ["A1", "A2", "B1", "B2", "C1"]);
  });

  test("the result's paper saves the daily postcard and becomes an envelope only once", async () => {
    const { showSessionResult } = await import("../docs/src/components/session-result.js");
    const { postcards, savePostcard } = await import("../docs/src/services/companion-memory.js");
    const outlet = document.createElement("main");
    document.body.append(outlet);
    try {
      await savePostcard(456, "2000-01-01");
      const answers = [{ correct: true, word: { id: 123, word: "apple", type: "noun", translations: { ru: "яблоко" } } }];
      showSessionResult(outlet, answers, 0);
      const paper = outlet.querySelector(".companion-postcard-token");
      const postcard = outlet.querySelector("#lesson-postcard");
      assert.equal(paper.getAttribute("aria-expanded"), "false");
      assert.equal(postcard.hidden, true);
      assert.equal(paper.textContent.trim(), "A");
      assert.deepEqual(postcards().map(card => card.id), [456]);
      paper.click();
      paper.click();
      await Promise.resolve();
      assert.equal(paper.getAttribute("aria-expanded"), "true");
      assert.equal(paper.disabled, true);
      assert.equal(postcard.hidden, false);
      assert.equal(document.activeElement, postcard);
      assert.equal(postcard.querySelector("strong").textContent, "apple");
      assert.deepEqual(postcards().map(card => card.id), [456, 123]);
      showSessionResult(outlet, answers, 0);
      assert.equal(outlet.querySelector(".companion-postcard-token"), null);
    } finally {
      localStorage.removeItem("lew.companionPostcards");
      outlet.remove();
    }
  });

  test("visual styles are named in every language and persist independently of color mode", async () => {
    const settings = await import("../docs/src/services/settings.js");
    const i18n = await import("../docs/src/services/i18n.js");
    const { mount } = await import("../docs/src/pages/settings.js");
    const root = document.createElement("main");
    document.body.append(root);
    const previousLang = i18n.getLang();
    try {
      settings.set("theme", "dark");
      settings.set("visualStyle", settings.VISUAL_STYLES.at(-1));
      for (const lang of settings.UI_LANGS) {
        i18n.setLang(lang);
        await mount(root);
        const radios = [...root.querySelectorAll('input[name="visual-style"]')];
        assert.deepEqual(radios.map(radio => radio.value), settings.VISUAL_STYLES);
        for (const radio of radios) {
          assert.ok(!radio.labels[0].textContent.includes("settings.styles."));
          radio.click();
          assert.equal(document.documentElement.dataset.visualStyle, radio.value);
          assert.equal(document.documentElement.dataset.theme, "dark");
          assert.equal(JSON.parse(localStorage.getItem("lew.visualStyle")), radio.value);
        }
      }
      settings.set("theme", "auto");
      assert.equal(document.documentElement.dataset.theme, undefined);
      assert.equal(settings.get("visualStyle"), settings.VISUAL_STYLES.at(-1));
      settings.set("visualStyle", "retired-style");
      assert.equal(settings.get("visualStyle"), "classic");
    } finally {
      root.remove();
      settings.reset();
      i18n.setLang(previousLang);
    }
  });

  test("i18n module provides translations for all 3 langs", async () => {
    const i = await import("../docs/src/services/i18n.js");
    i.setLang("ru");
    assert.equal(i.t("nav.home"), "Главная");
    i.setLang("ua");
    assert.equal(i.t("nav.home"), "Головна");
    i.setLang("en");
    assert.equal(i.t("nav.home"), "Home");
  });

  test("nav keys exist for all 7 routes across 3 langs", async () => {
    const i = await import("../docs/src/services/i18n.js");
    const keys = ["home", "learn", "repeat", "quiz", "stats", "dictionary", "settings"];
    for (const lang of ["ru", "ua", "en"]) {
      i.setLang(lang);
      for (const k of keys) {
        const v = i.t(`nav.${k}`);
        assert.notEqual(v, `nav.${k}`, `Missing nav.${k} for lang=${lang}`);
      }
    }
  });

  test("setQuizActive toggles body dataset (only in browser)", async () => {
    const qs = await import("../docs/src/quiz-state.js");
    qs.setQuizActive(true);
    assert.equal(document.body.dataset.quizActive, "true");
    qs.setQuizActive(false);
    assert.equal(document.body.dataset.quizActive, undefined);
  });

  test("quiz-choice saves immediately and advances after correct feedback", async () => {
    await import("../docs/src/components/quiz-choice.js");
    const q = document.createElement("quiz-choice");
    q.setAttribute("prompt", "test");
    q.setAttribute("options", '["a","b","c","d"]');
    q.setAttribute("correct-index", "0");
    document.body.appendChild(q);

    let called = 0;
    let advanced = 0;
    let lastCorrect = null;
    q.setOnAnswer(({ correct }) => {
      called += 1;
      lastCorrect = correct;
    }, () => { advanced += 1; });

    const optBtn = q.querySelectorAll(".quiz__option")[0];
    optBtn.click();
    assert.equal(called, 1, "record the answer immediately");
    assert.equal(advanced, 0, "keep the correct feedback visible");
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(called, 1, "one saved attempt");
    assert.equal(advanced, 1);
    assert.equal(lastCorrect, true);
    q.remove();
  });

  test("xpEarned formats as +N XP, not [object Object]", async () => {
    const i = await import("../docs/src/services/i18n.js");
    i.setLang("ru");
    assert.equal(i.t("quiz.xpEarned", 25), "+25 XP");
    assert.equal(i.t("quiz.xpEarned", 0), "+0 XP");
  });

  test("results distinguish a full group from full marks, and keep the actual mistake as text", async () => {
    const { showSessionResult } = await import("../docs/src/components/session-result.js");
    const { todayKey } = await import("../docs/src/services/date.js");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const answers = Array.from({ length: 5 }, (_, id) => ({
      mode: "learn", correct: id > 0, guess: id === 0 ? "<b>Stream</b>" : "river",
      word: { id, word: "river", type: "noun", translations: { ru: "река" },
        audio: { us_mp3: "voice.mp3" }, examples: [{ en: "Cross the river.", ru: "Перейди реку." }] },
      progress: { points: id ? 20 : 0, lastTouchedDate: todayKey(), accumulatedToday: id ? 20 : 5 },
    }));
    showSessionResult(host, answers, 25);
    assert.equal(host.querySelectorAll(".study-chip").length, 5);
    assert.equal(host.querySelectorAll(".study-chip--done").length, 4);
    assert.equal(host.querySelector("progress-bar").getAttribute("value"), "85");
    assert.match(host.querySelector(".study-chip").textContent, /5\/20/);
    assert.deepEqual([...host.querySelectorAll(".study-rounds strong")].map(el => el.textContent), ["3", "2", "1"]);
    const recap = host.querySelector(".answer-review");
    assert.equal(recap.querySelector("bdi").textContent, "<b>Stream</b>");
    assert.equal(recap.querySelector("b"), null);
    assert.match(recap.textContent, /Cross the river/);
    assert.ok(recap.querySelector("audio-player"));
    answers[0].progress.accumulatedToday = 20;
    answers[0].event = "stage-up";
    showSessionResult(host, answers, 25);
    assert.equal(host.querySelector(".study-rounds"), null);
    assert.match(host.querySelector(".session-result__note").textContent, /1/);
    host.remove();
  });

  test("empty answers never reach grading; the same card remains usable for typing or skipping", () => {
    for (const tag of ["quiz-input", "quiz-cloze"]) {
      const card = document.createElement(tag);
      card.setAttribute("target", "river");
      document.body.appendChild(card);
      const answers = [];
      card.setOnAnswer(answer => answers.push(answer));
      const input = card.querySelector("input");
      input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter" }));
      input.value = "   ";
      card.querySelector('[data-action="submit"]').click();
      assert.equal(answers.length, 0);
      assert.equal(document.activeElement, input);
      assert.ok(card.querySelector(".quiz__input-hint").textContent);
      if (tag === "quiz-input") {
        input.value = "river";
        input.dispatchEvent(new dom.window.Event("input"));
        card.querySelector('[data-action="submit"]').click();
        assert.equal(answers[0].correct, true);
      } else {
        card.querySelector('[data-action="skip"]').click();
        assert.equal(answers[0].skipped, true);
      }
      card.remove();
    }
  });

  test("wrong typed cloze stays readable until Continue; a correct typed word is accepted", async () => {
    await import("../docs/src/components/quiz-cloze.js");
    for (const [guess, expected] of [["stream", false], [" River ", true]]) {
      const card = document.createElement("quiz-cloze");
      card.setAttribute("sentence", "Cross the ___.");
      card.setAttribute("target", "river");
      document.body.appendChild(card);
      let advanced = false;
      const answer = new Promise(resolve => card.setOnAnswer(result => {
        resolve(result);
      }, () => { advanced = true; }));
      card.querySelector("input").value = guess;
      card.querySelector('[data-action="submit"]').click();
      if (!expected) {
        assert.equal((await answer).correct, false);
        assert.equal(advanced, false);
        assert.match(card.querySelector(".quiz__correct-answer").textContent, /river/);
        card.querySelector(".quiz__continue").click();
        assert.equal(advanced, true);
      }
      assert.equal((await answer).correct, expected);
      card.remove();
    }
  });

  test("mastered reviews and secured practice never promise stage points", async () => {
    const { renderQuizSelector } = await import("../docs/src/quiz-selector.js");
    const { t, setLang } = await import("../docs/src/services/i18n.js");
    const host = document.createElement("div");
    for (const lang of ["en", "ua", "ru"]) {
      setLang(lang);
      const render = (options) => {
        host.innerHTML = renderQuizSelector({ items: ["en-to-l1"], poolSize: 2, withPreview: true, prefix: "repeat", ...options });
        return host.textContent;
      };
      assert.ok(render({ mastered: 2 }).includes(t("study.longHint")));
      assert.doesNotMatch(host.textContent, /\+\d|20 /);
      assert.ok(render({ mastered: 1 }).includes(t("study.mixed")));
      assert.match(host.textContent, /\+5/);
      assert.ok(render({ prefix: "learn", secured: true }).includes(t("study.secured")));
      assert.doesNotMatch(host.textContent, /\+\d|20 /);
    }
  });

  test("quiz-choice does NOT autoplay audio on render", async () => {
    await import("../docs/src/components/quiz-choice.js");
    const q = document.createElement("quiz-choice");
    q.setAttribute("prompt", "test");
    q.setAttribute("options", '["a","b","c","d"]');
    q.setAttribute("correct-index", "0");
    q.setAttribute("audio-url", "https://example.com/audio.mp3");
    document.body.appendChild(q);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(q._audioTimer, null, "audio timer must not be scheduled");
    assert.equal(q.querySelector(".quiz__option").disabled, true, "cannot guess before hearing the recording");
    q.remove();
  });

  test("quiz-letters does NOT replay audio when picking a letter", async () => {
    await import("../docs/src/components/quiz-letters.js");
    const q = document.createElement("quiz-letters");
    q.setAttribute("prompt", "test");
    q.setAttribute("target", "cat");
    q.setAttribute("extra", "1");
    q.setAttribute("audio-url", "https://example.com/audio.mp3");
    document.body.appendChild(q);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(q._audioTimer, null, "audio timer must not be scheduled on render");
    q._heardAudio = true;
    q._syncAudioGate();
    const tile = q.querySelector(".tile-builder__tile");
    tile.click();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(q._audioTimer, null, "audio timer must not be scheduled on letter pick");
    let replayed = 0;
    q._playAudio = () => { replayed += 1; };
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "a" }));
    document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "A", shiftKey: true }));
    assert.equal(replayed, 1, "Shift+A reserves replay without stealing a");
    q.remove();
  });
});
