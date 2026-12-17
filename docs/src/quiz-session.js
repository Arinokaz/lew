import * as i18n from "./services/i18n.js";
import { saveQuizAttempt } from "./services/quiz-attempt.js";
import { addSessionBonus } from "./services/stats.js";
import { checkAndUnlockAchievements } from "./services/achievements.js";
import { playCorrect, playWrong, vibrate } from "./services/audio.js";
import { toast } from "./components/toast.js";
import { wordProgress } from "./components/study-progress.js";
import { dataGeneration } from "./services/db.js";

export async function quizScope(isActive) {
  return { isActive, generation: await dataGeneration() };
}

let achievementCheckPending = false;

function queueAchievementCheck(generation) {
  if (achievementCheckPending) return;
  achievementCheckPending = true;
  setTimeout(async () => {
    achievementCheckPending = false;
    try {
      for (const achievement of await checkAndUnlockAchievements(generation)) toast(achievement.title, { kind: "achievement" });
    } catch (error) {
      console.error("[quiz] achievements", error);
    }
  }, 1000);
}

export async function finishQuiz(answers, startedAt, generation) {
  if (!answers.some(answer => !answer.skipped && !answer.stale && !answer.unavailable)) return 0;
  const minutes = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
  try {
    if (!await addSessionBonus(25, minutes, generation)) {
      window.dispatchEvent(new Event("lew:replacement"));
      return 0;
    }
    return 25;
  } catch (error) {
    console.error("[quiz] session bonus", error);
    return null;
  }
}

export function bindQuizAnswer(element, word, quizType, mode, onAdvance, { isActive, generation }, shown) {
  let answeredAt;
  element.setOnAnswer(async answer => {
    answeredAt ??= Date.now();
    const result = await saveQuizAttempt(word, quizType, answer, mode, answeredAt, shown, generation);
    // Feedback failures must never offer to retry a committed transaction.
    try {
      if (result.replaced) window.dispatchEvent(new Event("lew:replacement"));
      if (!answer.skipped && !result.stale) queueAchievementCheck(generation);
      if (isActive() && !result.stale) {
        const balance = element.closest(".quiz")?.querySelector(".word-progress");
        if (result.progress && balance) balance.outerHTML = wordProgress(result.progress);
        giveFeedback(result, mode);
      }
    } catch (error) {
      console.error("[quiz] feedback", error);
    }
    return result;
  }, result => {
    if (!isActive()) return;
    if (window.scrollY) window.scrollTo({ top: 0, behavior: "instant" });
    onAdvance({ ...result, mode, progress: result.progress ?? shown });
  });
}

function giveFeedback(result, mode) {
  if (result.event === "reset-to-new" || result.event === "reset-to-active") {
    toast(i18n.t(result.event === "reset-to-new" ? "quiz.resetToNew" : "quiz.resetToActive"), { kind: "warn" });
  }
  if (result.skipped || result.studied) return;
  if (result.correct) {
    playCorrect();
    if (mode !== "practice") vibrate(8);
  } else {
    playWrong();
    vibrate(100);
  }
}
