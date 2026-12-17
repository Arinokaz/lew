import * as i18n from "../services/i18n.js";
import { escapeHtml } from "../utils/html.js";
import "./icon.js";
import * as settings from "../services/settings.js";
import { postcards, postcardWord, savePostcard } from "../services/companion-memory.js";
import { toast, toastError } from "./toast.js";
import { groupProgress } from "./study-progress.js";
import { answerReview } from "./answer-review.js";

function lessonNote(completed, graded, correct) {
  const promoted = completed.filter(a => a.event === "stage-up" || a.event === "mastered").length;
  if (promoted) return i18n.t("companion.promoted", { n: promoted });
  if (!graded.length) return i18n.t("companion.viewed", { n: completed.length });
  const points = completed.reduce((sum, a) => sum + (a.pointsEarned || 0), 0);
  if (points) return i18n.t("companion.gained", { n: points });
  if (correct) return i18n.t("companion.accuracy", { n: Math.round(100 * correct / graded.length) });
  return i18n.t("companion.revisit", { n: graded.length });
}

export function showSessionResult(outlet, answers, bonus, againLabel, onAgain, onChange, { groupDone, due } = {}) {
  const completed = answers.filter(answer => !answer.skipped && !answer.unavailable && !answer.stale);
  const skipped = answers.filter(answer => answer.skipped && !answer.unavailable);
  const unheard = answers.filter(answer => answer.unavailable);
  const stale = answers.filter(answer => answer.stale);
  const graded = completed.filter(answer => !answer.studied);
  const correct = graded.filter((answer) => answer.correct && !answer.skipped).length;
  const xp = completed.reduce((total, answer) => total + (answer.xp || 0), bonus ?? 0);
  const missed = [...graded.filter(answer => !answer.correct), ...skipped];
  const perfect = graded.length > 0 && !missed.length && completed.length === answers.length;
  const recap = missed.length ? missed : completed;
  const lang = settings.get("translationLang");
  const words = recap.map(({ word, guess, skipped }) => missed.length ? `<li>${answerReview(word, skipped ? null : guess)}</li>` : `<li>
    <div><strong lang="en">${escapeHtml(word.word)}</strong> <small lang="en">${escapeHtml(word.type)}</small></div>
    <span>${escapeHtml(word.translations?.[lang] || word.translations?.ru)}</span></li>`).join("");
  const companion = settings.get("companionEnabled");
  const note = companion && completed.length ? lessonNote(completed, graded, correct) : "";
  const postcard = companion ? postcardWord(completed) : null;
  const training = answers.some(answer => ["learn", "repeat"].includes(answer.mode));
  const home = `<a href="./" data-link class="btn${onAgain && !groupDone ? " btn--ghost" : ""}">${escapeHtml(i18n.t(training ? "study.home" : "quiz.finishToday"))}</a>`;
  const nextTask = due ? `<a href="./repeat" data-link class="btn">${escapeHtml(i18n.t("dashboard.reviewCount", { count: due }))}</a>` : home;
  const actions = `<div class="session-result__actions">
    ${groupDone ? nextTask : ""}
    ${onAgain ? `<button type="button" class="btn${groupDone ? " btn--secondary" : ""}" data-action="again">${escapeHtml(againLabel)}</button>` : ""}
    ${onChange ? `<button type="button" class="btn btn--secondary" data-action="change">${escapeHtml(i18n.t("study.change"))}</button>` : ""}
  </div><div class="session-result__achievements" role="status"></div>`;
  const progress = training ? groupProgress(answers, { results: true, open: true, actions }) : actions;
  const initial = postcard?.word?.trim().charAt(0).toUpperCase();
  const letter = /^[A-Z]$/.test(initial) ? initial : "";
  const seal = `<span class="session-result__seal" aria-hidden="true"><lew-icon name="${perfect ? "sparkle" : "check"}" size="32"></lew-icon></span>`;
  outlet.innerHTML = `
    <section class="session-result" data-finish-kind="${perfect ? "perfect" : graded.length ? "finished" : "study"}">
      <div class="session-result__heading">
        <h1 class="page__title" tabindex="-1">${escapeHtml(i18n.t(perfect ? "quiz.allCorrect" : "quiz.sessionComplete"))}</h1>
        ${seal}
      </div>
      ${note ? `<div class="session-result__award">
        <div class="session-result__perch" data-companion-zone="finish" aria-hidden="true"></div>
        <p class="session-result__note"><span class="visually-hidden">${i18n.t("companion.name")}: </span>${escapeHtml(note)}</p>
        ${letter ? `<button type="button" class="companion-postcard-token" aria-controls="lesson-postcard" aria-expanded="false"
          aria-label="${escapeHtml(i18n.t("companion.savePostcard", { letter }))}">
          <span class="companion-postcard-token__paper" aria-hidden="true">${escapeHtml(letter)}</span>
          <lew-icon class="companion-postcard-token__envelope" name="letter" size="38" aria-hidden="true"></lew-icon>
          ${!postcards().length ? `<small>${escapeHtml(i18n.t("companion.saveFirst"))}</small>` : ""}
        </button>` : ""}
      </div>` : ""}
      ${letter ? `<p class="companion-postcard-reveal" id="lesson-postcard" tabindex="-1" hidden>
        <small>${escapeHtml(i18n.t("companion.dailyPostcard"))}</small>
        <span class="visually-hidden">${escapeHtml(i18n.t("companion.postcardSaved"))}. </span>
        <strong lang="en">${escapeHtml(postcard.word)}</strong> · ${escapeHtml(postcard.translations?.[lang] || postcard.translations?.ru)}
      </p>` : ""}
      <div class="session-result__metrics">
        <div><strong>${graded.length ? `${correct} / ${graded.length}` : completed.length}</strong>
          <span>${escapeHtml(i18n.t(graded.length ? "quiz.correctLabel" : "quiz.viewedLabel"))}</span></div>
        <div><strong>${escapeHtml(i18n.t("quiz.xpEarned", xp))}</strong>
          ${bonus ? `<span>${escapeHtml(i18n.t("quiz.sessionBonus", { bonus }))}</span>` : ""}</div>
      </div>
      ${bonus === null ? `<p role="alert">${escapeHtml(i18n.t("quiz.bonusFailed"))}</p>` : ""}
      ${missed.length ? `<button class="btn btn--ghost" type="button" data-action="recap">${i18n.t("quiz.revisitWords")} · ${missed.length}</button>` : ""}
      ${progress}
      ${[[skipped, "skipped"], [unheard, "audioSkipped"], [stale, "stale"]].map(([list, key]) =>
        list.length ? `<p class="text-muted">${escapeHtml(i18n.t(`quiz.${key}`, { count: list.length }))}</p>` : "").join("")}
      ${words ? `<details class="result-recap">
        <summary>${i18n.t(missed.length ? "quiz.revisitWords" : "quiz.sessionWords")} <span>${recap.length}</span></summary>
        <ul>${words}</ul>
      </details>` : ""}
      ${groupDone && !due ? "" : home}
    </section>`;
  outlet.closest("app-shell")?.querySelector("toast-stack")?.collectAchievements(outlet.querySelector(".session-result__achievements"));
  outlet.querySelector("h1").focus({ preventScroll: true });
  if (window.scrollY) window.scrollTo({ top: 0, behavior: "instant" });
  outlet.querySelector('[data-action="change"]')?.addEventListener("click", onChange, { once: true });
  outlet.querySelector('[data-action="recap"]')?.addEventListener("click", () => {
    const recap = outlet.querySelector(".result-recap");
    recap.open = true;
    recap.querySelector("summary").focus({ preventScroll: true });
    recap.scrollIntoView({ block: "start" });
  });
  const token = outlet.querySelector(".companion-postcard-token");
  token?.addEventListener("click", async () => {
    if (token.hasAttribute("aria-busy")) return;
    token.setAttribute("aria-busy", "true");
    let result;
    try {
      result = await savePostcard(postcard.id);
    } catch {
      result = "failed";
    } finally {
      token.removeAttribute("aria-busy");
    }
    if (!token.isConnected) return;
    if (result === "already-saved") {
      token.hidden = true;
      outlet.querySelector("h1").focus();
      toast(i18n.t("companion.postcardAlreadySaved"));
      return;
    }
    if (result !== "saved") {
      toastError(i18n.t("companion.postcardSaveError"));
      return;
    }
    const note = outlet.querySelector("#lesson-postcard");
    token.setAttribute("aria-label", i18n.t("companion.postcardSaved"));
    token.setAttribute("aria-expanded", "true");
    token.disabled = true;
    note.hidden = false;
    note.focus();
  });
  outlet.querySelector('[data-action="again"]')?.addEventListener("click", onAgain, { once: true });
}
