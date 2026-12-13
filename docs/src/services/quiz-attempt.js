import db, { cacheQuizProgress } from "./db.js";
import { todayKey } from "./date.js";
import { xpForQuizType } from "./quiz-factory.js";
import { writeQuizResult } from "./srs.js";
import { recordReview } from "./stats.js";

export async function saveQuizAttempt(word, quizType, answer, mode, startedAt) {
  const { correct, skipped, studied, unavailable } = answer;
  const result = { ...answer, quizType, wordId: word.id, xp: 0 };
  if (unavailable || (skipped && mode !== "practice")) return result;

  const day = todayKey();
  const xp = xpForQuizType(quizType, correct);
  const review = { correct, neutral: studied, xp, audio: quizType.includes("audio") };
  if (mode === "practice") {
    await recordReview(review, day);
    return { ...result, xp };
  }

  const elapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  const speed = correct && !studied ? Math.round(600 / elapsed) / 10 : 0;
  const srs = await db.transaction("rw", db.progress, db.stats, async () => {
    const update = await writeQuizResult(word.id, quizType, correct, day);
    const stageUp = update.event === "stage-up" || update.event === "mastered";
    await recordReview({ ...review, stageUp, isNew: mode === "learn" && stageUp, pointsEarned: update.pointsEarned, speed }, day);
    return update;
  });
  cacheQuizProgress(srs.progress);
  return { ...result, ...srs, xp };
}
