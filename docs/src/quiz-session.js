import * as i18n from "./services/i18n.js";
import { saveQuizAttempt } from "./services/quiz-attempt.js";
import { checkAndUnlockAchievements } from "./services/achievements.js";
import { playCorrect, playWrong, vibrate } from "./services/audio.js";
import { toast, toastSuccess } from "./components/toast.js";

let achievementCheckPending = false;

function queueAchievementCheck() {
  if (achievementCheckPending) return;
  achievementCheckPending = true;
  setTimeout(async () => {
    achievementCheckPending = false;
    try {
      for (const achievement of await checkAndUnlockAchievements()) toastSuccess(achievement.title);
    } catch (error) {
      console.error("[quiz] achievements", error);
    }
  }, 1000);
}

export function bindQuizAnswer(element, word, quizType, mode, onAdvance, isActive) {
  const startedAt = Date.now();
  element.setOnAnswer(async answer => {
    const result = await saveQuizAttempt(word, quizType, answer, mode, startedAt);
    if (result.progress) queueAchievementCheck();
    if (!isActive()) return result;
    if (result.event === "reset-to-new" || result.event === "reset-to-active") {
      toast(i18n.t(result.event === "reset-to-new" ? "quiz.resetToNew" : "quiz.resetToActive"), { kind: "warn" });
    }
    if (!answer.skipped && !answer.studied) {
      if (answer.correct) {
        playCorrect();
        if (mode !== "practice") vibrate(8);
      } else {
        playWrong();
        vibrate(100);
      }
    }
    return result;
  }, result => {
    if (isActive()) onAdvance(result);
  });
}
