import db, { dataGeneration, getWordLevels, getAllProgress } from "./db.js";
import { addDays, endOfDay, todayKey } from "./date.js";
import { QUIZ_TYPES } from "./quiz-factory.js";

export const SKILLS = ["choice", "tiles", "writing", "listening", "delayed"];

function responseSkill(type) {
  if (type.startsWith("tile-")) return "tiles";
  return ["type-in", "cloze", "audio-type-in"].includes(type) ? "writing" : "choice";
}

function trackCard(row, { wordId, quizType, correct, neutral, started, delayed }) {
  if (!Number.isSafeInteger(wordId) || !quizType) return;
  // Only keep daily aggregates. Typed answers and guesses stay in the current lesson.
  if (started) (row.startedIds ??= []).push(wordId);
  if (neutral || !QUIZ_TYPES.includes(quizType)) return;
  row.skills ??= {};
  for (const key of delayed ? [quizType, "delayed"] : [quizType]) {
    const count = row.skills[key] ??= { correct: 0, total: 0 };
    count.total++;
    if (correct) count.correct++;
  }
  if (correct && responseSkill(quizType) === "writing") {
    row.writtenIds ??= [];
    if (!row.writtenIds.includes(wordId)) row.writtenIds.push(wordId);
  } else if (!correct) {
    row.misses ??= {};
    row.misses[wordId] = (row.misses[wordId] || 0) + 1;
  }
}

const COUNTERS = {
  reviewed: 0,
  learned: 0,
  correct: 0,
  wrong: 0,
  minutes: 0,
  xp: 0,
  pointsEarned: 0,
  stageUps: 0,
  audioTotal: 0,
  maxSpeed: 0,
};

function freshStats(date) {
  return { date, ...COUNTERS };
}

// Backups from older versions may omit counters. Never concatenate stored
// strings into totals or pass them on as numeric chart dimensions.
export function normalizeStats(row) {
  const result = { ...row };
  for (const key of Object.keys(COUNTERS)) {
    const value = typeof row[key] === "string" ? Number(row[key]) : row[key];
    result[key] = Number.isFinite(value) && value >= 0 ? value : 0;
  }
  return result;
}

export async function ensureTodayStats() {
  const today = todayKey();
  return db.transaction("rw", db.stats, async () => {
    const existing = await db.stats.get(today);
    if (existing) return normalizeStats(existing);
    const fresh = freshStats(today);
    await db.stats.put(fresh);
    return fresh;
  });
}

export async function recordReview({
  correct,
  isNew = false,
  minutes = 0,
  xp = 0,
  pointsEarned = 0,
  stageUp = false,
  audio = false,
  answeredAt = Date.now(),
  neutral = false,
  wordId, quizType, started, delayed,
} = {}, today = todayKey()) {
  return db.transaction("rw", db.stats, async () => {
    const existing = normalizeStats((await db.stats.get(today)) || { date: today });
    existing.reviewed += 1;
    trackCard(existing, { wordId, quizType, correct, neutral, started, delayed });
    if (!neutral) {
      if (correct) existing.correct += 1;
      else existing.wrong += 1;
    }
    if (isNew && correct) existing.learned += 1;
    existing.minutes += minutes;
    existing.xp += xp;
    if (pointsEarned) existing.pointsEarned += pointsEarned;
    if (stageUp) existing.stageUps += 1;
    if (audio && correct) existing.audioTotal = (existing.audioTotal || 0) + 1;
    if (correct && !neutral) {
      const start = answeredAt - 60000;
      // Older maxSpeed values extrapolated a minute from one answer.
      if (!Array.isArray(existing.recentCorrectAt)) {
        existing.maxSpeed = 0;
        const firstDay = todayKey(new Date(start));
        const previous = firstDay !== today ? await db.stats.get(firstDay) : null;
        existing.recentCorrectAt = previous?.recentCorrectAt || [];
      }
      const recent = existing.recentCorrectAt.filter(at => at >= start && at <= answeredAt);
      recent.push(answeredAt);
      existing.recentCorrectAt = recent;
      existing.maxSpeed = Math.max(existing.maxSpeed, recent.length);
    }
    await db.stats.put(existing);
    return existing;
  });
}

export async function addSessionBonus(xp = 25, minutes = 0, generation) {
  const today = todayKey();
  return db.transaction("rw", db.stats, db.meta, async () => {
    if (generation !== undefined && generation !== await dataGeneration()) return null;
    const existing = normalizeStats((await db.stats.get(today)) || { date: today });
    existing.xp += xp;
    existing.minutes += minutes;
    await db.stats.put(existing);
    return existing;
  });
}

export async function getStatsByDateRange(fromDate, toDate) {
  const all = await db.stats.toArray();
  return all
    .filter((s) => s.date >= fromDate && s.date <= toDate)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function getLast7DaysStats() {
  const dates = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    dates.push(todayKey(d));
  }
  const week = await db.stats.bulkGet(dates);
  return week.map(row => row ? normalizeStats(row) : null);
}

export async function getStudyInsights(activeLevels, now = new Date()) {
  const [month, progress, levels] = await Promise.all([
    db.stats.where("date").between(todayKey(addDays(now, -29)), todayKey(now), true, true).toArray(),
    getAllProgress(), getWordLevels(),
  ]);
  const weekStart = todayKey(addDays(now, -6));
  const previousStart = todayKey(addDays(now, -13));
  const previous = { correct: 0, total: 0 };
  const started = new Set();
  const written = new Set();
  const misses = new Map();
  const skills = Object.fromEntries(SKILLS.map(key => [key, { correct: 0, total: 0 }]));
  const exercises = Object.fromEntries(QUIZ_TYPES.map(key => [key, { correct: 0, total: 0 }]));
  for (const row of month) {
    for (const id of row.startedIds || []) started.add(id);
    if (row.date < weekStart) {
      if (row.date >= previousStart) {
        const { correct, wrong } = normalizeStats(row);
        previous.correct += correct;
        previous.total += correct + wrong;
      }
      continue;
    }
    for (const id of row.writtenIds || []) written.add(id);
    for (const [id, count] of Object.entries(row.misses || {})) {
      misses.set(+id, (misses.get(+id) || 0) + count);
    }
    for (const [type, counts] of Object.entries(row.skills || {})) {
      const target = type === "delayed" ? skills.delayed : exercises[type];
      if (!target) continue;
      target.correct += counts.correct;
      target.total += counts.total;
    }
  }
  for (const [type, counts] of Object.entries(exercises)) {
    const skill = responseSkill(type);
    for (const key of type.includes("audio") ? [skill, "listening"] : [skill]) {
      skills[key].correct += counts.correct;
      skills[key].total += counts.total;
    }
  }
  const hardest = [...misses.keys()].filter(id => levels.has(id)).sort((a, b) => misses.get(b) - misses.get(a)).slice(0, 5);
  const words = await db.words.bulkGet(hardest);
  let due = 0, next = Infinity;
  const cutoff = endOfDay(now);
  for (const p of progress) {
    if (!(p.points > 0) || !activeLevels.includes(levels.get(p.wordId))) continue;
    if (!p.nextReview || p.nextReview <= cutoff) due++;
    else next = Math.min(next, p.nextReview);
  }
  return { started: started.size, written: written.size, skills, exercises, due, previous, next,
    difficult: words.filter(Boolean).map(word => ({ word, count: misses.get(word.id) })) };
}
