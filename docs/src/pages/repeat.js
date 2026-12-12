import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import {
  recordQuizResult,
  normalizeProgress,
  getDueSession,
  getDebtByLevel,
  CEFR_LEVELS,
} from "../services/srs.js";
import { isImported } from "../services/import.js";
import { ensureTodayStats, recordReview, addSessionBonus } from "../services/stats.js";
import { checkAndUnlockAchievements } from "../services/achievements.js";
import {
  buildQuiz,
  QUIZ_TYPES,
  xpForQuizType,
  invalidateDistractorCache,
} from "../services/quiz-factory.js";
import { playCorrect, playWrong, vibrate } from "../services/audio.js";
import { toast, toastError, toastSuccess } from "../components/toast.js";
import { showSessionResult } from "../components/session-result.js";
import { escapeHtml } from "../utils/html.js";
import { renderQuizSelector, bindQuizSelector } from "../quiz-selector.js";
import { setQuizActive } from "../quiz-state.js";
import "../components/quiz-choice.js";
import "../components/quiz-letters.js";
import "../components/quiz-input.js";
import "../components/quiz-cloze.js";
import "../components/quiz-preview.js";
import "../components/progress-bar.js";
import "../components/icon.js";

const SESSION_BONUS = 25;

function debtBreakdownParts(byLevel) {
  return CEFR_LEVELS.filter((l) => byLevel[l] > 0)
    .map((l) => `${l}: ${byLevel[l]}`)
    .join(" · ");
}

export async function mount(outlet) {
  if (!(await isImported())) {
    router.replace("/onboarding");
    return () => {};
  }

  document.title = `LEW — ${i18n.t("repeat.title")}`;

  let active = true;
  const cleanup = () => {
    active = false;
    if (outlet.isConnected) setQuizActive(false);
  };

  outlet.innerHTML = `<div class="repeat-page"><div class="empty-state" role="status" aria-live="polite"><div class="spinner" aria-label="${escapeHtml(i18n.t("common.loading"))}"></div></div></div>`;

  try {
    await ensureTodayStats();
    const activeLevels = settings.get("activeLevels");
    const translationLang = settings.get("translationLang");
    const sessionSize = settings.get("repeatSessionSize");

    const [session, debt] = await Promise.all([
      getDueSession(activeLevels, sessionSize, { includeMastered: true }),
      getDebtByLevel(activeLevels, { includeMastered: true }),
    ]);

    if (!active) return cleanup;

    if (!session.length) {
      outlet.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__icon" data-companion-zone="review-empty"><lew-icon name="sparkle" size="48"></lew-icon></div>
          <div class="empty-state__title">${i18n.t("repeat.empty")}</div>
          <a href="/learn" class="btn" data-link>${i18n.t("nav.learn")}</a>
        </div>
      `;
      return cleanup;
    }

    showQuizSelector(outlet, session, translationLang, activeLevels, debt, () => active);
  } catch (e) {
    console.error("[repeat]", e);
    if (active) {
      outlet.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__title">${i18n.t("common.error")}</div>
          <a href="/" class="btn" data-link>${i18n.t("dashboard.title")}</a>
        </div>
      `;
      toastError(i18n.t("common.error"));
    }
  }

  return cleanup;
}

function showQuizSelector(outlet, session, translationLang, activeLevels, debt, isActive) {
  const parts = debtBreakdownParts(debt.byLevel);
  outlet.innerHTML = `
    <div class="repeat-page">
      ${renderQuizSelector({ items: QUIZ_TYPES, poolSize: session.length, prefix: "repeat", withPreview: true })}
      <p class="text-subtle mt-3">
        ${escapeHtml(i18n.t("debt.total", { count: debt.total }))}${parts ? " · " + escapeHtml(parts) : ""}
      </p>
    </div>
  `;
  bindQuizSelector(outlet, (quizType) => {
    setQuizActive(true);
    runSession(outlet, session, translationLang, quizType, activeLevels, isActive);
  });
}

function runSession(outlet, items, translationLang, quizType, activeLevels, isActive) {
  const answers = [];
  const sessionStart = Date.now();
  let currentIdx = 0;
  const draw = async () => {
    if (!isActive()) return;
    if (currentIdx >= items.length) {
      const minutes = Math.max(1, Math.round((Date.now() - sessionStart) / 60000));
      await addSessionBonus(SESSION_BONUS, minutes);
      const debt = await getDebtByLevel(activeLevels, { includeMastered: true });
      if (!isActive()) return;
      setQuizActive(false);
      showSessionResult(outlet, answers, SESSION_BONUS, i18n.t("repeat.nextBatch"),
        debt.total ? () => router.replace("/repeat", { force: true }) : null);
      return;
    }
    const item = items[currentIdx];
    if (!item) return;
    let card;
    try {
      card = await buildQuiz(quizType, item.word, translationLang, activeLevels);
    } catch (e) {
      console.error("[repeat build]", e);
      currentIdx += 1;
      draw();
      return;
    }
    if (!isActive()) return;
    drawQuiz(outlet, item, currentIdx, items.length, card, quizType, (result) => {
      answers.push({ ...result, word: item.word });
      currentIdx += 1;
      draw();
    }, isActive);
  };

  draw();
}

function drawQuiz(outlet, item, idx, total, card, quizType, onResult, isActive) {
  const { word, progress } = item;
  const { accumulatedToday: accumulated, points } = normalizeProgress(progress);

  outlet.innerHTML = `
    <div class="repeat-page">
      <div class="quiz">
        <div class="quiz__progress"><span>${i18n.t("quiz.progress", idx + 1, total)}</span><strong>${i18n.t(`quizType.${quizType}`)}</strong></div>
        <progress-bar value="${idx}" max="${total}"></progress-bar>
        <details class="word-progress"><summary>${i18n.t("quiz.wordProgress")}</summary>
          <div class="word-progress__row">
            <span class="word-progress__pts">${points}/100</span>
            <span class="word-progress__today">${i18n.t("learn.todayProgress", accumulated, 20)}</span>
          </div>
          <div class="word-progress__bar" aria-hidden="true">
            <div class="word-progress__bar-fill" style="width:${Math.min(100, (accumulated / 20) * 100)}%"></div>
          </div>
        </details>
        <div id="quiz-mount"><div data-companion-zone="lesson" aria-hidden="true"></div></div>
      </div>
    </div>
  `;
  const mountEl = outlet.querySelector("#quiz-mount");
  const quizEl = document.createElement(card.tag);
  quizEl.feedbackWord = item.word;
  for (const [k, v] of Object.entries(card.attrs)) {
    if (v === true) quizEl.setAttribute(k, "");
    else if (v !== false && v != null) quizEl.setAttribute(k, String(v));
  }
  mountEl.appendChild(quizEl);

  let answering = false;
  const cardStartMs = Date.now();
  let speed = 0;
  quizEl.setOnAnswer(async ({ correct, skipped, studied }) => {
    if (answering || !isActive()) return;
    answering = true;
    try {
      if (skipped) {
        onResult({ wordId: word.id, correct: false, skipped: true, quizType });
        return;
      }
      let event, pts;
      try {
        ({ event, pointsEarned: pts } = await recordQuizResult(word.id, quizType, correct));
      } catch (e) {
        console.error("[repeat] recordQuizResult", e);
        toastError(i18n.t("common.error"));
        /* Treat as silent skip — don't penalise the user for IDB failure */
        if (!isActive()) return;
        onResult({ wordId: word.id, correct, skipped: true, quizType });
        return;
      }
      invalidateDistractorCache();
      const xp = xpForQuizType(quizType, correct);
      const stageUp = event === "stage-up" || event === "mastered";
      const elapsedSec = Math.max(1, Math.round((Date.now() - cardStartMs) / 1000));
      if (correct && !studied) speed = Math.round((60 / elapsedSec) * 10) / 10;
      if (event === "reset-to-new") {
        toast(i18n.t("quiz.resetToNew"), { kind: "warn", duration: 4000 });
      } else if (event === "reset-to-active") {
        toast(i18n.t("quiz.resetToActive"), { kind: "warn", duration: 4000 });
      }
      try {
        await recordReview({
          correct,
          isNew: false,
          minutes: 0,
          xp,
          pointsEarned: pts,
          stageUp,
          neutral: !!studied,
          audio: quizType.includes("audio"),
          speed,
        });
      } catch (e) {
        console.error("[repeat] recordReview", e);
      }
      if (!studied) {
        if (correct) {
          playCorrect();
          vibrate(8);
        } else {
          playWrong();
          vibrate(100);
        }
      }
      try {
        const newAchievements = await checkAndUnlockAchievements();
        for (const a of newAchievements) {
          toastSuccess(`🏆 ${a.title}`);
        }
      } catch (e) {
        console.error("[repeat] checkAndUnlockAchievements", e);
      }
      onResult({ wordId: word.id, correct, quizType, xp, event, studied: !!studied });
    } finally {
      answering = false;
    }
  });
}
