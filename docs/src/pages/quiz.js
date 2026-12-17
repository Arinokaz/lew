import db, { getPracticeIds, isImported } from "../services/db.js";
import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import { CEFR_LEVELS } from "../services/settings.js";
import { buildQuiz, QUIZ_TYPES } from "../services/quiz-factory.js";
import { setQuizActive } from "../quiz-state.js";
import { bindQuizAnswer, finishQuiz, quizScope } from "../quiz-session.js";
import { showSessionResult } from "../components/session-result.js";
import { toastError } from "../components/toast.js";
import { escapeHtml } from "../services/quiz-factory.js";
import { shuffle } from "../services/random.js";
import { pointsForQuizType } from "../services/srs.js";
import { pace } from "../quiz-selector.js";
import { phraseFor } from "../services/phrases.js";
import { topicFilter } from "../components/phrase.js";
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
        ${topicFilter()}
        <label class="dictionary__field">${i18n.t("quiz.chooseType")}
          <select name="exercise">${QUIZ_TYPES.map(k => `<option value="${k}">${escapeHtml(quizTypeLabel(k))}</option>`).join("")}</select>
        </label>
        <label class="dictionary__field">${i18n.t("quiz.wordCount")}
          <select name="size">${PRACTICE_SIZES.map(size => `<option value="${size}">${size}</option>`).join("")}</select>
        </label>
        <output class="exercise-pace"></output>
        <p class="text-muted" role="status" hidden></p>
        <button class="btn btn--large btn--block" id="start" type="submit">
          ${escapeHtml(i18n.t("quiz.start"))}
        </button>
      </form>
    </div>
  `;

  const startBtn = outlet.querySelector("#start");

  const form = outlet.querySelector("form");
  const setup = form.closest(".quiz-page");
  const notice = form.querySelector('[role="status"]');
  const { level, pool, topic } = form.elements;
  let counting = false;
  let starting = false;
  const updatePace = () => {
    if (counting || starting) return;
    const requested = Number(form.elements.size.value);
    const available = topic.selectedOptions[0].dataset.count;
    const size = Math.min(requested, Number(available ?? requested));
    notice.hidden = size > 0;
    startBtn.disabled = !size;
    notice.textContent = size ? "" : i18n.t("quiz.empty");
    form.querySelector("output").value = size
      ? i18n.t("study.round", { n: size, pace: pace(pointsForQuizType(form.elements.exercise.value), size) }) : "";
  };
  let revision = 0;
  async function updateCounts() {
    const current = ++revision;
    counting = true;
    startBtn.disabled = true;
    notice.hidden = true;
    form.querySelector("output").value = i18n.t("common.loading");
    try {
      const ids = await getPracticeIds(level.value, pool.value === "mastered");
      if (!active || current !== revision || !form.isConnected) return;
      const counts = new Map([["", ids.length]]);
      for (const id of ids) {
        const key = phraseFor(id)?.topic;
        if (key) counts.set(key, (counts.get(key) || 0) + 1);
      }
      for (const option of topic.options) {
        const label = option.value ? i18n.t(`dictionary.topics.${option.value}`) : i18n.t("dictionary.all");
        const count = counts.get(option.value) || 0;
        option.dataset.count = count;
        option.textContent = `${label} (${count})`;
      }
    } catch (error) {
      if (active && current === revision) {
        for (const option of topic.options) delete option.dataset.count;
        toastError(i18n.t("common.loadError"));
      }
    } finally {
      if (active && current === revision) {
        counting = false;
        updatePace();
      }
    }
  }
  updateCounts();
  level.addEventListener("change", updateCounts);
  pool.addEventListener("change", updateCounts);
  form.addEventListener("change", updatePace);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!active || startBtn.disabled) return;
    starting = true;
    startBtn.disabled = true;
    const { exercise, size, topic: selectedTopic, level: band, pool: range } = Object.fromEntries(new FormData(form));
    const requestedSize = Number(size);
    const limit = PRACTICE_SIZES.includes(requestedSize) ? requestedSize : PRACTICE_SIZES[0];
    try {
      const scope = await quizScope(() => active);
      let ids = await getPracticeIds(band, range === "mastered");
      if (selectedTopic) ids = ids.filter(id => phraseFor(id)?.topic === selectedTopic);
      const words = (await db.words.bulkGet(shuffle(ids).slice(0, limit))).filter(Boolean);
      if (!active) return;
      if (!words.length) {
        await updateCounts();
        return;
      }
      setQuizActive(true);
      window.scrollTo({ top: 0, behavior: "instant" });
      await runSession(outlet, words, settings.get("translationLang"), exercise, scope, () => {
        if (!active) return;
        outlet.replaceChildren(setup);
        window.scrollTo({ top: 0, behavior: "instant" });
        level.focus({ preventScroll: true });
        updateCounts();
      });
    } catch (error) {
      console.error("[quiz]", error);
      if (active) {
        toastError(i18n.t("common.error"));
        router.replace("/quiz", { force: true });
      }
    } finally {
      if (active) {
        starting = false;
        updatePace();
        setQuizActive(false);
      }
    }
  });

  return cleanup;
}

async function runSession(outlet, queue, translationLang, forcedType, scope, onAgain) {
  const { isActive, generation } = scope;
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
    const result = await new Promise(resolve => drawQuiz(outlet, idx, queue.length, card, item, quizType, resolve, scope));
    if (!isActive()) return;
    answers.push({ ...result, word: item });
  }
  if (!isActive()) return;
  const bonus = await finishQuiz(answers, start, generation);
  if (isActive()) showSessionResult(outlet, answers, bonus, i18n.t("quiz.newPractice"), onAgain);
}

function drawQuiz(outlet, idx, total, card, word, quizType, onResult, scope) {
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

  bindQuizAnswer(quizEl, word, quizType, "practice", onResult, scope);
}
