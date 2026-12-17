import { test, describe, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { addDays, todayKey } from "../docs/src/services/date.js";

import "fake-indexeddb/auto";

let dom;

async function resetDb() {
  if (!indexedDB.databases) return;
  const dbs = await indexedDB.databases();
  await Promise.all(
    dbs.map(
      (db) =>
        new Promise((resolve) => {
          const req = indexedDB.deleteDatabase(db.name);
          req.onsuccess = req.onerror = req.onblocked = () => resolve();
        })
    )
  );
  try {
    const { invalidateCache } = await import("../docs/src/services/db.js");
    invalidateCache();
  } catch (e) {}
}

before(async () => {
  dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
  Object.defineProperty(globalThis, "window", { value: dom.window, configurable: true, writable: true });
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;
});

describe("db + SRS integration", () => {
  test("v3 migration and old backups upgrade word content without changing progress", async () => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { default: Dexie } = await import("../docs/src/vendor/dexie.min.mjs");
    const { importFromJson } = await import("../docs/src/services/backup.js");
    await db.delete();
    const old = new Dexie("lew");
    old.version(3).stores({
      words: "id, word, level, type", progress: "wordId, nextReview, lastReview, points, lastTouchedDate",
      stats: "date", achievements: "id, unlockedAt",
    });
    const word = { id: 36, word: "accompany", type: "verb", level: "B2",
      audio: { us_mp3: "https://www.oxfordlearnersdictionaries.com/media/english/us_pron/accompany.mp3" },
      translations: { ru: "сопровождать", ua: "супроводжувати" }, examples: [{ en: "She accompanied her friend." }] };
    const progress = { wordId: 36, points: 40, accumulatedToday: 5, nextReview: 12345 };
    await old.words.put(word);
    await old.progress.put(progress);
    old.close();
    await db.open();
    const updated = await db.words.get(36);
    assert.match(updated.examples[0].en, /\baccompany\b/);
    assert.deepEqual(updated.audio, word.audio);
    assert.deepEqual(await db.progress.get(36), progress);
    const backup = JSON.stringify({ data: { words: [word], progress: [progress], stats: [], achievements: [] } });
    for (const replace of [false, true]) {
      await importFromJson(backup, { replace });
      assert.deepEqual(await db.words.get(36), updated);
      assert.deepEqual(await db.progress.get(36), progress);
    }
  });
  test("a failed merge rolls back writes to earlier backup tables", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { importFromJson } = await import("../docs/src/services/backup.js");
    const word = { id: 7000, word: "before" };
    await db.words.put(word);
    await assert.rejects(importFromJson(JSON.stringify({ data: {
      words: [{ ...word, word: "after" }], progress: [{}],
    } })));
    assert.deepEqual(await db.words.get(word.id), word);
  });

  test("upgrading a v4 dictionary replaces the pronunciation of lead and keeps the due date", async () => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { default: Dexie } = await import("../docs/src/vendor/dexie.min.mjs");
    await db.delete();
    const old = new Dexie("lew");
    old.version(4).stores({
      words: "id, word, level, type", progress: "wordId, nextReview, lastReview, points, lastTouchedDate",
      stats: "date", achievements: "id, unlockedAt",
    });
    const progress = { wordId: 2980, points: 60, nextReview: 1234567, accumulatedToday: 10 };
    await old.progress.put(progress);
    await old.words.put({ id: 2980, word: "lead", type: "noun", level: "B1", phonetics: { us: "/liːd/" } });
    old.close();
    await db.open();
    const word = await db.words.get(2980);
    assert.deepEqual(word.phonetics, { us: "/led/", uk: "/led/" });
    assert.match(word.audio.us_mp3, /lead__us_2\.mp3$/);
    assert.match(word.audio.uk_mp3, /lead__gb_4\.mp3$/);
    assert.deepEqual(await db.progress.get(2980), progress);
  });

  test("v5 upgrade keeps a started group, its schedule and its original quota after a storage failure", async t => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { default: Dexie } = await import("../docs/src/vendor/dexie.min.mjs");
    const { getDailyLearnPool } = await import("../docs/src/services/srs.js");
    const settings = await import("../docs/src/services/settings.js");
    await db.delete();
    const old = new Dexie("lew");
    old.version(5).stores({
      words: "id, word, level, type", progress: "wordId, nextReview, lastReview, points, lastTouchedDate",
      stats: "date", achievements: "id, unlockedAt",
    });
    const ids = [6, 7, 0];
    const progress = { wordId: 6, points: 20, nextReview: Date.now() + 86400000, lastTouchedDate: todayKey(), accumulatedToday: 20 };
    await old.words.bulkPut(ids.map(id => ({ id, level: "A1" })));
    await old.progress.put(progress);
    old.close();
    localStorage.setItem(`lew.learnDailyPool.${todayKey()}`, JSON.stringify({ ids, quota: 5 }));
    await db.open();
    assert.deepEqual((await getDailyLearnPool(["A1"], 10)).map(w => w.id), ids);
    localStorage.clear();
    t.mock.method(console, "warn", () => {});
    t.mock.method(window.Storage.prototype, "setItem", () => { throw new DOMException("full", "QuotaExceededError"); });
    const previous = settings.get("dailyNorm");
    assert.equal(settings.set("dailyNorm", 25), false);
    assert.equal(settings.get("dailyNorm"), previous);
    assert.deepEqual((await getDailyLearnPool(["A1"], 10)).map(w => w.id), ids);
    assert.deepEqual(await db.progress.get(6), progress);
  });

  test("backup validates before replacing and restores preferences and postcards", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { exportToJson, importFromJson } = await import("../docs/src/services/backup.js");
    const settings = await import("../docs/src/services/settings.js");
    const word = { id: 8000, word: "bread", level: "A1", type: "noun", translations: { ru: "хлеб", ua: "хліб" } };
    await db.words.put(word);
    settings.set("visualStyle", "orbit");
    const cards = [{ id: word.id, day: todayKey() }];
    localStorage.setItem("lew.companionPostcards", JSON.stringify(cards));
    const poolKey = `lew.learnDailyPool.${todayKey()}`;
    const pool = { ids: [word.id], quota: settings.get("dailyNorm") };
    localStorage.setItem(poolKey, JSON.stringify(pool));
    const backup = await exportToJson();
    assert.deepEqual(backup.data.preferences.companionPostcards, cards);
    const data = { words: [word], progress: [], stats: [], achievements: [] };
    for (const payload of [
      { version: 999, data },
      { data: { ...data, words: [] } },
      { data: { ...data, words: [{ ...word, word: 23 }] } },
      { data: { ...data, words: [word, word] } },
      { data: { ...data, progress: [{ wordId: 99 }] } },
      { ...backup, words: 5948 },
      { ...backup, exportedAt: "not a date" },
      { ...backup, data: { ...backup.data, preferences: undefined } },
      { ...backup, data: { ...backup.data, words: [{ ...word, translations: { ru: "хлеб" } }] } },
      { ...backup, data: { ...backup.data, words: [{ ...word, level: "C2" }] } },
      { ...backup, progress: 1, data: { ...backup.data, progress: [{ wordId: word.id, points: 37 }] } },
      { ...backup, data: { ...backup.data, preferences: { companionPostcards: [...cards, ...cards] }, dailyPool: undefined } },
      { ...backup, data: { ...backup.data, dailyPool: { ...backup.data.dailyPool, ids: [99] } } },
    ]) {
      await assert.rejects(importFromJson(JSON.stringify(payload), { replace: true }));
      assert.deepEqual(await db.words.get(word.id), word);
      assert.equal(settings.get("visualStyle"), "orbit");
      assert.deepEqual(JSON.parse(localStorage.getItem(poolKey)), pool);
    }
    settings.set("visualStyle", "classic");
    localStorage.removeItem("lew.companionPostcards");
    localStorage.removeItem(poolKey);
    assert.equal((await importFromJson(JSON.stringify(backup), { replace: true })).preferencesRestored, true);
    assert.equal(settings.get("visualStyle"), "orbit");
    assert.deepEqual(JSON.parse(localStorage.getItem("lew.companionPostcards")), cards);
    assert.deepEqual(await db.meta.get("dailyPool"), { ...pool, day: todayKey() });
    backup.data.dailyPool.day = "2001-01-01";
    await importFromJson(JSON.stringify(backup), { replace: true });
    assert.equal(localStorage.getItem(poolKey), null);
    assert.equal(await db.meta.get("dailyPool"), null);
    settings.reset();
  });

  test("invalid dictionary imports leave existing words and progress intact", async t => {
    const { default: db, replaceWords } = await import("../docs/src/services/db.js");
    const { reimportDataset } = await import("../docs/src/services/backup.js");
    const { importFromArray } = await import("../docs/src/services/import.js");
    const word = { id: 7, word: "bread", type: "noun", level: "A1", translations: { ru: "хлеб", ua: "хліб" } };
    await db.words.put(word);
    await db.progress.put({ wordId: word.id, points: 40 });
    const entry = { id: 8, value: word };
    for (const input of [[], [entry, null], [entry, entry]]) await assert.rejects(importFromArray(input));
    await assert.rejects(replaceWords([{ ...word, id: 8 }]), /orphan/);
    const fetch = t.mock.method(globalThis, "fetch", async () => Response.json([]));
    await assert.rejects(reimportDataset());
    fetch.mock.mockImplementation(async () => Response.json([entry]));
    await assert.rejects(reimportDataset());
    assert.deepEqual(await db.words.toArray(), [word]);
    assert.deepEqual(await db.progress.toArray(), [{ wordId: 7, points: 40 }]);
  });

  test("backups preserve a started group separately from tomorrow's quota and levels", async () => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { getDailyLearnPool, recordQuizResult } = await import("../docs/src/services/srs.js");
    const { exportToJson, importFromJson } = await import("../docs/src/services/backup.js");
    const settings = await import("../docs/src/services/settings.js");
    await db.words.bulkPut(Array.from({ length: 12 }, (_, i) => ({
      id: 8000 + i, word: `word${i}`, level: i < 10 ? "A1" : "B1", type: "noun", translations: { ru: "слово", ua: "слово" },
    })));
    const pool = await getDailyLearnPool(["A1"], 5);
    await recordQuizResult(pool[0].id, "type-in", true);
    settings.set("dailyNorm", 10);
    settings.set("activeLevels", ["B1"]);
    const backup = await exportToJson();
    assert.equal(backup.data.dailyPool.quota, 5);
    localStorage.removeItem(`lew.learnDailyPool.${todayKey()}`);
    await importFromJson(JSON.stringify(backup), { replace: true });
    assert.equal(settings.get("dailyNorm"), 10);
    assert.deepEqual(settings.get("activeLevels"), ["B1"]);
    assert.deepEqual(await getDailyLearnPool(settings.get("activeLevels"), 10), pool);
    settings.reset();
  });

  test("a late answer is due at midnight, including old timestamps later that same day", async t => {
    const { default: db, invalidateCache } = await import("../docs/src/services/db.js");
    const { saveQuizAttempt } = await import("../docs/src/services/quiz-attempt.js");
    const { getDueBatch } = await import("../docs/src/services/srs.js");
    const { getStudyInsights } = await import("../docs/src/services/stats.js");
    const lastSecond = +new Date(2026, 2, 28, 23, 59, 59);
    t.mock.timers.enable({ apis: ["Date"], now: lastSecond });
    const word = { id: 710, level: "A1", word: "test" };
    await db.words.put(word);
    invalidateCache();
    const result = await saveQuizAttempt(word, "type-in", { correct: true }, "learn");
    assert.equal(result.progress.lastReview, lastSecond);
    assert.equal(result.progress.nextReview, +new Date(2026, 2, 29));
    const batch = () => getDueBatch(["A1"], 5);
    assert.equal((await batch()).debt.total, 0);
    t.mock.timers.tick(1000);
    assert.equal((await batch()).debt.total, 1);
    await db.progress.update(word.id, { nextReview: +new Date(2026, 2, 29, 19, 40) });
    invalidateCache("progress");
    const [{ progress }] = (await batch()).session;
    assert.equal((await getStudyInsights(["A1"])).due, 1);
    const review = await saveQuizAttempt(word, "type-in", { correct: true }, "repeat", Date.now(), progress);
    assert.equal(review.progress.nextReview, +new Date(2026, 3, 4));
    assert.equal((await batch()).debt.total, 0);
  });

  test("two open reviews cannot advance or demote an already rescheduled word", async () => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { createProgress } = await import("../docs/src/services/srs.js");
    const { saveQuizAttempt } = await import("../docs/src/services/quiz-attempt.js");
    const shown = { ...createProgress(10), points: 100, interval: 60, nextReview: 1 };
    await db.words.put({ id: 10 });
    await db.progress.put(shown);
    const submit = correct => saveQuizAttempt({ id: 10 }, "type-in", { correct }, "repeat", Date.now(), shown);
    const attempts = await Promise.all([submit(true), submit(true)]);
    assert.equal(attempts.filter(result => result.stale).length, 1);
    assert.equal((await submit(false)).stale, true);
    const saved = await db.progress.get(10);
    assert.deepEqual([saved.points, saved.interval, saved.repetition, saved.successCount], [100, 60, 1, 1]);
    assert.equal((await db.stats.get(todayKey())).reviewed, 1);
  });

  test("overnight learning cannot advance yesterday's graduates; due partial gains still add up", async () => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { createProgress } = await import("../docs/src/services/srs.js");
    const { saveQuizAttempt } = await import("../docs/src/services/quiz-attempt.js");
    const shown = { ...createProgress(10), points: 20, accumulatedToday: 20,
      lastTouchedDate: "2001-01-01", nextReview: Date.now() + 3600000 };
    await db.words.put({ id: 10 });
    await db.progress.put(shown);
    const submit = mode => saveQuizAttempt({ id: 10 }, "en-to-l1", { correct: true }, mode, Date.now(), shown);
    assert.equal((await submit("learn")).stale, true);
    assert.deepEqual(await db.progress.get(10), shown);
    assert.equal(await db.stats.count(), 0);
    shown.nextReview = 1;
    await db.progress.put(shown);
    await submit("repeat");
    assert.equal((await submit("repeat")).progress.accumulatedToday, 10);
  });

  test("a preview finishing a new stage counts toward the goal but never toward accuracy", async () => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { saveQuizAttempt } = await import("../docs/src/services/quiz-attempt.js");
    for (const id of [1, 2]) {
      await db.words.put({ id });
      const types = [...Array(3).fill("en-to-l1"), ...Array(5).fill("preview")];
      if (id === 2) types.reverse();
      for (const type of types) {
        await saveQuizAttempt({ id }, type, { correct: true, studied: type === "preview" }, "learn");
      }
      assert.equal((await db.progress.get(id)).points, 20);
    }
    const stats = await db.stats.get(todayKey());
    assert.deepEqual([stats.learned, stats.stageUps, stats.correct, stats.wrong], [2, 2, 6, 0]);
  });

  test("weekly skills count only graded attempts and distinct cards, including practice and delayed recall", async () => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { saveQuizAttempt } = await import("../docs/src/services/quiz-attempt.js");
    const { getStudyInsights } = await import("../docs/src/services/stats.js");
    const { exportToJson, readBackup } = await import("../docs/src/services/backup.js");
    const now = new Date();
    const { senses } = await import("../docs/data/learning-cards.js");
    const words = [0, 6, 7].map(id => {
      const [word, type, level, ru, ua] = senses[id];
      return { id, word, type, level, translations: { ru, ua } };
    });
    await db.words.bulkPut(words);
    await db.stats.put({ date: todayKey(addDays(now, -7)), correct: 2, wrong: 1, startedIds: [7], misses: { 0: 8 } });
    await db.progress.put({ wordId: 7, points: 40, nextReview: 1, lastReview: +addDays(now, -10) });
    await saveQuizAttempt(words[0], "preview", { correct: true, studied: true }, "learn");
    await saveQuizAttempt(words[0], "en-to-l1", { correct: false, skipped: true }, "learn");
    await saveQuizAttempt(words[0], "en-to-l1", { correct: false, guess: "private" }, "learn");
    await saveQuizAttempt(words[2], "tile-l1-en", { correct: true }, "repeat");
    await saveQuizAttempt(words[1], "audio-type-in", { correct: true }, "practice");
    await saveQuizAttempt(words[1], "type-in", { correct: true }, "practice");
    const data = await getStudyInsights(["A1"], now);
    assert.deepEqual([data.started, data.written, data.due], [2, 1, 1]);
    assert.deepEqual(data.previous, { correct: 2, total: 3 });
    assert.deepEqual(data.difficult, [{ word: words[0], count: 1 }]);
    assert.deepEqual(data.skills.choice, { correct: 0, total: 1 });
    assert.deepEqual(data.skills.writing, { correct: 2, total: 2 });
    assert.deepEqual(data.exercises["type-in"], { correct: 1, total: 1 });
    assert.deepEqual(data.exercises["audio-type-in"], { correct: 1, total: 1 });
    for (const key of ["delayed", "tiles", "listening"]) assert.deepEqual(data.skills[key], { correct: 1, total: 1 });
    const backup = await exportToJson();
    assert.doesNotMatch(JSON.stringify(backup), /private/);
    assert.deepEqual(readBackup(JSON.stringify(backup)).data.stats, backup.data.stats);
    backup.data.stats.at(-1).misses[999] = 1;
    assert.throws(() => readBackup(JSON.stringify(backup)), /missing words/);
  });

  test("quiz attempts roll back SRS if stats fail, retry once, and skip inaudible cards without grading", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { saveQuizAttempt } = await import("../docs/src/services/quiz-attempt.js");
    const word = { id: 777, word: "apple" };
    await db.words.put(word);
    const original = db.stats.put;
    db.stats.put = async () => { throw new Error("failed to write stats"); };
    try {
      await assert.rejects(saveQuizAttempt(word, "type-in", { correct: true }, "learn", Date.now()));
      assert.equal(await db.progress.get(word.id), undefined);
      assert.equal(await db.stats.get(todayKey()), undefined);
    } finally {
      db.stats.put = original;
    }
    const saved = await saveQuizAttempt(word, "type-in", { correct: true }, "learn", Date.now());
    assert.equal(saved.progress.points, 20);
    assert.equal((await db.stats.get(todayKey())).correct, 1);
    const progress = await db.progress.get(word.id);
    const stats = await db.stats.get(todayKey());
    for (const mode of ["learn", "repeat", "practice"]) {
      const ordinary = await saveQuizAttempt(word, "type-in", { correct: false, skipped: true }, mode);
      assert.equal(ordinary.xp, 0);
      const skipped = await saveQuizAttempt(word, "audio-type-in", { correct: false, skipped: true, unavailable: true }, mode, Date.now());
      assert.equal(skipped.xp, 0);
    }
    assert.deepEqual(await db.progress.get(word.id), progress);
    assert.deepEqual(await db.stats.get(todayKey()), stats);
  });

  test("old or malformed daily counters remain numeric when reviewed and charted", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { recordReview, getLast7DaysStats } = await import("../docs/src/services/stats.js");
    await db.stats.put({ date: todayKey(), correct: "2", reviewed: "unknown", xp: "8" });
    await recordReview({ correct: true, xp: 5 });
    const week = await getLast7DaysStats();
    assert.equal(week.length, 7);
    const today = week.at(-1);
    assert.deepEqual([today.reviewed, today.correct, today.wrong, today.xp], [1, 3, 0, 13]);
  });

  beforeEach(async () => {
    await resetDb();
    if (typeof localStorage !== "undefined") localStorage.clear();
  });

  test("restore protects Oxford identities and recording sources before replacing the current data", async () => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { exportToJson, importFromJson, InvalidExport } = await import("../docs/src/services/backup.js");
    const word = { id: 6, word: "about", type: "adverb", level: "A1" };
    const legacy = { version: 2, data: { words: [word], progress: [{ wordId: 6, points: 20 }], stats: [], achievements: [] } };
    const restore = data => importFromJson(JSON.stringify(data), { replace: true });
    await restore(legacy);
    const backup = await exportToJson();
    assert.equal(backup.data.words[0].translations.ru, "около");
    await restore(backup);
    for (const change of [{ type: "preposition" }, { level: "B1" }, { word: "a" },
      { audio: { uk_mp3: "https://example.org/voice.mp3" } }]) {
      const invalid = structuredClone(backup);
      Object.assign(invalid.data.words[0], change);
      await assert.rejects(restore(invalid));
    }
    legacy.data.words = [{ ...word, id: 8000 }];
    await assert.rejects(restore(legacy), /translations/);
    assert.equal((await db.progress.get(6)).points, 20);
    await db.words.update(6, { type: "preposition" });
    await assert.rejects(exportToJson(), InvalidExport);
  });

  test("a reset or restore cancels old learning, practice, review and bonus writes even with identical IDs", async () => {
    const { default: db, dataGeneration } = await import("../docs/src/services/db.js");
    const { saveQuizAttempt } = await import("../docs/src/services/quiz-attempt.js");
    const { importFromJson, resetAll } = await import("../docs/src/services/backup.js");
    const { addSessionBonus } = await import("../docs/src/services/stats.js");
    const word = { id: 6, word: "about", type: "adverb", level: "A1" };
    const restore = () => importFromJson(JSON.stringify({ data: {
      words: [word], progress: [], stats: [], achievements: [],
    } }), { replace: true });
    await restore();
    for (const change of [restore, resetAll]) {
      const generation = await dataGeneration();
      await change();
      for (const mode of ["learn", "repeat", "practice"]) {
        const answer = await saveQuizAttempt(word, "type-in", { correct: true }, mode, Date.now(), null, generation);
        assert.equal(answer.replaced, true);
        assert.equal(answer.xp, 0);
      }
      assert.equal(await addSessionBonus(25, 1, generation), null);
      assert.equal(await db.progress.count(), 0);
      assert.equal(await db.stats.count(), 0);
    }
    assert.equal((await saveQuizAttempt(word, "type-in", { correct: true }, "learn")).stale, true);
    assert.equal(await db.progress.count(), 0);
  });

  test("backup reminder counts from study, respects snooze, export and opt-out", async t => {
    const { default: db } = await import("../docs/src/services/db.js");
    const { reminderDue, snoozeReminder, recordExport } = await import("../docs/src/services/storage-status.js");
    const settings = await import("../docs/src/services/settings.js");
    const now = new Date(2026, 4, 25, 12);
    t.mock.timers.enable({ apis: ["Date"], now: +now });
    await db.stats.put({ date: todayKey(addDays(now, -45)), reviewed: 0 });
    await db.stats.put({ date: todayKey(addDays(now, -30)), reviewed: 1 });
    assert.equal(await reminderDue(addDays(now, -1)), false);
    assert.equal(await reminderDue(), true);
    await snoozeReminder();
    assert.equal(await reminderDue(addDays(now, 6)), false);
    assert.equal(await reminderDue(addDays(now, 7)), true);
    await recordExport();
    assert.equal(await reminderDue(addDays(now, 40)), false);
    await db.stats.put({ date: todayKey(addDays(now, 1)), reviewed: 3 });
    assert.equal(await reminderDue(addDays(now, 29)), false);
    assert.equal(await reminderDue(addDays(now, 30)), true);
    settings.set("backupReminders", false);
    assert.equal(await reminderDue(addDays(now, 30)), false);
    settings.reset();
  });

  test("import words, then answer word updates progress", async () => {
    const dbMod = await import("../docs/src/services/db.js");
    const db = dbMod.default;
    const { importFromArray } = await import("../docs/src/services/import.js");
    const { recordQuizResult, createProgress } = await import("../docs/src/services/srs.js");

    await db.words.clear();
    await db.progress.clear();

    const raw = [
      {
        id: 1,
        value: {
          word: "test",
          translations: { ru: "тест", ua: "тест" },
          type: "noun",
          level: "A1",
          us: {},
          uk: {},
          phonetics: {},
          examples: [],
        },
      },
      {
        id: 2,
        value: {
          word: "run",
          translations: { ru: "бежать", ua: "бігти" },
          type: "verb",
          level: "A2",
          us: {},
          uk: {},
          phonetics: {},
          examples: [],
        },
      },
    ];

    const { imported, skipped } = await importFromArray(raw);
    assert.equal(imported, 2);
    assert.equal(skipped, 0);
    const stored = await db.words.toArray();
    assert.equal(stored.length, 2);
    assert.equal(stored[0].word, "test");

    const prog1 = createProgress(1);
    assert.equal(prog1.repetition, 0);
    assert.equal(prog1.EF, 2.5);
    assert.equal(prog1.points, 0);

    const updated = await recordQuizResult(1, "type-in", true);
    assert.equal(updated.progress.wordId, 1);
    assert.equal(updated.progress.points, 20);
    assert.equal(updated.progress.successCount, 1);
    assert.equal(updated.event, "stage-up");

    const futureCheck = await db.progress.where("nextReview").above(Date.now() - 1000).count();
    assert.ok(futureCheck >= 1);
  });

  test("recordQuizResult second hard quiz same day returns no-op-cap-reached", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { recordQuizResult } = await import("../docs/src/services/srs.js");

    await db.progress.clear();
    const first = await recordQuizResult(1, "type-in", true);
    assert.equal(first.progress.points, 20);
    assert.equal(first.event, "stage-up");

    const second = await recordQuizResult(1, "type-in", true);
    assert.equal(second.progress.points, 20);
    assert.equal(second.event, "no-op-cap-reached");
  });

  test("wrong answer does not drop below pointsAtIntervalStart", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { recordQuizResult } = await import("../docs/src/services/srs.js");

    await db.progress.clear();
    await recordQuizResult(1, "type-in", true);

    const failed = await recordQuizResult(1, "type-in", false);
    assert.equal(failed.progress.points, 20);
    assert.equal(failed.event, "no-op-cap-reached");
    assert.equal(failed.progress.failCount, 0, "after cap: extra quizzes do not touch counters");
    assert.equal(failed.progress.wrongToday, 0);
  });

  test("getDueProgress returns due entries", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { importFromArray } = await import("../docs/src/services/import.js");
    const { recordQuizResult, getDueProgress } = await import("../docs/src/services/srs.js");

    await db.words.clear();
    await db.progress.clear();

    await importFromArray([
      {
        id: 1,
        value: {
          word: "x",
          translations: { ru: "у", ua: "у" },
          type: "noun",
          level: "A1",
          examples: [],
        },
      },
    ]);
    await recordQuizResult(1, "type-in", true);
    const stored = await db.progress.get(1);
    await db.progress.put({ ...stored, nextReview: Date.now() - 1000 });
    const due = await getDueProgress(50);
    const found = due.find((p) => p.wordId === 1);
    assert.ok(found);
    assert.equal(found.points, 20);
  });

  test("stats table records review correctly", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { recordReview, ensureTodayStats } = await import("../docs/src/services/stats.js");

    await db.stats.clear();
    await ensureTodayStats();
    const s1 = await recordReview({ correct: true, isNew: false, minutes: 0, xp: 5 });
    assert.equal(s1.reviewed, 1);
    assert.equal(s1.correct, 1);
    assert.equal(s1.xp, 5);

    const s2 = await recordReview({ correct: false, isNew: true, minutes: 0, xp: 1 });
    assert.equal(s2.reviewed, 2);
    assert.equal(s2.correct, 1);
    assert.equal(s2.wrong, 1);
    assert.equal(s2.learned, 0);
  });

  test("stats recordReview tracks audioTotal and maxSpeed", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { recordReview, ensureTodayStats } = await import("../docs/src/services/stats.js");
    const { computeStats, ACHIEVEMENTS } = await import("../docs/src/services/achievements.js");
    const speed = ACHIEVEMENTS.find(item => item.id === "speed_demon");

    await db.stats.clear();
    await db.stats.put({ date: "2001-01-01", correct: 1, maxSpeed: 30 });
    await ensureTodayStats();
    const s1 = await recordReview({ correct: true, audio: true, answeredAt: 1 });
    assert.equal(s1.audioTotal, 1);
    assert.equal(s1.maxSpeed, 1);

    const s2 = await recordReview({ correct: false, audio: true, answeredAt: 10 });
    assert.equal(s2.audioTotal, 1, "wrong audio answer should not count");
    assert.equal(s2.maxSpeed, 1);

    for (let i = 0; i < 19; i++) await recordReview({ correct: true, answeredAt: 61000 + i * 2000 });
    assert.equal((await db.stats.get(todayKey())).maxSpeed, 19, "exclude the expired answer");
    assert.equal(speed.check(await computeStats()), false);
    const s3 = await recordReview({ correct: true, audio: true, answeredAt: 100000 });
    assert.equal(s3.audioTotal, 2);
    assert.equal(s3.maxSpeed, 20);
    assert.equal(speed.check(await computeStats()), true);
  });

  test("speed spans midnight while daily accuracy starts afresh", async () => {
    const { recordReview } = await import("../docs/src/services/stats.js");
    const midnight = new Date(2026, 11, 15).getTime();
    await recordReview({ correct: true, answeredAt: midnight - 5000 }, "2026-12-14");
    const row = await recordReview({ correct: true, answeredAt: midnight + 1000 }, "2026-12-15");
    assert.deepEqual([row.correct, row.maxSpeed], [1, 2]);
  });

  test("neutral review bumps reviewed + xp but not correct/wrong", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    const { recordReview, ensureTodayStats } = await import("../docs/src/services/stats.js");

    await db.stats.clear();
    await ensureTodayStats();
    const before = await db.stats.get(todayKey());
    const baseCorrect = before.correct;
    const baseWrong = before.wrong;
    const baseReviewed = before.reviewed;

    const s = await recordReview({ correct: true, neutral: true, xp: 1, pointsEarned: 1 });
    assert.equal(s.reviewed, baseReviewed + 1, "neutral still counts as a touch for streak");
    assert.equal(s.correct, baseCorrect, "neutral must not inflate correct");
    assert.equal(s.wrong, baseWrong, "neutral must not inflate wrong");
    assert.equal(s.xp, 1, "xp still credited");
    assert.equal(s.pointsEarned, 1, "pointsEarned still credited");
  });

  test("resetAll wipes IDB, cache, and lew.* LocalStorage", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    await db.words.bulkPut([{ id: 1, word: "x", level: "A1", type: "noun", translations: { ru: "", ua: "" }, audio: {}, phonetics: {}, examples: [] }]);
    await db.progress.bulkPut([{ wordId: 1, points: 50, successCount: 1, failCount: 0 }]);
    await db.stats.put({ date: "2026-08-11", reviewed: 1, learned: 1, correct: 1, wrong: 0, minutes: 0, xp: 5, pointsEarned: 5, stageUps: 0, audioTotal: 0, maxSpeed: 0 });

    localStorage.setItem("lew.streakLastDay", "2026-08-10");
    localStorage.setItem("lew.streakCount", "5");
    localStorage.setItem("lew.lastVisit", "2026-08-10");
    localStorage.setItem("lew.dailyPool.2026-08-10", "{}");
    localStorage.setItem("not-lew.foo", "bar");

    const { getAllProgress, getAllWords } = await import("../docs/src/services/db.js");
    await getAllProgress();
    await getAllWords();

    const { resetAll } = await import("../docs/src/services/backup.js");
    await resetAll();

    assert.equal(await db.words.count(), 0, "words cleared");
    assert.equal(await db.progress.count(), 0, "progress cleared");
    assert.equal(await db.stats.count(), 0, "stats cleared");

    const cachedProgress = await getAllProgress();
    assert.equal(cachedProgress.length, 0, "progress cache invalidated");
    const cachedWords = await getAllWords();
    assert.equal(cachedWords.length, 0, "words cache invalidated");

    assert.equal(localStorage.getItem("lew.streakLastDay"), null, "streak cleared");
    assert.equal(localStorage.getItem("lew.streakCount"), null, "streakCount cleared");
    assert.equal(localStorage.getItem("lew.lastVisit"), null, "lastVisit cleared");
    assert.equal(localStorage.getItem("lew.dailyPool.2026-08-10"), null, "dailyPool cleared");
    assert.equal(localStorage.getItem("not-lew.foo"), "bar", "non-lew keys untouched");
  });

  test("importFromArray invalidates words cache", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    await db.words.bulkPut([{ id: 99, word: "stale", level: "A1", type: "noun", translations: { ru: "", ua: "" }, audio: {}, phonetics: {}, examples: [] }]);
    const { getAllWords } = await import("../docs/src/services/db.js");
    const stale = await getAllWords();
    assert.equal(stale.length, 1);
    assert.equal(stale[0].word, "stale");

    const { importFromArray } = await import("../docs/src/services/import.js");
    await importFromArray([
      { id: 99, value: { word: "fresh", translations: { ru: "", ua: "" }, level: "A1", type: "noun" } },
    ]);

    const fresh = await getAllWords();
    assert.equal(fresh.length, 1, "cache should reflect new import");
    assert.equal(fresh[0].word, "fresh", "stale entry replaced by fresh");
  });

  test("computeStats totalReviews comes from db.stats.reviewed, not progress counters", async () => {
    const db = (await import("../docs/src/services/db.js")).default;
    await db.stats.clear();
    await db.words.clear();
    await db.progress.clear();

    await db.words.bulkPut([
      { id: 1, word: "a", level: "A1", type: "noun", translations: { ru: "", ua: "" }, audio: {}, phonetics: {}, examples: [] },
    ]);
    await db.stats.bulkPut([
      { date: "2026-08-10", reviewed: 3, learned: 0, correct: 0, wrong: 3, minutes: 0, xp: 0, pointsEarned: 0, stageUps: 0, audioTotal: 0, maxSpeed: 0 },
      { date: "2026-08-11", reviewed: 5, learned: 1, correct: 5, wrong: 0, minutes: 0, xp: 25, pointsEarned: 20, stageUps: 1, audioTotal: 0, maxSpeed: 0 },
    ]);

    const { computeStats } = await import("../docs/src/services/achievements.js");
    const stats = await computeStats();

    assert.equal(stats.totalReviews, 8, "totalReviews = sum of stats.reviewed (3+5)");
    assert.equal(stats.totalCorrect, 5);
    assert.equal(stats.totalWrong, 3);
  });
});
