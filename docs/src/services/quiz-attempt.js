import db, { cacheQuizProgress, dataGeneration } from "./db.js";
import { daysBetween, todayKey } from "./date.js";
import { xpForQuizType } from "./quiz-factory.js";
import { STAGE_UP_POINTS, writeQuizResult } from "./srs.js";
import { recordReview } from "./stats.js";

export async function saveQuizAttempt(word, quizType, answer, mode, answeredAt = Date.now(), shown, generation) {
  const { correct, skipped, studied, unavailable } = answer;
  const result = { ...answer, quizType, wordId: word.id, xp: 0 };
  if (unavailable || skipped) return result;

  const day = todayKey(new Date(answeredAt));
  const xp = xpForQuizType(quizType, correct);
  const review = { correct, neutral: studied, xp, audio: quizType.includes("audio"), answeredAt, quizType, wordId: word.id };
  const srs = await db.transaction("rw", db.progress, db.stats, db.meta, db.words, async () => {
    // BroadcastChannel can arrive late or be unavailable. The DB check is authoritative.
    if ((generation !== undefined && generation !== await dataGeneration()) || !await db.words.get(word.id)) {
      return { stale: true, replaced: true };
    }
    if (mode === "practice") {
      await recordReview(review, day);
      return {};
    }
    const update = await writeQuizResult(word.id, quizType, correct, answeredAt, mode, shown);
    if (update.stale) return update;
    const stageUp = update.event === "stage-up" || update.event === "mastered";
    const isNew = stageUp && update.progress.points === STAGE_UP_POINTS;
    const delayed = mode === "repeat" && update.previousReview > 0 && daysBetween(update.previousReview, answeredAt) >= 7;
    await recordReview({ ...review, stageUp, isNew, delayed, started: update.firstTouch && mode === "learn",
      pointsEarned: update.pointsEarned }, day);
    return update;
  });
  if (srs.stale) return { ...result, ...srs };
  if (srs.progress) cacheQuizProgress(srs.progress);
  return { ...result, ...srs, xp };
}
