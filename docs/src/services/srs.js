import db, { getWordLevels, invalidateCache } from "./db.js";
import { pickN, shuffleInPlace } from "./random.js";
import { addDays, endOfDay, startOfDay, todayKey } from "./date.js";
import { CEFR_LEVELS, DAILY_NORM_OPTIONS } from "./settings.js";
import * as storage from "./storage.js";

export { CEFR_LEVELS };

const LEVEL_TOTALS = {
  A1: 1076,
  A2: 992,
  B1: 903,
  B2: 1573,
  C1: 1404,
};

const DAILY_POOL_KEY_PREFIX = "learnDailyPool.";

export async function dailySnapshot(day = todayKey(), migrate = false) {
  const saved = await db.meta.get("dailyPool");
  if (saved !== undefined) return saved?.day === day ? saved : null;
  // Only pre-v6 installations can have a group outside IndexedDB.
  const raw = storage.get(DAILY_POOL_KEY_PREFIX + day);
  if (!DAILY_NORM_OPTIONS.includes(raw?.quota) || !Array.isArray(raw.ids) ||
      !raw.ids.length || raw.ids.length > raw.quota || new Set(raw.ids).size !== raw.ids.length ||
      !raw.ids.every(id => Number.isSafeInteger(id) && id >= 0)) return null;
  const snapshot = { day, quota: raw.quota, ids: raw.ids };
  if (migrate) await db.meta.put(snapshot, "dailyPool");
  return snapshot;
}

export async function startedDailyQuota(day = todayKey(), snapshot) {
  snapshot ??= await dailySnapshot(day);
  if (!snapshot?.ids.length) return null;
  const cards = await db.progress.bulkGet(snapshot.ids);
  return cards.some(card => card?.lastTouchedDate === day) ? snapshot.quota : null;
}

export function dailyLevelsKey(activeLevels) {
  return CEFR_LEVELS.filter(level => activeLevels.includes(level)).join(",");
}

export async function getDailyLearnPool(activeLevels, dailyNorm) {
  const quota = Math.max(0, safeInt(dailyNorm, 0));
  // Serialize the initial draw across tabs, including migration of a started group.
  return db.transaction("rw", db.meta, db.words, db.progress, async () => {
    const day = todayKey();
    const snapshot = await dailySnapshot(day, true);
    const levels = dailyLevelsKey(activeLevels);
    if (snapshot?.ids.length) {
      const words = await db.words.bulkGet(snapshot.ids);
      const matches = snapshot.quota === quota && (snapshot.levels === undefined || snapshot.levels === levels) &&
        words.every(word => word && activeLevels.includes(word.level));
      // Preferences can change tomorrow's draw, never the contents of a started group.
      if (matches || (words.every(Boolean) && await startedDailyQuota(day, snapshot))) {
        if (snapshot.levels === undefined) await db.meta.put({ ...snapshot, levels }, "dailyPool");
        return words;
      }
    }
    const fresh = await getNewWordPool(activeLevels, quota);
    await db.meta.put({ day, quota, levels, ids: fresh.map(w => w.id) }, "dailyPool");
    return fresh;
  });
}

export function clearDailyLearnPool() {
  return db.meta.put(null, "dailyPool");
}

export async function getDailyLearnGroup(activeLevels, quota) {
  const words = await getDailyLearnPool(activeLevels, quota);
  const progress = await db.progress.bulkGet(words.map(word => word.id));
  return words.map((word, i) => ({ word, progress: progress[i] }));
}

export function shuffleLearnGroup(items, rng = Math.random) {
  shuffleInPlace(items, rng);
  const half = Math.ceil(items.length / 2);
  const finished = item => normalizeProgress(item.progress).accumulatedToday === DAILY_CAP;
  // Give an unfinished card a second chance at an early slot without sorting the group.
  for (let i = half; i < items.length; i++) {
    if (!finished(items[i]) && finished(items[i - half]) && rng() < 0.5) {
      [items[i], items[i - half]] = [items[i - half], items[i]];
    }
  }
}

export const MIN_EF = 1.3;
export const MAX_INTERVAL = 365;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const STAGE_UP_POINTS = 20;
export const MAX_POINTS = 100;
export const DAILY_CAP = 20;
export const RESET_WRONG_THRESHOLD = 3;
export const PREVIEW_QUIZ_TYPE = "preview";
export const PREVIEW_DAILY_CAP = 10;

const DEFAULT_EF = 2.5;
const MASTERED_INITIAL_INTERVAL = 60;

const STAGE_UP_INTERVALS = [null, 1, 6, 16, 45];

function safeNumber(value, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return value;
}

function safeInt(value, fallback) {
  const n = safeNumber(value, fallback);
  return Math.max(0, Math.floor(n));
}

export function createProgress(wordId) {
  const now = Date.now();
  return {
    wordId,
    EF: DEFAULT_EF,
    interval: 0,
    repetition: 0,
    nextReview: now,
    lastReview: null,
    successCount: 0,
    failCount: 0,
    points: 0,
    pointsAtIntervalStart: 0,
    accumulatedToday: 0,
    wrongToday: 0,
    previewAccumulatedToday: 0,
    lastTouchedDate: null,
  };
}

export function normalizeProgress(progress, today = todayKey()) {
  const base = {
    wordId: progress?.wordId,
    EF: safeNumber(progress?.EF, DEFAULT_EF),
    interval: safeInt(progress?.interval, 0),
    repetition: safeInt(progress?.repetition, 0),
    successCount: safeInt(progress?.successCount, 0),
    failCount: safeInt(progress?.failCount, 0),
    points: safeInt(progress?.points, 0),
    pointsAtIntervalStart: safeInt(progress?.pointsAtIntervalStart, 0),
    accumulatedToday: safeInt(progress?.accumulatedToday, 0),
    wrongToday: safeInt(progress?.wrongToday, 0),
    previewAccumulatedToday: safeInt(progress?.previewAccumulatedToday, 0),
    lastTouchedDate:
      typeof progress?.lastTouchedDate === "string"
        ? progress.lastTouchedDate
        : null,
    lastReview:
      typeof progress?.lastReview === "number" ? progress.lastReview : null,
    nextReview:
      typeof progress?.nextReview === "number"
        ? progress.nextReview
        : Date.now(),
  };
  if (base.points > MAX_POINTS) base.points = MAX_POINTS;
  if (base.accumulatedToday > DAILY_CAP) base.accumulatedToday = DAILY_CAP;
  if (base.previewAccumulatedToday > PREVIEW_DAILY_CAP) base.previewAccumulatedToday = PREVIEW_DAILY_CAP;
  if (base.lastTouchedDate && base.lastTouchedDate !== today) {
    base.pointsAtIntervalStart = base.points;
    // Short sessions add up within one local day. Only completed stages carry over.
    base.accumulatedToday = 0;
    base.previewAccumulatedToday = 0;
    base.wrongToday = 0;
    base.lastTouchedDate = today;
  }
  return base;
}

export function stageFromPoints(points) {
  if (points >= MAX_POINTS) return 5;
  return Math.max(0, Math.floor(safeInt(points, 0) / STAGE_UP_POINTS));
}

export function isMastered(progress) {
  if (!progress) return false;
  return safeInt(progress.points, 0) >= MAX_POINTS;
}

export const POINTS_FOR_QUIZ_TYPE = {
  "en-to-l1": 5,
  "l1-to-en": 5,
  "audio-to-en": 5,
  "cloze-choice": 5,
  "tile-l1-en": 10,
  "tile-audio-en": 10,
  "type-in": 20,
  "cloze": 20,
  "audio-type-in": 20,
  [PREVIEW_QUIZ_TYPE]: 1,
};

export function pointsForQuizType(quizType) {
  return POINTS_FOR_QUIZ_TYPE[quizType] ?? 5;
}

function schedule(progress, days) {
  // Calendar days may have 23 or 25 hours. Anchor every interval to local midnight.
  progress.nextReview = startOfDay(addDays(progress.lastReview, days));
}

export function sm2(progress, q, answeredAt = Date.now()) {
  if (typeof q !== "number" || !Number.isFinite(q)) q = 5;
  const card = normalizeProgress(progress, todayKey(new Date(answeredAt)));

  if (q >= 3) {
    if (card.repetition === 0) card.interval = 1;
    else if (card.repetition === 1 && card.interval <= 1) card.interval = 6;
    else card.interval = Math.max(1, Math.round(card.interval * card.EF));
    card.repetition += 1;
    card.successCount += 1;
  } else {
    card.repetition = 0;
    card.interval = 1;
    card.failCount += 1;
  }

  card.EF = card.EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (!Number.isFinite(card.EF)) card.EF = DEFAULT_EF;
  if (card.EF < MIN_EF) card.EF = MIN_EF;
  if (card.interval > MAX_INTERVAL) card.interval = MAX_INTERVAL;
  if (card.interval < 0) card.interval = 0;

  card.lastReview = answeredAt;
  schedule(card, card.interval);
  return card;
}

function initMastered(progress) {
  progress.EF = DEFAULT_EF;
  progress.interval = MASTERED_INITIAL_INTERVAL;
  progress.repetition = 0;
  schedule(progress, MASTERED_INITIAL_INTERVAL);
}

function scheduleStageUp(progress, newStage) {
  if (newStage >= 5) {
    initMastered(progress);
    return;
  }
  schedule(progress, STAGE_UP_INTERVALS[newStage]);
}

function resetToNew(progress) {
  progress.points = 0;
  progress.pointsAtIntervalStart = 0;
  progress.accumulatedToday = 0;
  progress.wrongToday = 0;
  progress.previewAccumulatedToday = 0;
  progress.nextReview = progress.lastReview;
  progress.lastReview = null;
  progress.successCount = 0;
  progress.failCount = 0;
}

function applyMastered(progress, correct, answeredAt) {
  progress.lastReview = answeredAt;
  if (correct) {
    const wasFreshlyPromoted = progress.repetition === 0;
    if (wasFreshlyPromoted) {
      // First correct answer after a word reached stage 5 (mastered).
      // initMastered set interval=60 days. SM-2 with q=5 on repetition=0
      // would set interval=1 day, throwing away the long-mastered reward.
      // Skip SM-2 here — advance repetition 0→1, keep the 60-day interval.
      progress.repetition = 1;
      progress.successCount += 1;
      schedule(progress, MASTERED_INITIAL_INTERVAL);
      return "progress";
    }
    const next = sm2(progress, 5, answeredAt);
    progress.EF = next.EF;
    progress.interval = next.interval;
    progress.repetition = next.repetition;
    progress.successCount = next.successCount;
    progress.failCount = next.failCount;
    progress.lastReview = next.lastReview;
    progress.nextReview = next.nextReview;
    return "progress";
  }
  progress.points = 80;
  progress.pointsAtIntervalStart = 80;
  progress.accumulatedToday = 0;
  progress.previewAccumulatedToday = 0;
  progress.wrongToday = 0;
  progress.EF = DEFAULT_EF;
  progress.interval = 0;
  progress.repetition = 0;
  progress.failCount += 1;
  schedule(progress, 1);
  return "reset-to-active";
}

function applyActive(progress, quizType, correct, answeredAt) {
  progress.lastReview = answeredAt;
  const cost = pointsForQuizType(quizType);
  const isPreview = quizType === PREVIEW_QUIZ_TYPE;
  if (correct) {
    if (isPreview && progress.previewAccumulatedToday >= PREVIEW_DAILY_CAP) {
      return "no-op-cap-reached";
    }
    const next = Math.min(DAILY_CAP, progress.accumulatedToday + cost);
    progress.accumulatedToday = next;
    if (isPreview) {
      progress.previewAccumulatedToday = Math.min(
        PREVIEW_DAILY_CAP,
        progress.previewAccumulatedToday + cost
      );
    }
    if (!isPreview) progress.successCount += 1;
    if (progress.accumulatedToday >= DAILY_CAP) {
      progress.points = Math.min(MAX_POINTS, progress.points + STAGE_UP_POINTS);
      progress.wrongToday = 0;
      progress.pointsAtIntervalStart = progress.points;
      const newStage = stageFromPoints(progress.points);
      scheduleStageUp(progress, newStage);
      return progress.points >= MAX_POINTS ? "mastered" : "stage-up";
    }
    return "progress";
  }
  progress.wrongToday += 1;
  progress.failCount += 1;
  progress.accumulatedToday = Math.max(0, progress.accumulatedToday - cost);
  if (progress.wrongToday >= RESET_WRONG_THRESHOLD) {
    resetToNew(progress);
    return "reset-to-new";
  }
  return "progress";
}

export function isNewWord(progress) {
  if (!progress) return true;
  return (
    safeInt(progress.points, 0) === 0 &&
    safeInt(progress.successCount, 0) === 0 &&
    safeInt(progress.failCount, 0) === 0 &&
    progress.lastReview == null
  );
}

export function isStage0(progress) {
  if (!progress) return true;
  return safeInt(progress.points, 0) < STAGE_UP_POINTS;
}

export async function writeQuizResult(wordId, quizType, correct, answeredAt = Date.now(), mode, shown) {
  if (typeof wordId !== "number" || !Number.isFinite(wordId)) {
    throw new Error("recordQuizResult: wordId must be a number");
  }
  if (typeof correct !== "boolean") {
    throw new Error("recordQuizResult: correct must be boolean");
  }
  const day = todayKey(new Date(answeredAt));
  const existing = await db.progress.get(wordId);
  // A tab may still show a card that another session has already rescheduled.
  // Partial gains on a still-due stage are cumulative, not conflicting writes.
  if (mode === "repeat" && (!existing?.points || existing.nextReview > endOfDay(answeredAt) ||
      (shown && (shown.points !== existing.points || shown.nextReview !== existing.nextReview)))) {
    return { stale: true };
  }
  if (mode === "learn" && (existing?.points || shown?.points) &&
      !(shown?.points === STAGE_UP_POINTS && existing?.points === STAGE_UP_POINTS &&
        shown.nextReview === existing.nextReview &&
        existing.lastTouchedDate === day && existing.accumulatedToday === DAILY_CAP)) {
    return { stale: true };
  }
  const progress = normalizeProgress(existing || createProgress(wordId), day);
  const previousBalance = progress.accumulatedToday;
  const mastered = isMastered(progress);
  let event;
  if (previousBalance >= DAILY_CAP) {
    progress.lastReview = answeredAt;
    event = "no-op-cap-reached";
  } else if (mastered) {
    event = quizType === PREVIEW_QUIZ_TYPE ? "progress" : applyMastered(progress, correct, answeredAt);
  } else {
    event = applyActive(progress, quizType, correct, answeredAt);
  }
  if (!mastered || quizType !== PREVIEW_QUIZ_TYPE || previousBalance >= DAILY_CAP) progress.lastTouchedDate = day;
  await db.progress.put(progress);
  const pointsEarned = Math.max(0, progress.accumulatedToday - previousBalance);
  return { progress, event, pointsEarned, firstTouch: !existing, previousReview: existing?.lastReview };
}

export async function recordQuizResult(wordId, quizType, correct) {
  const result = await db.transaction("rw", db.progress, () => writeQuizResult(wordId, quizType, correct));
  invalidateCache("progress");
  return result;
}

async function reviewCards({ includeMastered = false } = {}) {
  const progresses = await db.progress.toArray();
  return progresses.filter(
    (p) =>
      safeInt(p.points, 0) > 0 &&
      (includeMastered || safeInt(p.points, 0) < MAX_POINTS)
  );
}

export async function getDueProgress(limit = 200, options) {
  const cutoff = endOfDay();
  const due = (await reviewCards(options)).filter(p => safeInt(p.nextReview, 0) <= cutoff);
  due.sort((a, b) => a.nextReview - b.nextReview);
  return due.slice(0, limit);
}

export function getCurrentLevel(activeLevels, masteredByLevel) {
  const ordered = CEFR_LEVELS.filter((l) => activeLevels.includes(l));
  if (ordered.length === 0) return null;
  for (const lvl of ordered) {
    const mastered = masteredByLevel?.[lvl] || 0;
    const total = LEVEL_TOTALS[lvl] || 0;
    if (mastered < total) return lvl;
  }
  return ordered[ordered.length - 1];
}

export async function getDebtByLevel(activeLevels, options) {
  return (await getDueBatch(activeLevels, 0, options)).debt;
}

export async function getDueBatch(activeLevels, sessionSize, options) {
  const cards = await reviewCards(options);
  const byLevel = Object.fromEntries(CEFR_LEVELS.map(level => [level, 0]));
  const levels = cards.length ? await getWordLevels() : null;
  const partial = [];
  const other = [];
  const now = new Date();
  const today = todayKey(now);
  const cutoff = endOfDay(now);
  let next = Infinity;
  for (const progress of cards) {
    const level = levels.get(progress.wordId);
    if (!activeLevels.includes(level)) continue;
    // Older databases and backups may still contain an hour within the due date.
    if (progress.nextReview > cutoff) {
      next = Math.min(next, progress.nextReview);
      continue;
    }
    byLevel[level]++;
    if (progress.lastTouchedDate === today && progress.accumulatedToday > 0 && progress.accumulatedToday < DAILY_CAP) {
      partial.push(progress);
    } else other.push(progress);
  }
  const debt = { total: partial.length + other.length, byLevel, partial: partial.length };
  const limit = safeInt(sessionSize, 0);
  if (!limit || !debt.total) return { debt, session: [], next };
  // A short follow-up should reach the balances that expire tonight, even with a large backlog.
  const selected = pickN(partial, limit);
  if (!options?.partialOnly && selected.length < limit) selected.push(...pickN(other, limit - selected.length));
  const words = await db.words.bulkGet(selected.map(progress => progress.wordId));
  const session = selected.flatMap((progress, i) => words[i] ? [{ progress, word: words[i] }] : []);
  return { debt, session, next };
}

export async function getNewWordPool(activeLevels, dailyNorm) {
  const quota = Math.max(0, safeInt(dailyNorm, 0));
  if (quota === 0) return [];
  const orderedActive = CEFR_LEVELS.filter((l) => activeLevels.includes(l));
  if (orderedActive.length === 0) return [];

  const allWords = await db.words.toArray();
  const existing = await db.progress.toArray();
  const existingByWord = new Map(existing.map((p) => [p.wordId, p]));

  const pool = [];
  for (const level of orderedActive) {
    if (pool.length >= quota) break;

    const stage0AtLevel = allWords.filter(
      (word) => word.level === level && isStage0(existingByWord.get(word.id))
    );
    if (stage0AtLevel.length === 0) continue;

    const partial = [];
    const fresh = [];
    for (const word of stage0AtLevel) {
      const p = existingByWord.get(word.id);
      if (p) partial.push(word);
      else fresh.push(word);
    }

    partial.sort((a, b) => {
      const pa = existingByWord.get(a.id);
      const pb = existingByWord.get(b.id);
      const paTouch = pa.lastTouchedDate || "";
      const pbTouch = pb.lastTouchedDate || "";
      if (paTouch !== pbTouch) return paTouch.localeCompare(pbTouch);
      return safeInt(pb.points, 0) - safeInt(pa.points, 0);
    });

    for (let i = fresh.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
    }

    const remaining = quota - pool.length;
    pool.push(...[...partial, ...fresh].slice(0, remaining));
  }

  return pool;
}

export async function getDueSession(activeLevels, sessionSize, options) {
  return (await getDueBatch(activeLevels, sessionSize, options)).session;
}

export { todayKey, startOfDay };
