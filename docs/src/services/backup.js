import db, { replaceAll, replaceWords, invalidateCache } from "./db.js";
import * as settings from "./settings.js";
import * as storage from "./storage.js";
import { todayKey } from "./date.js";
import { postcards } from "./companion-memory.js";
import { normalizeStats } from "./stats.js";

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
  companionPostcards: value => Array.isArray(value) && value.length <= 7 && value.every(card => isRecord(card) && isDay(card.day) && isId(card.id)),
  companionGarden: value => isRecord(value) && isDay(value.day) && ["seed", "sprout", "bud", "flower"].includes(value.plant),
  companionFavourite: isText,
  companionHandshake: value => typeof value === "boolean",
  companionLetters: value => Array.isArray(value) && value.every(letter => typeof letter === "string" && /^[A-Z]$/.test(letter)),
  companionShownPostcard: isDay,
  streakLastDay: isDay,
  lastVisit: isDay,
  streakCount: isId,
};

function isPreference(key, value) {
  switch (key) {
    case "theme": return ["light", "dark", "auto"].includes(value);
    case "visualStyle": return settings.VISUAL_STYLES.includes(value);
    case "uiLang": return settings.UI_LANGS.includes(value);
    case "translationLang": return settings.TRANSLATION_LANGS.includes(value);
    case "dailyNorm": return settings.DAILY_NORM_OPTIONS.includes(value);
    case "repeatSessionSize": return settings.REPEAT_SESSION_OPTIONS.includes(value);
    case "accent": return settings.ACCENTS.includes(value);
    case "activeLevels": return Array.isArray(value) && value.length > 0 && value.every(level => settings.CEFR_LEVELS.includes(level));
    case "companionQuickActions": return value === null || (Array.isArray(value) && value.every(isText));
    default: return typeof value === "boolean";
  }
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
  const [words, progress, stats, achievements] = await db.transaction("r", Object.keys(TABLE_KEYS), () =>
    Promise.all(Object.keys(TABLE_KEYS).map(name => db.table(name).toArray())));
  const preferences = {};
  for (const [key, value] of Object.entries(settings.getAll())) {
    preferences[key] = isPreference(key, value) ? value : settings.DEFAULTS[key];
  }
  const wordIds = new Set(words.map(word => word.id));
  for (const [key, valid] of Object.entries(companionFields)) {
    const value = key === "companionPostcards" ? postcards().filter(card => wordIds.has(card.id)) : storage.get(key);
    preferences[key] = valid(value) ? value : null;
  }
  return {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    words: words.length,
    progress: progress.length,
    stats: stats.length,
    achievements: achievements.length,
    data: { words, progress, stats: stats.map(normalizeStats), achievements, preferences },
  };
}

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
  words: row => isId(row.id) && isText(row.word) && isText(row.level) && typeof row.type === "string" &&
    optional(row.translations, isStrings) && optional(row.audio, isStrings) && optional(row.phonetics, isStrings) &&
    optional(row.examples, value => Array.isArray(value) && value.every(isStrings)),
  progress: row => isId(row.wordId) &&
    PROGRESS_FIELDS.every(key => optional(row[key], key === "lastReview" ? v => v === null || isNumber(v) : isNumber)) &&
    optional(row.lastTouchedDate, value => value === null || isDay(value)) &&
    (row.points ?? 0) <= 100 && (row.accumulatedToday ?? 0) <= 20 && (row.previewAccumulatedToday ?? 0) <= 10,
  stats: row => isDay(row.date) && STAT_FIELDS.every(key => optional(row[key], isLegacyNumber)),
  achievements: row => isText(row.id) && optional(row.unlockedAt, isNumber) &&
    optional(row.notified, value => typeof value === "boolean"),
};

export function readBackup(jsonText, { replace = false } = {}) {
  const backup = JSON.parse(jsonText);
  if (!isRecord(backup) || !isRecord(backup.data) ||
      ![undefined, 1, 2, BACKUP_VERSION].includes(backup.version)) {
    throw new Error("Unsupported backup format");
  }
  const data = {};
  const counts = {};
  for (const [name, key] of Object.entries(TABLE_KEYS)) {
    const rows = backup.data[name];
    if (rows === undefined && !replace) {
      counts[name] = 0;
      continue;
    }
    if (!Array.isArray(rows) || rows.some(row => !isRecord(row) || !validators[name](row)) ||
        new Set(rows.map(row => row[key])).size !== rows.length) {
      throw new Error(`Invalid backup table: ${name}`);
    }
    data[name] = rows;
    counts[name] = rows.length;
  }
  const preferences = backup.data.preferences;
  if (preferences !== undefined) {
    if (backup.version !== BACKUP_VERSION || !isRecord(preferences)) throw new Error("Invalid backup preferences");
    data.preferences = {};
    for (const [key, value] of Object.entries(preferences)) {
      const isSetting = Object.hasOwn(settings.DEFAULTS, key);
      const valid = isSetting ? isPreference(key, value) :
        Object.hasOwn(companionFields, key) && (value === null || companionFields[key](value));
      if (!valid) throw new Error(`Invalid backup preference: ${key}`);
      data.preferences[key] = value;
    }
  }
  const wordIds = new Set((data.words || []).map(word => word.id));
  const referenced = [...(data.progress || []).map(row => row.wordId),
    ...(data.preferences?.companionPostcards || []).map(card => card.id)];
  const missing = [...new Set(referenced.filter(id => !wordIds.has(id)))];
  if (replace && (!counts.words || missing.length)) throw new Error("Backup has an empty dictionary or missing words");
  if (!Object.values(counts).some(Boolean) && !data.preferences) throw new Error("Empty backup");
  return { data, counts, missing, replace };
}

export async function restoreBackup({ data, counts, missing, replace }) {
  const { words, progress, stats, achievements, preferences } = data;
  if (replace) {
    await replaceAll({ words, progress, stats, achievements });
    storage.remove(`learnDailyPool.${todayKey()}`);
  } else {
    const updatedWords = words?.length
      ? words.map((await import("./learning-card.js")).learningWord) : [];
    await db.transaction("rw", [db.words, db.progress, db.stats, db.achievements], async () => {
      if (missing.length && (await db.words.bulkGet(missing)).some(word => !word)) throw new Error("Backup has missing words");
      if (updatedWords.length) await db.words.bulkPut(updatedWords);
      if (progress?.length) await db.progress.bulkPut(progress);
      if (stats?.length) await db.stats.bulkPut(stats);
      if (achievements?.length) await db.achievements.bulkPut(achievements);
    });
    invalidateCache();
  }
  let preferencesRestored = true;
  for (const [key, value] of Object.entries(preferences || {})) {
    const saved = Object.hasOwn(settings.DEFAULTS, key) ? settings.set(key, value) :
      value === null ? storage.remove(key) : storage.set(key, value);
    preferencesRestored = saved && preferencesRestored;
  }
  return { ...counts, preferencesRestored };
}

export async function importFromJson(jsonText, opts) {
  return restoreBackup(readBackup(jsonText, opts));
}

export async function reimportDataset(onProgress) {
  const res = await fetch("./data/words.json");
  if (!res.ok) throw new Error("Failed to load words.json");
  const raw = await res.json();
  const { mapAll } = await import("./import.js");
  const mapped = mapAll(raw);
  await replaceWords(mapped);
  if (onProgress) onProgress(mapped.length, mapped.length);
  return mapped.length;
}

export async function resetAll() {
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
  clearAllLocalStorage();
}
