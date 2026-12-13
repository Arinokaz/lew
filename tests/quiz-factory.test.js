import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";

import {
  QUIZ_FACTORIES,
  QUIZ_TYPES,
  quizEnToL1,
  quizL1ToEn,
  quizAudioToEn,
  quizAudioTypeIn,
  quizTypeIn,
  quizCloze,
  quizClozeChoice,
  quizTileL1En,
  quizPreview,
  buildQuiz,
  xpForQuizType,
  invalidateDistractorCache,
} from "../docs/src/services/quiz-factory.js";
import { pointsForQuizType } from "../docs/src/services/srs.js";
import db from "../docs/src/services/db.js";
import { todayKey } from "../docs/src/services/date.js";
import { t } from "../docs/src/services/i18n.js";
import { readFile } from "node:fs/promises";
import { mapAll } from "../docs/src/services/import.js";
import { senses } from "../docs/data/learning-cards.js";

function makeWord(overrides = {}) {
  return {
    id: 100,
    word: "river",
    translations: { ru: "река", ua: "річка" },
    type: "noun",
    level: "A2",
    audio: { us_mp3: "https://example/river.mp3" },
    examples: [{ en: "Cross the river.", ru: "Пересеки реку.", ua: "Перейди річку." }],
    ...overrides,
  };
}

test("every shipped sense has one target and its bilingual cloze restores the original sentence", async () => {
  const raw = JSON.parse(await readFile(new URL("../docs/data/words.json", import.meta.url), "utf8"));
  const words = mapAll(raw);
  assert.equal(Object.keys(senses).length, words.length);
  const translationPrompts = new Map();
  for (const word of words) {
    const sense = senses[word.id];
    assert.deepEqual(sense.slice(0, 3), [word.word, word.type, word.level]);
    for (const lang of ["ru", "ua"]) {
      const card = await quizCloze(word, lang);
      assert.equal(card.tag, "quiz-cloze", `${word.id}: ${word.word}`);
      assert.equal(card.attrs.target, word.word);
      assert.ok(card.attrs.translation && word.translations[lang]);
      assert.equal(card.attrs.sentence.replace("___", word.word).toLowerCase(), word.examples[0].en.toLowerCase());
      const { attrs } = await quizTypeIn(word, lang);
      const key = JSON.stringify([lang, word.type, attrs.prompt]);
      if (translationPrompts.has(key)) assert.equal(translationPrompts.get(key), word.word);
      translationPrompts.set(key, word.word);
    }
  }
  const byId = new Map(words.map(w => [w.id, w]));
  assert.equal(byId.get(612).translations.ru, "брать взаймы");
  assert.equal(byId.get(3017).translations.ru, "давать взаймы");
  for (const id of [3042, 3043]) {
    const word = byId.get(id);
    assert.equal((await quizEnToL1(word, "ru")).attrs.prompt, word.examples[0].en);
  }
  for (const factory of [quizTypeIn, quizL1ToEn, quizTileL1En]) {
    const card = await factory(byId.get(1), "ru");
    assert.match(card.attrs.prompt, /покидать.*___/);
    assert.doesNotMatch(card.attrs.prompt, /\babandon\b/i);
  }
});

before(async () => {
  if (!db.isOpen()) await db.open();
  await db.words.clear();
  await db.progress.clear();
  await db.words.bulkPut([
    makeWord({ id: 1, word: "river", type: "noun" }),
    makeWord({ id: 2, word: "mountain", type: "noun" }),
    makeWord({ id: 3, word: "forest", type: "noun" }),
    makeWord({ id: 4, word: "ocean", type: "noun" }),
    makeWord({ id: 5, word: "valley", type: "noun" }),
    makeWord({ id: 6, word: "desert", type: "noun" }),
    makeWord({ id: 7, word: "meadow", type: "noun" }),
    makeWord({ id: 8, word: "stream", type: "noun" }),
    makeWord({ id: 9, word: "lake", type: "noun" }),
    makeWord({ id: 10, word: "creek", type: "noun" }),
    makeWord({ id: 100, word: "river2", type: "noun" }),
    makeWord({ id: 101, word: "mountain2", type: "noun" }),
    makeWord({ id: 102, word: "forest2", type: "noun" }),
    makeWord({ id: 103, word: "ocean2", type: "noun" }),
  ].map(w => ({ ...w, translations: { ru: `перевод ${w.word}` } })));
  const today = todayKey();
  await db.progress.bulkPut([
    { wordId: 2, points: 60, lastTouchedDate: today, accumulatedToday: 0 },
    { wordId: 3, points: 60, lastTouchedDate: today, accumulatedToday: 0 },
    { wordId: 4, points: 80, lastTouchedDate: today, accumulatedToday: 0 },
    { wordId: 5, points: 60, lastTouchedDate: null, accumulatedToday: 0 },
    { wordId: 6, points: 80, lastTouchedDate: null, accumulatedToday: 0 },
    { wordId: 7, points: 80, lastTouchedDate: null, accumulatedToday: 0 },
  ]);
  invalidateDistractorCache();
});

describe("pointsForQuizType (points-based rules)", () => {
  test("easy = 5", () => {
    assert.equal(pointsForQuizType("en-to-l1"), 5);
    assert.equal(pointsForQuizType("l1-to-en"), 5);
    assert.equal(pointsForQuizType("audio-to-en"), 5);
  });
  test("medium = 10", () => {
    assert.equal(pointsForQuizType("tile-l1-en"), 10);
    assert.equal(pointsForQuizType("tile-audio-en"), 10);
  });
  test("hard = 20", () => {
    assert.equal(pointsForQuizType("type-in"), 20);
    assert.equal(pointsForQuizType("cloze"), 20);
    assert.equal(pointsForQuizType("audio-type-in"), 20);
  });
  test("cloze-choice = 5 (easy)", () => {
    assert.equal(pointsForQuizType("cloze-choice"), 5);
  });
});

describe("QUIZ_TYPES registry completeness", () => {
  test("9 types registered (preview excluded from grid)", () => {
    assert.equal(QUIZ_TYPES.length, 9);
    assert.ok(!QUIZ_TYPES.includes("preview"), "preview must not appear in the selector grid");
  });
  test("includes audio-type-in (new)", () => {
    assert.ok(QUIZ_TYPES.includes("audio-type-in"));
  });
  test("every factory is callable", () => {
    for (const t of QUIZ_TYPES) {
      assert.equal(typeof QUIZ_FACTORIES[t], "function", `Missing: ${t}`);
    }
  });
  test("preview registered in QUIZ_FACTORIES even though not in grid", () => {
    assert.equal(typeof QUIZ_FACTORIES["preview"], "function");
  });
});

describe("quiz factory specs return correct tags and attrs", () => {
  test("quizEnToL1 returns quiz-choice with 4 options", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizEnToL1(word, "ru");
    assert.equal(spec.tag, "quiz-choice");
    const options = JSON.parse(spec.attrs.options);
    assert.equal(options.length, 4);
    assert.equal(new Set(options).size, 4);
    assert.ok(options.includes("река"));
    assert.equal(spec.attrs.prompt, "river2");
  });

  test("quizL1ToEn returns quiz-choice with translation prompt", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizL1ToEn(word, "ru");
    assert.equal(spec.tag, "quiz-choice");
    assert.equal(spec.attrs.prompt, "река");
    const options = JSON.parse(spec.attrs.options);
    assert.ok(options.includes("river2"));
  });

  test("quizAudioToEn returns quiz-choice with audio", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizAudioToEn(word, "ru");
    assert.equal(spec.tag, "quiz-choice");
    assert.equal(spec.attrs.prompt, t("quizType.audio-to-en"));
    assert.equal(spec.attrs["audio-url"], "https://example/river.mp3");
  });

  test("audio choices exclude homophones and typing gives a meaning cue", async () => {
    const son = makeWord({ id: 501, word: "son", level: "A1", phonetics: { us: "/sʌn/" },
      audio: { us_mp3: "son.mp3" }, translations: { ru: "сын" }, examples: [{ en: "His son is five." }] });
    const sun = makeWord({ id: 502, word: "sun", level: "A1", phonetics: { us: "/sʌn/" }, audio: { us_mp3: "sun.mp3" } });
    await db.words.bulkPut([son, sun]);
    invalidateDistractorCache();
    try {
      assert.deepEqual(JSON.parse((await quizAudioToEn(son, "ru")).attrs.options), ["son"]);
      assert.match((await quizAudioTypeIn(son, "ru")).attrs.prompt, /сын · His ___ is five/);
    } finally {
      await db.words.bulkDelete([son.id, sun.id]);
      invalidateDistractorCache();
    }
  });

  test("quizTypeIn returns quiz-input with prompt + target", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizTypeIn(word, "ru");
    assert.equal(spec.tag, "quiz-input");
    assert.equal(spec.attrs.prompt, "река");
    assert.equal(spec.attrs.target, "river2");
  });

  test("quizAudioTypeIn returns quiz-input with audio-url", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizAudioTypeIn(word, "ru");
    assert.equal(spec.tag, "quiz-input");
    assert.equal(spec.attrs.prompt, t("quizType.audio-type-in"));
    assert.equal(spec.attrs.target, "river2");
    assert.equal(spec.attrs["audio-url"], "https://example/river.mp3");
  });

  test("quizCloze masks the word in example sentence", async () => {
    const word = makeWord({ id: 1, word: "river" });
    const spec = await quizCloze(word, "ru");
    assert.equal(spec.tag, "quiz-cloze");
    assert.ok(spec.attrs.sentence.includes("___"));
    assert.equal(spec.attrs.target, "river");
  });

  test("quizClozeChoice returns quiz-cloze with options", async () => {
    const word = makeWord({ id: 1, word: "river" });
    const spec = await quizClozeChoice(word, "ru");
    assert.equal(spec.tag, "quiz-cloze");
    const options = JSON.parse(spec.attrs.options);
    assert.equal(options.length, 4);
    assert.ok(options.includes("river"));
  });

  test("quizTileL1En (l1 mode) returns quiz-letters", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizTileL1En(word, "ru", "l1");
    assert.equal(spec.tag, "quiz-letters");
    assert.equal(spec.attrs.prompt, "река");
    assert.equal(spec.attrs.target, "river2");
  });

  test("quizTileL1En (audio mode) returns quiz-letters with audio-url", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizTileL1En(word, "ru", "audio");
    assert.equal(spec.tag, "quiz-letters");
    assert.equal(spec.attrs.prompt, t("quizType.tile-audio-en"));
    assert.equal(spec.attrs["audio-url"], "https://example/river.mp3");
  });
});

describe("distractor selection — excludes today's pool", () => {
  test("rare parts of speech still get four distinct answers from the same level", async () => {
    const word = makeWord({ word: "the", type: "article" });
    const spec = await quizL1ToEn(word, "ru", ["A1", "A2"]);
    assert.equal(new Set(JSON.parse(spec.attrs.options)).size, 4);
  });
  test("does not include words touched today", async () => {
    const word = makeWord({ id: 1, word: "river" });
    for (let i = 0; i < 50; i++) {
      const spec = await quizL1ToEn(word, "ru");
      const options = JSON.parse(spec.attrs.options);
      assert.ok(!options.includes("mountain"), "mountain touched today, must be excluded");
      assert.ok(!options.includes("forest"), "forest touched today, must be excluded");
      assert.ok(!options.includes("ocean"), "ocean touched today, must be excluded");
      invalidateDistractorCache();
    }
  });

  test("prefers words at stage >= 2 (points >= 40)", async () => {
    const word = makeWord({ id: 1, word: "river" });
    const seenPreferred = new Set();
    for (let i = 0; i < 100; i++) {
      const spec = await quizL1ToEn(word, "ru");
      const options = JSON.parse(spec.attrs.options);
      for (const o of options) {
        if (["valley", "desert", "meadow"].includes(o)) seenPreferred.add(o);
      }
      invalidateDistractorCache();
    }
    assert.ok(seenPreferred.size >= 1, "should use at least one preferred distractor across runs");
  });
});

describe("audio-type-in (new quiz)", () => {
  test("buildQuiz resolves audio-type-in", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await buildQuiz("audio-type-in", word, "ru");
    assert.equal(spec.tag, "quiz-input");
    assert.equal(spec.attrs.target, "river2");
    assert.ok(spec.attrs["audio-url"]);
  });
});

describe("preview (study mode) quiz", () => {
  test("quizPreview returns quiz-preview tag with serialized word + lang", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await quizPreview(word, "ua");
    assert.equal(spec.tag, "quiz-preview");
    assert.equal(spec.attrs.lang, "ua");
    const parsed = JSON.parse(spec.attrs["word-data"]);
    assert.equal(parsed.word, "river2");
    assert.equal(parsed.translations.ua, "річка");
  });

  test("buildQuiz resolves preview", async () => {
    const word = makeWord({ id: 100, word: "river2" });
    const spec = await buildQuiz("preview", word, "ru");
    assert.equal(spec.tag, "quiz-preview");
    assert.ok(spec.attrs["word-data"]);
  });

  test("preview grants 1 SRS pt", () => {
    assert.equal(pointsForQuizType("preview"), 1);
  });

  test("xpForQuizType gives 1 for preview", () => {
    assert.equal(xpForQuizType("preview", true), 1);
    assert.equal(xpForQuizType("preview", false), 1, "wrong xp floor still 1");
  });
});
