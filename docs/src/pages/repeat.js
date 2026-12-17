import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import {
  getDueBatch,
  isMastered,
  getDebtByLevel,
  CEFR_LEVELS,
} from "../services/srs.js";
import { isImported, withTimeout } from "../services/db.js";
import { ensureTodayStats } from "../services/stats.js";
import {
  buildQuiz,
  QUIZ_TYPES,
} from "../services/quiz-factory.js";
import { toastError } from "../components/toast.js";
import { showSessionResult } from "../components/session-result.js";
import { groupProgress, reviewDate, wordProgress } from "../components/study-progress.js";
import { escapeHtml } from "../utils/html.js";
import { renderQuizSelector, bindQuizSelector } from "../quiz-selector.js";
import { setQuizActive } from "../quiz-state.js";
import { bindQuizAnswer, finishQuiz, quizScope } from "../quiz-session.js";
import "../components/quiz-choice.js";
import "../components/quiz-letters.js";
import "../components/quiz-input.js";
import "../components/quiz-cloze.js";
import "../components/quiz-preview.js";
import "../components/progress-bar.js";
import "../components/icon.js";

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
    const scope = await quizScope(() => active);
    await ensureTodayStats();
    const activeLevels = settings.get("activeLevels");
    const translationLang = settings.get("translationLang");
    const sessionSize = settings.get("repeatSessionSize");

    const { session, debt, next } = await getDueBatch(activeLevels, sessionSize, { includeMastered: true });

    if (!active) return cleanup;

    if (!session.length) {
      outlet.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__icon" data-companion-zone="review-empty"><lew-icon name="sparkle" size="48"></lew-icon></div>
          <div class="empty-state__title">${i18n.t("repeat.empty")}</div>
          ${Number.isFinite(next) ? `<p>${escapeHtml(i18n.t("study.next", { date: reviewDate(next) }))}</p>` : ""}
          <a href="./learn" class="btn" data-link>${i18n.t("nav.learn")}</a>
        </div>
      `;
      return cleanup;
    }

    showQuizSelector(outlet, session, translationLang, activeLevels, debt, scope);
  } catch (e) {
    console.error("[repeat]", e);
    if (active) {
      outlet.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__title">${i18n.t("common.error")}</div>
          <a href="./" class="btn" data-link>${i18n.t("dashboard.title")}</a>
        </div>
      `;
      toastError(i18n.t("common.error"));
    }
  }

  return cleanup;
}

function showQuizSelector(outlet, session, translationLang, activeLevels, debt, scope) {
  const parts = debtBreakdownParts(debt.byLevel);
  outlet.innerHTML = `
    <div class="repeat-page">
      ${renderQuizSelector({ items: QUIZ_TYPES, poolSize: session.length, prefix: "repeat", withPreview: true,
        mastered: session.filter(item => isMastered(item.progress)).length })}
      ${groupProgress(session)}
      <p class="text-subtle mt-3">
        ${escapeHtml(i18n.t("debt.total", { count: debt.total }))}${parts ? " · " + escapeHtml(parts) : ""}
      </p>
    </div>
  `;
  bindQuizSelector(outlet, (quizType) => {
    setQuizActive(true);
    runSession(outlet, session, translationLang, quizType, activeLevels, scope);
  });
}

function runSession(outlet, items, translationLang, quizType, activeLevels, scope) {
  const { isActive, generation } = scope;
  const answers = [];
  const sessionStart = Date.now();
  let currentIdx = 0;
  const draw = async () => {
    if (!isActive()) return;
    if (currentIdx >= items.length) {
      const bonus = await finishQuiz(answers, sessionStart, generation);
      let debt;
      try {
        debt = await withTimeout(getDebtByLevel(activeLevels, { includeMastered: true }), 2500);
      } catch (error) {
        console.error("[repeat] remaining debt", error);
      }
      if (!isActive()) return;
      setQuizActive(false);
      if (!debt) toastError(i18n.t("common.loadError"));
      showSessionResult(outlet, answers, bonus, debt ? i18n.t("study.repeatLeft", { n: debt.total }) : i18n.t("repeat.nextBatch"),
        debt?.total !== 0 ? () => router.replace("/repeat", { force: true }) : null);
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
    }, scope);
  };

  draw();
}

function drawQuiz(outlet, item, idx, total, card, quizType, onResult, scope) {
  const { word, progress } = item;

  outlet.innerHTML = `
    <div class="repeat-page">
      <div class="quiz">
        <div class="quiz__progress"><span>${i18n.t("quiz.progress", idx + 1, total)}</span><strong>${i18n.t(`quizType.${quizType}`)}</strong></div>
        <progress-bar value="${idx}" max="${total}"></progress-bar>
        ${wordProgress(progress)}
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

  bindQuizAnswer(quizEl, word, quizType, "repeat", onResult, scope, progress);
}
