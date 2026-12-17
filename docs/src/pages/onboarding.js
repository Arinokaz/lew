import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import { isImported } from "../services/db.js";
import { toastError } from "../components/toast.js";
import { bindBackupImport } from "../components/backup-action.js";
import "../components/progress-bar.js";

const STEPS = ["welcome", "lang-ui", "lang-tr", "level", "norm", "import", "done"];

export async function mount(outlet) {
  if (router.currentPath() === "/onboarding" && await isImported()) {
    router.replace("/");
    return () => {};
  }

  document.title = i18n.t("onboarding.title");
  let mounted = true;
  const cleanup = () => { mounted = false; };

  const state = {
    step: 0,
    uiLang: settings.get("uiLang"),
    translationLang: settings.get("translationLang"),
    dailyNorm: settings.get("dailyNorm"),
    level: settings.get("activeLevels")[0] || "A1",
    importProgress: 0,
    importError: null,
  };

  let renderedStep;
  const render = () => {
    if (!mounted) return;
    outlet.innerHTML = renderStep(state);
    bindStep(outlet, state, render, advance, back);
    const view = `${state.step}:${state.placement?.index ?? (state.suggestion ? "result" : "")}`;
    if (renderedStep !== undefined && renderedStep !== view) {
      const heading = outlet.querySelector("h1");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    }
    renderedStep = view;
  };

  const advance = async () => {
    if (state.step >= STEPS.length - 1) return;
    const nextStep = state.step + 1;
    if (STEPS[nextStep] === "import") {
      state.step = nextStep;
      render();
      await runImport(state, render);
    } else {
      state.step = nextStep;
      render();
    }
  };

  const back = () => {
    if (state.step > 0) {
      state.step -= 1;
      render();
    }
  };

  render();

  return cleanup;
}

function renderStepIndicators(state) {
  const items = STEPS.map((_, i) => {
    const cls = i < state.step ? "onboarding-step--done" : i === state.step ? "onboarding-step--active" : "";
    return `<span class="onboarding-step ${cls}" aria-hidden="true"></span>`;
  }).join("");
  return `<div class="onboarding__step-head" data-companion-zone="setup-step">
    <span>Oxford 5000</span>
    <span>${i18n.t("onboarding.stepCount", { step: state.step + 1, total: STEPS.length })}</span>
  </div><div class="onboarding-steps" aria-hidden="true">${items}</div>`;
}

function renderStep(state) {
  const step = STEPS[state.step];
  const indicators = renderStepIndicators(state);
  switch (step) {
    case "welcome":
      return `
        <div class="onboarding onboarding--welcome">
          ${indicators}
          <div class="onboarding__welcome">
            <h1 class="page__title" data-companion-zone="welcome">${i18n.t("onboarding.welcome")}</h1>
            <p class="page__subtitle">${i18n.t("onboarding.description")}</p>
            <details class="sample-card">
              <summary><small>${i18n.t("onboarding.sample")}</small>
                <strong lang="en">curious</strong>
                <span>${i18n.t("onboarding.turnCard")} <lew-icon name="repeat" size="16"></lew-icon></span>
              </summary>
              <p lang="${state.translationLang === "ua" ? "uk" : "ru"}">${state.translationLang === "ua" ? "допитливий" : "любопытный"}</p>
            </details>
            <button class="btn btn--large btn--block" data-action="next" type="button">
              ${i18n.t("onboarding.setUp")}
            </button>
            <button type="button" class="btn btn--ghost btn--block" id="btn-import">${i18n.t("onboarding.restore")}</button>
            <input type="file" id="file-import" accept="application/json" hidden />
            <details class="onboarding__about">
              <summary>${i18n.t("onboarding.about")}</summary>
              <p>${i18n.t("onboarding.exercises")}</p>
              <p>${i18n.t("onboarding.offline")}</p>
            </details>
          </div>
        </div>
      `;
    case "lang-ui": {
      const langs = ["ru", "ua", "en"];
      return `
        <div class="onboarding">
          ${indicators}
          <h1 class="page__title">${i18n.t("onboarding.stepLangUI")}</h1>
          <div class="onboarding__choices">
            ${langs
              .map(
                (l) => `
              <button class="btn onboarding__choice" aria-pressed="${state.uiLang === l}" data-lang="${l}" type="button">
                ${i18n.t(`langs.${l}`)}
              </button>
            `
              )
              .join("")}
          </div>
          <div class="row row--between mt-5">
            <button class="btn btn--ghost" data-action="back" type="button">${i18n.t("onboarding.back")}</button>
            <button class="btn" data-action="next" type="button">${i18n.t("onboarding.next")}</button>
          </div>
        </div>
      `;
    }
    case "lang-tr": {
      const langs = ["ru", "ua"];
      return `
        <div class="onboarding">
          ${indicators}
          <h1 class="page__title">${i18n.t("onboarding.stepLangTr")}</h1>
          <div class="onboarding__choices">
            ${langs
              .map(
                (l) => `
              <button class="btn onboarding__choice" aria-pressed="${state.translationLang === l}" data-lang="${l}" type="button">
                ${i18n.t(`langs.${l}`)}
              </button>
            `
              )
              .join("")}
          </div>
          <div class="row row--between mt-5">
            <button class="btn btn--ghost" data-action="back" type="button">${i18n.t("onboarding.back")}</button>
            <button class="btn" data-action="next" type="button">${i18n.t("onboarding.next")}</button>
          </div>
        </div>
      `;
    }
    case "level": {
      const { placement, suggestion } = state;
      const card = placement?.cards[placement.index];
      if (card) return `
        <div class="onboarding onboarding--level">
          ${indicators}
          <p>${i18n.t("study.probe")} · ${placement.index + 1}/${placement.cards.length}</p>
          <h1 class="page__title" lang="en">${escapeHtml(card.word)}</h1>
          <div class="onboarding__choices">
            ${card.options.map((option, i) => `<button class="btn onboarding__choice" data-probe="${i}" type="button" lang="${state.translationLang === "ua" ? "uk" : "ru"}">${escapeHtml(option.text)}</button>`).join("")}
            <button type="button" class="btn btn--secondary" data-probe="-1">${i18n.t("study.notSure")}</button>
          </div>
          <button type="button" class="btn btn--ghost" data-manual>${i18n.t("study.manual")}</button>
        </div>`;
      if (suggestion) {
        const { level, correct, total, scores } = suggestion;
        const reason = level === "C1" ? "allKnown" : scores[level] === 0 ? "newBand" : "mixedBand";
        return `
          <div class="onboarding onboarding--level">
            ${indicators}
            <h1 class="page__title">${i18n.t("study.suggestion", { level })}</h1>
            <div class="placement-score">
              <strong>${i18n.t("study.probeScore", { correct, total })}</strong>
              <dl>${Object.entries(scores).map(([band, n]) =>
                `<div><dt>${band}</dt><dd>${n}/2</dd></div>`).join("")}</dl>
            </div>
            <p>${i18n.t(`study.${reason}`, { level })}</p>
            <p class="text-muted">${i18n.t("study.probeHint")}</p>
            <button type="button" class="btn" data-action="next">${i18n.t("study.useLevel", { level })}</button>
            <button type="button" class="btn btn--secondary" data-manual>${i18n.t("study.manual")}</button>
          </div>`;
      }
      return `
        <div class="onboarding onboarding--level">
          ${indicators}
          <h1 class="page__title">${i18n.t("study.startLevel")}</h1>
          <p class="text-muted">${i18n.t("study.levelHint")}</p>
          <button class="btn btn--secondary" data-placement type="button">${i18n.t("study.check")}</button>
          <div class="onboarding__choices">
            ${settings.CEFR_LEVELS.map(level => `<button type="button" class="btn onboarding__choice level-choice" data-level="${level}" aria-pressed="${level === state.level}">
              <span><strong>${level}</strong> · ${i18n.t(`study.${level}`)}</span></button>`).join("")}
          </div>
          <div class="row row--between">
            <button class="btn btn--ghost" data-action="back" type="button">${i18n.t("onboarding.back")}</button>
            <button class="btn" data-action="next" type="button">${i18n.t("onboarding.next")}</button>
          </div>
        </div>`;
    }
    case "norm": {
      const opts = settings.DAILY_NORM_OPTIONS;
      return `
        <div class="onboarding">
          ${indicators}
          <h1 class="page__title">${i18n.t("onboarding.stepNorm")}</h1>
          <p class="text-muted">${i18n.t("study.normHint")}</p>
          <div class="segmented" role="radiogroup" data-norm-group>
            ${opts
              .map(
                (n) => `
              <button class="segmented__btn ${state.dailyNorm === n ? "segmented__btn--active" : ""}" data-norm="${n}" type="button" role="radio" aria-checked="${state.dailyNorm === n}">
                ${n}
              </button>
            `
              )
              .join("")}
          </div>
          <div class="row row--between mt-5">
            <button class="btn btn--ghost" data-action="back" type="button">${i18n.t("onboarding.back")}</button>
            <button class="btn" data-action="next" type="button">${i18n.t("onboarding.next")}</button>
          </div>
        </div>
      `;
    }
    case "import":
      return `
        <div class="onboarding onboarding--import">
          ${indicators}
          <h1 class="page__title">${i18n.t("onboarding.stepImport")}</h1>
          <progress-bar value="${state.importProgress}" max="100"></progress-bar>
          <div class="text-center text-muted mt-3">
            ${i18n.t("onboarding.importProgress")}: ${state.importProgress}%
          </div>
          ${
            state.importError
               ? `<div class="text-error" role="alert">${escapeHtml(state.importError)}</div>
                  <button class="btn" type="button" data-action="retry">${i18n.t("common.retry")}</button>`
              : ""
          }
        </div>
      `;
    case "done":
      return `
        <div class="onboarding">
          ${indicators}
          <div class="empty-state onboarding__finish">
            <div class="companion-bay" data-companion-zone="imported"><span class="onboarding__mark"><lew-icon name="check" size="32"></lew-icon></span></div>
            <h1 class="page__title">${i18n.t("onboarding.importSuccess")}</h1>
            <button class="btn btn--large btn--block" data-action="finish" type="button">
              ${i18n.t("onboarding.start")}
            </button>
          </div>
        </div>
      `;
    default:
      return `<div>Unknown step</div>`;
  }
}

function bindStep(outlet, state, render, advance, back) {
  if (state.step === 0) bindBackupImport(outlet, () => router.replace("/", { force: true }));
  outlet.querySelectorAll("[data-level]").forEach(btn => btn.addEventListener("click", () => {
    state.level = btn.dataset.level;
    render();
    outlet.querySelector(`[data-level="${state.level}"]`).focus();
  }));
  outlet.querySelector("[data-placement]")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { startPlacement } = await import("../services/learning-card.js");
      if (!outlet.contains(button)) return;
      state.placement = startPlacement(state.translationLang);
      render();
    } catch {
      button.disabled = false;
      toastError(i18n.t("common.loadError"));
    }
  });
  outlet.querySelector("[data-manual]")?.addEventListener("click", () => {
    state.placement = null;
    state.suggestion = null;
    render();
  });
  outlet.querySelectorAll("[data-probe]").forEach(btn => btn.addEventListener("click", () => {
    state.suggestion = state.placement.answer(Number(btn.dataset.probe));
    if (state.suggestion) {
      state.placement = null;
      state.level = state.suggestion.level;
    }
    render();
  }));
  outlet.querySelector("[data-action='retry']")?.addEventListener("click", () => {
    state.importError = null;
    state.importProgress = 0;
    render();
    runImport(state, render);
  });
  outlet.querySelectorAll("[data-action='next']").forEach((btn) =>
    btn.addEventListener("click", () => {
      i18n.setLang(state.uiLang);
      settings.set("uiLang", state.uiLang);
      window.__appShell?.refresh();
      settings.set("translationLang", state.translationLang);
      settings.set("dailyNorm", state.dailyNorm);
      advance();
    })
  );

  outlet.querySelectorAll("[data-action='back']").forEach((btn) =>
    btn.addEventListener("click", () => back())
  );

  outlet.querySelectorAll("[data-action='finish']").forEach((btn) =>
    btn.addEventListener("click", () => router.replace("/", { force: true }))
  );

  outlet.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const lang = btn.getAttribute("data-lang");
      const step = STEPS[state.step];
      if (step === "lang-ui") state.uiLang = lang;
      else if (step === "lang-tr") state.translationLang = lang;
      render();
      outlet.querySelector(`[data-lang="${lang}"]`)?.focus();
    });
  });

  outlet.querySelectorAll("[data-norm]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.dailyNorm = Number(btn.getAttribute("data-norm"));
      render();
      outlet.querySelector(`[data-norm="${state.dailyNorm}"]`)?.focus();
    });
  });
}

async function runImport(state, render) {
  try {
    const { importFromUrl } = await import("../services/import.js");
    await importFromUrl("./data/words.json", (done, total) => {
      state.importProgress = Math.round((done / total) * 100);
      render();
    });
    settings.set("activeLevels", settings.CEFR_LEVELS.slice(settings.CEFR_LEVELS.indexOf(state.level)));
    state.importProgress = 100;
    state.step = STEPS.indexOf("done");
    render();
  } catch (e) {
    console.error("[onboarding]", e);
    state.importError = i18n.t("onboarding.importError");
    toastError(i18n.t("onboarding.importError"));
    render();
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
