import * as i18n from "./services/i18n.js";
import { escapeHtml } from "./utils/html.js";
import { pointsForQuizType, PREVIEW_QUIZ_TYPE } from "./services/srs.js";
import * as storage from "./services/storage.js";

export function pace(points, size) {
  const seconds = { 5: 7, 10: 16, 20: 24 }[points];
  return i18n.t(`study.pace${points}`, { min: Math.max(1, Math.ceil(size * seconds / 60)) });
}

export function renderQuizSelector({ items, poolSize, prefix = "", withPreview = false, mastered = 0, secured = false }) {
  const previous = storage.getString(`exercise.${prefix}`);
  const quickType = items.includes(previous) ? previous : items[0];
  const pointsApply = !secured && mastered < poolSize;
  const previewCta = withPreview
    ? `<button class="quiz-selector__preview" data-type="${PREVIEW_QUIZ_TYPE}" type="button" aria-label="${escapeHtml(i18n.t("quiz.previewCta"))}">
        <span class="quiz-selector__preview-icon"><lew-icon name="dictionary" size="22"></lew-icon></span>
        <span class="quiz-selector__preview-text">
          <span class="quiz-selector__preview-title">${escapeHtml(i18n.t("quiz.previewCta"))}</span>
          <span class="quiz-selector__preview-hint">${escapeHtml(i18n.t("quiz.previewCtaHint"))}</span>
        </span>
        ${pointsApply ? `<span class="quiz-selector__preview-pts">+${pointsForQuizType(PREVIEW_QUIZ_TYPE)}</span>` : ""}
      </button>`
    : "";
  const exercises = [
    { points: 5, label: "chooseAnswer" },
    { points: 10, label: "buildAnswer" },
    { points: 20, label: "writeAnswer" },
  ].map(({ points, label }) => {
    const types = items.filter((type) => pointsForQuizType(type) === points);
    if (!types.length) return "";
    return `
      <section class="exercise-group" aria-labelledby="group-${label}">
        <div class="exercise-group__head">
          <h2 id="group-${label}">${escapeHtml(i18n.t(`quiz.${label}`))}</h2>
          ${pointsApply ? `<span>${escapeHtml(i18n.t("quiz.pointsPerAnswer", { points }))}</span>` : ""}
        </div>
        <p class="exercise-pace">${escapeHtml(pace(points, poolSize))}</p>
        <div class="quiz-selector">
          ${types.map((type) => `
            <button class="btn quiz-selector__btn" data-type="${type}" type="button">
              <span class="quiz-selector__title">${escapeHtml(i18n.t(`quizType.${type}`))}</span>
              <lew-icon name="arrowRight" size="16"></lew-icon>
            </button>`).join("")}
        </div>
      </section>`;
  }).join("");
  return `
    <h1 class="page__title" data-companion-zone="exercises">${escapeHtml(i18n.t(`${prefix}.title`))}</h1>
    <p class="page__subtitle">${escapeHtml(i18n.t(`${prefix}.chooseQuiz`, { count: poolSize }))}</p>
    <div class="exercise-start" data-mode="${escapeHtml(prefix)}">
      ${mastered ? `<p>${escapeHtml(i18n.t("study.longHint"))}</p>` : ""}
      ${secured ? `<p>${escapeHtml(i18n.t("study.secured"))}</p>` : ""}
      ${mastered && pointsApply ? `<p class="exercise-pace">${escapeHtml(i18n.t("study.mixed"))}</p>` : ""}
      <button class="exercise-start__quick" data-type="${escapeHtml(quickType)}" type="button">
        <span><small>${i18n.t(previous === quickType ? "quiz.lastExercise" : "quiz.quickStart")}</small>
        <strong>${escapeHtml(i18n.t(`quizType.${quickType}`))}</strong>
        <small>${pointsApply ? `+${pointsForQuizType(quickType)} · ` : ""}${escapeHtml(pace(pointsForQuizType(quickType), poolSize))}</small></span>
        <lew-icon name="arrowRight" size="24"></lew-icon>
      </button>
      ${previewCta}
      ${withPreview && !mastered && !secured ? `<p class="exercise-pace">${escapeHtml(i18n.t("study.rule"))}</p>` : ""}
      <details class="exercise-start__catalog">
        <summary>${i18n.t("quiz.allExercises")} <span>${items.length}</span></summary>
        ${exercises}
      </details>
    </div>
  `;
}

export function bindQuizSelector(host, onSelect) {
  host.querySelectorAll("[data-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const type = btn.getAttribute("data-type");
      if (type !== PREVIEW_QUIZ_TYPE) storage.set(`exercise.${btn.closest("[data-mode]").dataset.mode}`, type);
      window.scrollTo({ top: 0, behavior: "instant" });
      onSelect(type);
    });
  });
}
