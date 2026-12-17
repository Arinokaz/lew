import { isImported, withTimeout } from "../services/db.js";
import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import {
  todayKey,
  getDailyLearnGroup,
  shuffleLearnGroup,
  getDebtByLevel,
  DAILY_CAP,
  normalizeProgress,
} from "../services/srs.js";
import { ensureTodayStats } from "../services/stats.js";
import {
  buildQuiz,
  QUIZ_TYPES,
} from "../services/quiz-factory.js";
import { toastError } from "../components/toast.js";
import { escapeHtml } from "../utils/html.js";
import { renderQuizSelector, bindQuizSelector } from "../quiz-selector.js";
import { setQuizActive } from "../quiz-state.js";
import { bindQuizAnswer, finishQuiz, quizScope } from "../quiz-session.js";
import { showSessionResult } from "../components/session-result.js";
import { groupProgress, wordProgress } from "../components/study-progress.js";
import "../components/quiz-choice.js";
import "../components/quiz-letters.js";
import "../components/quiz-input.js";
import "../components/quiz-cloze.js";
import "../components/quiz-preview.js";
import "../components/progress-bar.js";
import "../components/audio-player.js";
import "../components/icon.js";

export async function mount(outlet) {
  if (!(await isImported())) {
    router.replace("/onboarding");
    return () => {};
  }

  document.title = `LEW — ${i18n.t("learn.title")}`;

  let active = true;
  const cleanup = () => {
    active = false;
    if (outlet.isConnected) setQuizActive(false);
  };

  outlet.innerHTML = `<div class="learn-page"><div class="empty-state" role="status" aria-live="polite"><div class="spinner" aria-label="${escapeHtml(i18n.t("common.loading"))}"></div></div></div>`;

  try {
    const scope = await quizScope(() => active);
    await ensureTodayStats();
    const day = todayKey();
    const activeLevels = settings.get("activeLevels");
    const translationLang = settings.get("translationLang");

    const [pool, debt] = await Promise.all([
      getDailyLearnGroup(activeLevels, settings.get("dailyNorm")),
      getDebtByLevel(activeLevels, { includeMastered: true }),
    ]);

    if (!active) return cleanup;

    if (!pool.length) {
      outlet.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__icon" data-companion-zone="learn-empty"><lew-icon name="party" size="48"></lew-icon></div>
          <div class="empty-state__title">${i18n.t("learn.empty")}</div>
          <a href="./" class="btn" data-link>${i18n.t("dashboard.title")}</a>
        </div>
      `;
      return cleanup;
    }

    if (debt.total > 0) {
      showDebtWarning(outlet, pool, translationLang, day, activeLevels, debt, scope);
      return cleanup;
    }

    showQuizSelector(outlet, pool, translationLang, day, activeLevels, scope);
  } catch (e) {
    console.error("[learn]", e);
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

function showDebtWarning(outlet, pool, translationLang, day, activeLevels, debt, scope) {
  outlet.innerHTML = `
    <div class="learn-page">
      <h1 class="page__title" data-companion-zone="review-notice">${i18n.t("learn.title")}</h1>
      <div class="debt-card debt-card--moderate" role="alert">
        <div class="debt-card__head">
          <span class="debt-card__label">${escapeHtml(i18n.t("learn.debtWarningTitle"))}</span>
        </div>
        <div class="debt-card__breakdown">${escapeHtml(i18n.t("learn.debtWarningBody", { count: debt.total }))}</div>
        <div class="row row--wrap gap-2 mt-2">
          <button class="btn btn--block" id="debt-repeat" type="button">${escapeHtml(i18n.t("learn.debtWarningReview"))}</button>
          <button class="btn btn--block btn--secondary" id="debt-learn" type="button">${escapeHtml(i18n.t("learn.debtWarningLearn"))}</button>
        </div>
      </div>
    </div>
  `;
  outlet.querySelector("#debt-repeat")?.addEventListener("click", () => {
    if (!scope.isActive()) return;
    router.go("/repeat");
  });
  outlet.querySelector("#debt-learn")?.addEventListener("click", () => {
    if (!scope.isActive()) return;
    showQuizSelector(outlet, pool, translationLang, day, activeLevels, scope);
  });
}

function secured(item) {
  return !item.stale && normalizeProgress(item.progress).accumulatedToday === DAILY_CAP;
}

function showQuizSelector(outlet, pool, translationLang, day, activeLevels, scope) {
  outlet.innerHTML = `
    <div class="learn-page">
      ${renderQuizSelector({ items: QUIZ_TYPES, poolSize: pool.length, prefix: "learn", withPreview: true, secured: pool.every(secured) })}
      ${groupProgress(pool)}
    </div>
  `;
  bindQuizSelector(outlet, (quizType) => {
    if (todayKey() !== day) return router.replace("/learn", { force: true });
    setQuizActive(true);
    runSession(outlet, pool, translationLang, quizType, day, activeLevels, scope);
  });
}

function runSession(outlet, pool, translationLang, quizType, day, activeLevels, scope) {
  const { isActive, generation } = scope;
  const answers = [];
  let sessionStart = Date.now();
  const items = [...pool];
  for (const item of items) item.seenInSession = false;
  shuffleLearnGroup(items);

  const draw = async () => {
    if (!isActive()) return;
    const idx = items.findIndex((it) => !it.seenInSession);
    if (idx === -1) {
      const bonus = await finishQuiz(answers, sessionStart, generation);
      const groupDone = answers.length === items.length && answers.every(secured);
      let due;
      if (groupDone && isActive()) {
        try {
          const debt = await withTimeout(getDebtByLevel(activeLevels, { includeMastered: true }), 2500);
          due = debt?.total;
        } catch (error) {
          console.error("[learn] remaining debt", error);
        }
      }
      if (!isActive()) return;
      setQuizActive(false);
      showSessionResult(outlet, answers, bonus, i18n.t("learn.repeatSession"), () => {
        if (!isActive()) return;
        if (day !== todayKey() || answers.some(answer => answer.stale)) return router.replace("/learn", { force: true });
        window.scrollTo({ top: 0, behavior: "instant" });
        setQuizActive(true);
        shuffleLearnGroup(items);
        for (const it of items) it.seenInSession = false;
        answers.length = 0;
        sessionStart = Date.now();
        draw();
      }, () => {
        if (!isActive()) return;
        if (day !== todayKey() || answers.some(answer => answer.stale)) return router.replace("/learn", { force: true });
        window.scrollTo({ top: 0, behavior: "instant" });
        showQuizSelector(outlet, pool, translationLang, day, activeLevels, scope);
      }, { groupDone, due });
      return;
    }
    const item = items[idx];

    let card;
    try {
      // The fixed group may still need distractors from a level disabled until tomorrow.
      card = await buildQuiz(quizType, item.word, translationLang, [item.word.level]);
    } catch (e) {
      console.error("[quiz build]", e);
      item.seenInSession = true;
      draw();
      return;
    }
    if (!isActive()) return;
    drawQuiz(outlet, item, idx, items.length, card, quizType, async (result) => {
      answers.push({ ...result, word: item.word });
      if (result.progress) item.progress = result.progress;
      item.seenInSession = true;
      draw();
    }, scope);
  };

  draw();
}

function drawQuiz(outlet, item, idx, total, card, quizType, onResult, scope) {
  const { word } = item;

  outlet.innerHTML = `
    <div class="learn-page">
      <div class="quiz">
        <div class="quiz__progress"><span>${i18n.t("quiz.progress", idx + 1, total)}</span><strong>${i18n.t(`quizType.${quizType}`)}</strong></div>
        <progress-bar value="${idx}" max="${total}"></progress-bar>
        ${wordProgress(item.progress)}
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

  bindQuizAnswer(quizEl, word, quizType, "learn", onResult, scope, item.progress);
}
