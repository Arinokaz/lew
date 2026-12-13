import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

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
