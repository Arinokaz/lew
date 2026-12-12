import * as i18n from "../services/i18n.js";
import { escapeHtml } from "../utils/html.js";
import "./icon.js";
import * as settings from "../services/settings.js";
import { rememberLesson } from "../services/companion-memory.js";

export function showSessionResult(outlet, answers, bonus, againLabel, onAgain) {
  const graded = answers.filter((answer) => !answer.studied);
  const correct = graded.filter((answer) => answer.correct && !answer.skipped).length;
  const xp = answers.reduce((total, answer) => total + (answer.xp || 0), bonus);
  const missed = graded.filter(answer => !answer.correct || answer.skipped);
  const perfect = graded.length > 0 && !missed.length;
  const recap = missed.length ? missed : answers;
  const lang = settings.get("translationLang");
  const words = recap.map(({ word }) => `<li>
    <div><strong lang="en">${escapeHtml(word.word)}</strong> <small lang="en">${escapeHtml(word.type)}</small></div>
    <span>${escapeHtml(word.translations?.[lang] || word.translations?.ru)}</span></li>`).join("");
  // Keep the souvenir in the result's normal flow, even for long headwords.
  const postcard = settings.get("companionEnabled") && rememberLesson(answers);
  const souvenir = postcard || answers[Math.floor(Math.random() * answers.length)]?.word;
  outlet.innerHTML = `
    <section class="session-result" data-finish-kind="${perfect ? "perfect" : graded.length ? "finished" : "study"}">
      <div data-companion-zone="finish"><span class="session-result__seal" aria-hidden="true"><lew-icon name="${perfect ? "sparkle" : "check"}" size="32"></lew-icon></span></div>
      <h1 class="page__title" tabindex="-1">${escapeHtml(i18n.t(perfect ? "quiz.allCorrect" : "quiz.sessionComplete"))}</h1>
      ${souvenir && (postcard || Math.random() < 0.4) ? `<p class="companion-souvenir" hidden>
        <strong lang="en">${escapeHtml(souvenir.word)}</strong> · ${escapeHtml(souvenir.translations?.[lang] || souvenir.translations?.ru)}
        <small lang="en"></small>
      </p>` : ""}
      <div class="session-result__metrics">
        <div><strong>${graded.length ? `${correct} / ${graded.length}` : answers.length}</strong>
          <span>${escapeHtml(i18n.t(graded.length ? "quiz.correctLabel" : "quiz.viewedLabel"))}</span></div>
        <div><strong>${escapeHtml(i18n.t("quiz.xpEarned", xp))}</strong>
          <span>${escapeHtml(i18n.t("quiz.sessionBonus", { bonus }))}</span></div>
      </div>
      ${words ? `<details class="result-recap">
        <summary>${i18n.t(missed.length ? "quiz.revisitWords" : "quiz.sessionWords")} <span>${recap.length}</span></summary>
        <ul>${words}</ul>
      </details>` : ""}
      <a href="/" data-link class="btn">${escapeHtml(i18n.t("quiz.finishToday"))}</a>
      ${onAgain ? `<button type="button" class="btn btn--secondary" data-action="again">${escapeHtml(againLabel)}</button>` : ""}
    </section>`;
  outlet.querySelector("h1").focus();
  outlet.querySelector('[data-action="again"]')?.addEventListener("click", onAgain, { once: true });
}
