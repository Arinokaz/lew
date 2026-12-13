import db, { isImported } from "../services/db.js";
import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import { CEFR_LEVELS } from "../services/settings.js";
import { buildQuiz, QUIZ_TYPES } from "../services/quiz-factory.js";
import { addSessionBonus } from "../services/stats.js";
import { setQuizActive } from "../quiz-state.js";
import { bindQuizAnswer } from "../quiz-session.js";
import { showSessionResult } from "../components/session-result.js";
import { toastError } from "../components/toast.js";
import { escapeHtml } from "../services/quiz-factory.js";
import { shuffle } from "../services/random.js";
import "../components/quiz-choice.js";
import "../components/quiz-letters.js";
import "../components/quiz-input.js";
import "../components/quiz-cloze.js";
import "../components/progress-bar.js";
import "../components/icon.js";

const PRACTICE_SIZES = [5, 10, 15, 20];

function quizTypeLabel(key) {
  return i18n.t(`quizType.${key}`);
}

export async function mount(outlet) {
  document.title = `LEW — ${i18n.t("quiz.title")}`;

  if (!(await isImported())) {
    router.replace("/onboarding");
    return () => {};
  }

  let active = true;
  const cleanup = () => {
    active = false;
    if (outlet.isConnected) setQuizActive(false);
  };

  outlet.innerHTML = `
    <div class="quiz-page">
      <h1 class="page__title" data-companion-zone="practice">${escapeHtml(i18n.t("quiz.title"))}</h1>

      <p class="page__subtitle">${escapeHtml(i18n.t("quiz.practiceHint"))}</p>
      <form class="card practice-form">
        <label class="dictionary__field">${i18n.t("dictionary.level")}
          <select name="level"><option value="all">${i18n.t("dictionary.all")}</option>
            ${CEFR_LEVELS.map(l => `<option>${l}</option>`).join("")}
          </select>
        </label>
        <label class="dictionary__field">${i18n.t("quiz.wordPool")}
          <select name="pool"><option value="all">${i18n.t("dictionary.all")}</option>
            <option value="mastered">${i18n.t("dictionary.mastered")}</option>
          </select>
        </label>
        <label class="dictionary__field">${i18n.t("quiz.chooseType")}
          <select name="exercise">${QUIZ_TYPES.map(k => `<option value="${k}">${escapeHtml(quizTypeLabel(k))}</option>`).join("")}</select>
        </label>
        <label class="dictionary__field">${i18n.t("quiz.wordCount")}
          <select name="size">${PRACTICE_SIZES.map(size => `<option value="${size}">${size}</option>`).join("")}</select>
        </label>
        <p class="text-muted" role="status" hidden></p>
        <button class="btn btn--large btn--block" id="start" type="submit">
          ${escapeHtml(i18n.t("quiz.start"))}
        </button>
      </form>
    </div>
  `;

  const startBtn = outlet.querySelector("#start");

  const form = outlet.querySelector("form");
  const notice = form.querySelector('[role="status"]');
  form.addEventListener("change", () => { notice.hidden = true; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!active || startBtn.disabled) return;
    startBtn.disabled = true;
    const { level, pool, exercise, size } = Object.fromEntries(new FormData(form));
    const requestedSize = Number(size);
    const limit = PRACTICE_SIZES.includes(requestedSize) ? requestedSize : PRACTICE_SIZES[0];
    try {
      let ids = level === "all" ? await db.words.toCollection().primaryKeys()
        : await db.words.where("level").equals(level).primaryKeys();
      if (pool === "mastered") {
        const mastered = new Set(await db.progress.where("points").aboveOrEqual(100).primaryKeys());
        ids = ids.filter(id => mastered.has(id));
      }
      const words = (await db.words.bulkGet(shuffle(ids).slice(0, limit))).filter(Boolean);
      if (!active) return;
      if (!words.length) {
        notice.hidden = false;
        notice.textContent = i18n.t("quiz.empty");
        return;
      }
      setQuizActive(true);
      await runSession(outlet, words, settings.get("translationLang"), exercise, () => active);
    } catch (error) {
      console.error("[quiz]", error);
      if (active) {
        toastError(i18n.t("common.error"));
        router.replace("/quiz", { force: true });
      }
    } finally {
      if (active) {
        startBtn.disabled = false;
        setQuizActive(false);
      }
    }
  });

  return cleanup;
}

async function runSession(outlet, queue, translationLang, forcedType, isActive) {
  const answers = [];
  const start = Date.now();

  for (let idx = 0; idx < queue.length; idx++) {
    if (!isActive()) return;
    const item = queue[idx];
    const quizType = forcedType || "en-to-l1";
    let card;
    try {
      card = await buildQuiz(quizType, item, translationLang);
    } catch (e) {
      console.error("[free quiz build]", e);
      continue;
    }
    if (!isActive()) return;
    const result = await new Promise(resolve => drawQuiz(outlet, idx, queue.length, card, item, quizType, resolve, isActive));
    if (!isActive()) return;
    answers.push({ ...result, word: item });
  }
  if (!isActive()) return;
  const bonus = answers.some(answer => !answer.unavailable) ? 25 : 0;
  if (bonus) await addSessionBonus(bonus, Math.max(1, Math.round((Date.now() - start) / 60000)));
  if (isActive()) showSessionResult(outlet, answers, bonus, i18n.t("learn.repeatSession"), () => router.replace("/quiz", { force: true }));
}

function drawQuiz(outlet, idx, total, card, word, quizType, onResult, isActive) {
  outlet.innerHTML = `
    <div class="quiz-page">
      <div class="quiz">
        <div class="quiz__progress"><span>${escapeHtml(i18n.t("quiz.progress", idx + 1, total))}</span><strong>${escapeHtml(quizTypeLabel(quizType))}</strong></div>
        <progress-bar value="${idx}" max="${total}"></progress-bar>
        <div id="quiz-mount"><div data-companion-zone="lesson" aria-hidden="true"></div></div>
      </div>
    </div>
  `;
  const mountEl = outlet.querySelector("#quiz-mount");
  const quizEl = document.createElement(card.tag);
  quizEl.feedbackWord = word;
  for (const [k, v] of Object.entries(card.attrs)) {
    if (v === true) quizEl.setAttribute(k, "");
    else if (v !== false && v != null) quizEl.setAttribute(k, String(v));
  }
  mountEl.appendChild(quizEl);

  bindQuizAnswer(quizEl, word, quizType, "practice", onResult, isActive);
}
