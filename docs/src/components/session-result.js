import * as i18n from "../services/i18n.js";
import { escapeHtml } from "../utils/html.js";
import "./icon.js";
import * as settings from "../services/settings.js";
import { postcardWord, savePostcard } from "../services/companion-memory.js";
import { toast, toastError } from "./toast.js";

export function showSessionResult(outlet, answers, bonus, againLabel, onAgain) {
  const completed = answers.filter(answer => !answer.unavailable);
  const graded = completed.filter(answer => !answer.studied);
  const correct = graded.filter((answer) => answer.correct && !answer.skipped).length;
  const xp = answers.reduce((total, answer) => total + (answer.xp || 0), bonus);
  const missed = graded.filter(answer => !answer.correct || answer.skipped);
  const perfect = graded.length > 0 && !missed.length;
  const recap = missed.length ? missed : completed;
  const lang = settings.get("translationLang");
  const words = recap.map(({ word }) => `<li>
    <div><strong lang="en">${escapeHtml(word.word)}</strong> <small lang="en">${escapeHtml(word.type)}</small></div>
    <span>${escapeHtml(word.translations?.[lang] || word.translations?.ru)}</span></li>`).join("");
  const postcard = settings.get("companionEnabled") ? postcardWord(answers) : null;
  const initial = postcard?.word?.trim().charAt(0).toUpperCase();
  const letter = /^[A-Z]$/.test(initial) ? initial : "";
  const seal = `<span class="session-result__seal" aria-hidden="true"><lew-icon name="${perfect ? "sparkle" : "check"}" size="32"></lew-icon></span>`;
  outlet.innerHTML = `
    <section class="session-result" data-finish-kind="${perfect ? "perfect" : graded.length ? "finished" : "study"}">
      <h1 class="page__title" tabindex="-1">${escapeHtml(i18n.t(perfect ? "quiz.allCorrect" : "quiz.sessionComplete"))}</h1>
      ${letter ? `<div class="session-result__award">
        ${seal}
        <div class="session-result__perch" data-companion-zone="finish" aria-hidden="true"></div>
        <button type="button" class="companion-postcard-token" aria-controls="lesson-postcard" aria-expanded="false"
          aria-label="${escapeHtml(i18n.t("companion.savePostcard", { letter }))}">
          <span class="companion-postcard-token__paper" aria-hidden="true">${escapeHtml(letter)}</span>
          <lew-icon class="companion-postcard-token__envelope" name="letter" size="38" aria-hidden="true"></lew-icon>
        </button>
      </div>` : `<div data-companion-zone="finish">${seal}</div>`}
      ${letter ? `<p class="companion-postcard-reveal" id="lesson-postcard" tabindex="-1" hidden>
        <small>${escapeHtml(i18n.t("companion.dailyPostcard"))}</small>
        <span class="visually-hidden">${escapeHtml(i18n.t("companion.postcardSaved"))}. </span>
        <strong lang="en">${escapeHtml(postcard.word)}</strong> · ${escapeHtml(postcard.translations?.[lang] || postcard.translations?.ru)}
      </p>` : ""}
      <div class="session-result__metrics">
        <div><strong>${graded.length ? `${correct} / ${graded.length}` : completed.length}</strong>
          <span>${escapeHtml(i18n.t(graded.length ? "quiz.correctLabel" : "quiz.viewedLabel"))}</span></div>
        <div><strong>${escapeHtml(i18n.t("quiz.xpEarned", xp))}</strong>
          <span>${escapeHtml(i18n.t("quiz.sessionBonus", { bonus }))}</span></div>
      </div>
      ${completed.length < answers.length ? `<p class="text-muted">${escapeHtml(i18n.t("quiz.audioSkipped", { count: answers.length - completed.length }))}</p>` : ""}
      ${words ? `<details class="result-recap">
        <summary>${i18n.t(missed.length ? "quiz.revisitWords" : "quiz.sessionWords")} <span>${recap.length}</span></summary>
        <ul>${words}</ul>
      </details>` : ""}
      <a href="/" data-link class="btn">${escapeHtml(i18n.t("quiz.finishToday"))}</a>
      ${onAgain ? `<button type="button" class="btn btn--secondary" data-action="again">${escapeHtml(againLabel)}</button>` : ""}
    </section>`;
  outlet.querySelector("h1").focus();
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
