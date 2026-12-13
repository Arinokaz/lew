import Dexie from "../vendor/dexie.min.mjs";

const db = new Dexie("lew");

db.version(1).stores({
  words: "id, word, level, type",
  progress: "wordId, nextReview, lastReview",
  stats: "date",
  achievements: "id",
});

db.version(2).stores({
  words: "id, word, level, type",
  progress: "wordId, nextReview, lastReview, points, lastTouchedDate",
  stats: "date",
  achievements: "id",
});

db.version(3).stores({
  words: "id, word, level, type",
  progress: "wordId, nextReview, lastReview, points, lastTouchedDate",
  stats: "date",
  achievements: "id, unlockedAt",
});

db.version(4).stores({}).upgrade(async tx => {
  const { learningWord } = await Dexie.waitFor(import("./learning-card.js"));
  await tx.table("words").toCollection().modify(word => Object.assign(word, learningWord(word)));
});

export default db;

export async function getWord(id) {
  return db.words.get(id);
}

export async function getWordsByLevel(level) {
  return cached(`words:level:${level}`, () => db.words.where("level").equals(level).toArray());
}

export async function getWordLevels() {
  return cached("words:levels", async () => {
    const levelsInUse = await db.words.orderBy("level").uniqueKeys();
    const idsByLevel = await Promise.all(levelsInUse.map(level => db.words.where("level").equals(level).primaryKeys()));
    const levels = new Map();
    for (const [index, ids] of idsByLevel.entries()) {
      for (const id of ids) levels.set(id, levelsInUse[index]);
    }
    return levels;
  });
}
export async function getWordsByIds(ids) {
  if (!ids.length) return [];
  return db.words.where("id").anyOf(ids).toArray();
}

export async function getProgress(wordId) {
  return db.progress.get(wordId);
}

export async function getProgressBulk(wordIds) {
  if (!Array.isArray(wordIds) || wordIds.length === 0) return [];
  return db.progress.bulkGet(wordIds);
}

export async function putProgress(progress) {
  return db.progress.put(progress).then(() => invalidateCache("progress"));
}

export async function bulkPutProgress(progresses) {
  return db.progress.bulkPut(progresses).then(() => invalidateCache("progress"));
}

export async function replaceWords(words) {
  const updated = await prepareWords(words);
  return db.transaction("rw", db.words, async () => {
    await db.words.clear();
    if (updated.length) await db.words.bulkPut(updated);
  }).then(() => invalidateCache("words"));
}

export async function replaceAll({ words, progress, stats, achievements }) {
  const updated = await prepareWords(words);
  return db.transaction(
    "rw",
    [db.words, db.progress, db.stats, db.achievements],
    async () => {
      await db.words.clear();
      await db.progress.clear();
      await db.stats.clear();
      await db.achievements.clear();
      if (updated.length) await db.words.bulkPut(updated);
      if (Array.isArray(progress) && progress.length) await db.progress.bulkPut(progress);
      if (Array.isArray(stats) && stats.length) await db.stats.bulkPut(stats);
      if (Array.isArray(achievements) && achievements.length) await db.achievements.bulkPut(achievements);
    }
  ).then(() => invalidateCache());
}

async function prepareWords(words) {
  if (!Array.isArray(words) || !words.length) return [];
  const { learningWord } = await import("./learning-card.js");
  return words.map(learningWord);
}

export async function getStats(date) {
  return db.stats.get(date);
}

export async function putStats(stats) {
  await db.stats.put(stats);
  invalidateCache("stats");
}

export async function getAllProgress() {
  return cached("progress", () => db.progress.toArray());
}

export async function getProgressIndex() {
  return cached("progress:index", async () => {
    const progress = await db.progress.toArray();
    return new Map(progress.map(row => [row.wordId, row]));
  });
}

export function cacheQuizProgress(progress) {
  _cache.delete("progress");
  const entry = _cache.get("progress:index");
  entry?.value.then(index => {
    if (_cache.get("progress:index") === entry) index.set(progress.wordId, progress);
  }, () => {});
  cacheChanges?.postMessage("progress");
}

export async function getAllWords() {
  return cached("words", () => db.words.toArray());
}

const _cache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;
const cacheChanges = typeof window !== "undefined" && window.BroadcastChannel
  ? new window.BroadcastChannel("lew.db.cache") : null;
cacheChanges?.addEventListener("message", event => clearCache(event.data));

async function cached(key, loader) {
  const entry = _cache.get(key);
  if (entry && Date.now() - entry.ts < CACHE_TTL_MS) return entry.value;
  const pending = { value: Promise.resolve(loader()), ts: Date.now() };
  _cache.set(key, pending);
  try {
    return await pending.value;
  } catch (error) {
    if (_cache.get(key) === pending) _cache.delete(key);
    throw error;
  }
}

function clearCache(key) {
  if (!key) {
    _cache.clear();
    return;
  }
  for (const name of _cache.keys()) {
    if (name === key || name.startsWith(`${key}:`)) _cache.delete(name);
  }
}

export function invalidateCache(key) {
  clearCache(key);
  cacheChanges?.postMessage(key);
}

export async function getAchievement(id) {
  return db.achievements.get(id);
}

export async function putAchievement(ach) {
  await db.achievements.put(ach);
  invalidateCache("achievements");
}

export async function getAllAchievements() {
  return cached("achievements", () => db.achievements.toArray());
}

export async function wordsCount() {
  return db.words.count();
}

export async function isImported() {
  return (await wordsCount()) > 0;
}

export async function progressCount() {
  return db.progress.count();
}

export async function clearWords() {
  await db.words.clear();
  invalidateCache("words");
}

export async function clearAll() {
  await db.transaction(
    "rw",
    [db.words, db.progress, db.stats, db.achievements],
    async () => {
      await db.words.clear();
      await db.progress.clear();
      await db.stats.clear();
      await db.achievements.clear();
    }
  );
  invalidateCache();
}

export async function exportAll() {
  const [words, progress, stats, achievements] = await Promise.all([
    db.words.toArray(),
    db.progress.toArray(),
    db.stats.toArray(),
    db.achievements.toArray(),
  ]);
  return { words, progress, stats, achievements, exportedAt: Date.now() };
}

export async function importAll(data) {
  return replaceAll(data);
}

export function withTimeout(promise, ms = 8000, fallback = null) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export { db };
