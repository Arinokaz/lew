import db, { replaceAll, clearAll, advanceGeneration, invalidateCache, notifyReplacement } from "./db.js";
import * as settings from "./settings.js";
import * as storage from "./storage.js";
import { postcards } from "./companion-memory.js";
import { normalizeStats } from "./stats.js";
import { QUIZ_TYPES } from "./quiz-factory.js";
import { learningWord, validIdentity, validRecordings } from "./learning-card.js";
import { dailyLevelsKey, dailySnapshot } from "./srs.js";

const LS_PREFIX = "lew.";
const BACKUP_VERSION = 3;
const TABLE_KEYS = { words: "id", progress: "wordId", stats: "date", achievements: "id" };
const PROGRESS_FIELDS = ["points", "accumulatedToday", "previewAccumulatedToday", "wrongToday",
  "pointsAtIntervalStart", "nextReview", "lastReview", "repetition", "interval", "EF", "successCount", "failCount"];
const STAT_FIELDS = ["reviewed", "learned", "correct", "wrong", "minutes", "xp", "pointsEarned", "stageUps", "audioTotal", "maxSpeed"];

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isId = value => Number.isSafeInteger(value) && value >= 0;
const isText = value => typeof value === "string" && value.trim().length > 0;
const isNumber = value => Number.isFinite(value) && value >= 0;
const isLegacyNumber = value => isNumber(value) || (isText(value) && isNumber(Number(value)));
function isDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

const companionFields = {
  companionPostcards: value => Array.isArray(value) && value.length <= 7 &&
    value.every(card => isRecord(card) && isDay(card.day) && isId(card.id)) &&
    new Set(value.map(card => card.day)).size === value.length,
  companionGarden: value => isRecord(value) && isDay(value.day) && ["seed", "sprout", "bud", "flower"].includes(value.plant),
  companionFavourite: isText,
  companionHandshake: value => typeof value === "boolean",
  companionLetters: value => Array.isArray(value) && value.every(letter => typeof letter === "string" && /^[A-Z]$/.test(letter)),
  companionShownPostcard: isDay,
  streakLastDay: isDay,
  lastVisit: isDay,
  streakCount: isId,
};

function validPool(pool, preferences, words, progress) {
  if (!preferences || !isRecord(pool) || !isDay(pool.day) || !settings.DAILY_NORM_OPTIONS.includes(pool.quota) ||
      !Array.isArray(pool.ids) || !pool.ids.length || pool.ids.length > pool.quota ||
      new Set(pool.ids).size !== pool.ids.length) return false;
  const started = progress?.some(card => card.lastTouchedDate === pool.day && pool.ids.includes(card.wordId));
  if (!started && (pool.quota !== preferences.dailyNorm ||
      (pool.levels !== undefined && pool.levels !== dailyLevelsKey(preferences.activeLevels || [])))) return false;
  const ids = new Set(words.filter(word => started || preferences.activeLevels?.includes(word.level)).map(word => word.id));
  return pool.ids.every(id => ids.has(id));
}

export function clearAllLocalStorage() {
  if (typeof localStorage === "undefined") return;
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(LS_PREFIX)) keys.push(k);
  }
  for (const k of keys) localStorage.removeItem(k);
}

export async function exportToJson() {
  const [words, progress, stats, achievements, pool] = await db.transaction("r", [...Object.keys(TABLE_KEYS), "meta"], () =>
    Promise.all([...Object.keys(TABLE_KEYS).map(name => db.table(name).toArray()), dailySnapshot()]));
  const preferences = {};
  for (const [key, value] of Object.entries(settings.getAll())) {
    preferences[key] = settings.isPreference(key, value) ? value : settings.DEFAULTS[key];
  }
  const wordIds = new Set(words.map(word => word.id));
  for (const [key, valid] of Object.entries(companionFields)) {
    const value = key === "companionPostcards" ? postcards().filter(card => wordIds.has(card.id)) : storage.get(key);
    preferences[key] = valid(value) ? value : null;
  }
  const backup = {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    words: words.length,
    progress: progress.length,
    stats: stats.length,
    achievements: achievements.length,
    data: { words, progress, stats: stats.map(normalizeStats), achievements, preferences,
      ...(validPool(pool, preferences, words, progress)
        ? { dailyPool: { day: pool.day, quota: pool.quota, ids: pool.ids } } : {}) },
  };
  try {
    readBackup(JSON.stringify(backup), { replace: true });
  } catch (cause) {
    throw new InvalidExport("Cannot restore this snapshot", { cause });
  }
  return backup;
}

export class InvalidExport extends Error {}

export function downloadJson(data, filename = `lew-backup-${Date.now()}.json`) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const optional = (value, valid) => value === undefined || valid(value);
const isStrings = value => isRecord(value) && Object.values(value).every(item => typeof item === "string");
const validators = {
  words: row => isId(row.id) && isText(row.word) && settings.CEFR_LEVELS.includes(row.level) && isText(row.type) &&
    optional(row.translations, isStrings) && optional(row.audio, isStrings) && optional(row.phonetics, isStrings) &&
    optional(row.examples, value => Array.isArray(value) && value.every(isStrings)),
  progress: row => isId(row.wordId) &&
    PROGRESS_FIELDS.every(key => optional(row[key], key === "lastReview" ? v => v === null || isNumber(v) : isNumber)) &&
    optional(row.lastTouchedDate, value => value === null || isDay(value)) &&
    [row.points, row.pointsAtIntervalStart].every(value => optional(value, n => n <= 100 && n % 20 === 0)) &&
    optional(row.accumulatedToday, n => isId(n) && n <= 20) &&
    optional(row.previewAccumulatedToday, n => isId(n) && n <= 10),
  stats: row => isDay(row.date) && STAT_FIELDS.every(key => optional(row[key], isLegacyNumber)) &&
    [row.startedIds, row.writtenIds].every(ids => optional(ids, list => Array.isArray(list) && list.every(isId))) &&
    optional(row.misses, misses => isRecord(misses) && Object.entries(misses).every(([id, count]) =>
      isId(+id) && String(+id) === id && isId(count))) &&
    optional(row.skills, skills => isRecord(skills) && Object.entries(skills).every(([key, score]) =>
      (key === "delayed" || QUIZ_TYPES.includes(key)) && isId(score?.correct) && isId(score.total) && score.correct <= score.total)) &&
    optional(row.recentCorrectAt, times => Array.isArray(times) && times.every(isId)),
  achievements: row => isText(row.id) && optional(row.unlockedAt, isNumber) &&
    optional(row.notified, value => typeof value === "boolean"),
};

export function readBackup(jsonText, { replace = false } = {}) {
  return validateBackup(JSON.parse(jsonText), replace);
}

function validateBackup(backup, replace) {
  if (!isRecord(backup) || !isRecord(backup.data) ||
      ![undefined, 1, 2, BACKUP_VERSION].includes(backup.version)) {
    throw new Error("Unsupported backup format");
  }
  // v3 exports include a complete snapshot even when the user chooses to merge it.
  const snapshot = backup.version === BACKUP_VERSION;
  if (snapshot && (!isRecord(backup.data.preferences) || !isText(backup.exportedAt) ||
      !Number.isFinite(Date.parse(backup.exportedAt)) || new Date(backup.exportedAt).toISOString() !== backup.exportedAt)) {
    throw new Error("Invalid backup metadata");
  }
  const data = {};
  const counts = {};
  for (const [name, key] of Object.entries(TABLE_KEYS)) {
    const rows = backup.data[name];
    if (rows === undefined && !replace && !snapshot) {
      counts[name] = 0;
      continue;
    }
    if (!Array.isArray(rows) || (snapshot && backup[name] !== rows.length) ||
        rows.some(row => !isRecord(row) || !validators[name](row)) ||
        new Set(rows.map(row => row[key])).size !== rows.length) {
      throw new Error(`Invalid backup table: ${name}`);
    }
    data[name] = rows;
    counts[name] = rows.length;
  }
  for (const word of data.words || []) {
    if (!validIdentity(word)) throw new Error("Incompatible Oxford ID");
    if (!validRecordings(word)) throw new Error("Invalid recording source");
    // Older backups may rely on the bundled gloss. Reject cards we cannot repair.
    const card = snapshot ? word : learningWord(word);
    if (!isText(card.translations?.ru) || !isText(card.translations?.ua)) throw new Error("Missing word translations");
  }
  const preferences = backup.data.preferences;
  if (preferences !== undefined) {
    if (!snapshot) throw new Error("Invalid backup preferences");
    data.preferences = {};
    for (const [key, value] of Object.entries(preferences)) {
      const isSetting = Object.hasOwn(settings.DEFAULTS, key);
      const valid = isSetting ? settings.isPreference(key, value) :
        Object.hasOwn(companionFields, key) && (value === null || companionFields[key](value));
      if (!valid) throw new Error(`Invalid backup preference: ${key}`);
      data.preferences[key] = value;
    }
  }
  const wordIds = new Set((data.words || []).map(word => word.id));
  if (backup.data.dailyPool !== undefined) {
    if (!validPool(backup.data.dailyPool, data.preferences, data.words || [], data.progress)) throw new Error("Invalid daily pool");
    const { day, quota, ids } = backup.data.dailyPool;
    data.dailyPool = { day, quota, ids };
  }
  const referenced = [...(data.progress || []).map(row => row.wordId),
    ...(data.stats || []).flatMap(row => [
      ...(row.startedIds || []), ...(row.writtenIds || []), ...Object.keys(row.misses || {}).map(Number),
    ]),
    ...(data.preferences?.companionPostcards || []).map(card => card.id)];
  const missing = [...new Set(referenced.filter(id => !wordIds.has(id)))];
  if ((replace || snapshot) && (!counts.words || missing.length)) throw new Error("Backup has an empty dictionary or missing words");
  if (replace && preferences?.activeLevels && !data.words.some(word => preferences.activeLevels.includes(word.level))) {
    throw new Error("No words at active levels");
  }
  if (!Object.values(counts).some(Boolean) && !data.preferences) throw new Error("Empty backup");
  return { data, counts, missing, replace };
}

export async function restoreBackup({ data, counts, missing, replace }) {
  const { words, progress, stats, achievements, preferences, dailyPool } = data;
  let preferencesRestored = true;
  if (replace) {
    await replaceAll({ words, progress, stats, achievements, dailyPool });
  } else {
    const updatedWords = (words || []).map(learningWord);
    await db.transaction("rw", [db.words, db.progress, db.stats, db.achievements, db.meta], async () => {
      if (missing.length && (await db.words.bulkGet(missing)).some(word => !word)) throw new Error("Backup has missing words");
      if (updatedWords.length) await db.words.bulkPut(updatedWords);
      if (progress?.length) await db.progress.bulkPut(progress);
      if (stats?.length) await db.stats.bulkPut(stats);
      if (achievements?.length) await db.achievements.bulkPut(achievements);
      await advanceGeneration();
    });
    invalidateCache();
  }
  for (const [key, value] of Object.entries(preferences || {})) {
    const saved = Object.hasOwn(settings.DEFAULTS, key) ? settings.set(key, value) :
      value === null ? storage.remove(key) : storage.set(key, value);
    preferencesRestored = saved && preferencesRestored;
  }
  notifyReplacement();
  return { ...counts, preferencesRestored };
}

export async function importFromJson(jsonText, opts) {
  return restoreBackup(readBackup(jsonText, opts));
}

export async function reimportDataset(onProgress) {
  const { importFromUrl } = await import("./import.js");
  const { imported } = await importFromUrl("./data/words.json", onProgress);
  return imported;
}

export async function resetAll() {
  await clearAll();
  try {
    clearAllLocalStorage();
    return true;
  } catch {
    // The database reset already committed, even if the browser blocks LocalStorage.
    return false;
  } finally {
    notifyReplacement();
  }
}
