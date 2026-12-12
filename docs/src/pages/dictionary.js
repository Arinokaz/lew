import { getAllWords, getAllProgress } from "../services/db.js";
import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import { isImported } from "../services/import.js";
import { isNewWord } from "../services/srs.js";
import { escapeHtml } from "../utils/html.js";
import "../components/word-card.js";
import "../components/audio-player.js";
import "../components/icon.js";

const PAGE_SIZE = 24;
const statuses = ["new", "learning", "mastered"];

function filterField(name, label, options) {
  return `
    <label class="dictionary__field">
      <span>${escapeHtml(label)}</span>
      <select name="${name}">
        <option value="">${escapeHtml(i18n.t("dictionary.all"))}</option>
        ${options.map(([value, text]) => `<option value="${escapeHtml(value)}">${escapeHtml(text)}</option>`).join("")}
      </select>
    </label>`;
}

export async function mount(outlet) {
  const page = document.createElement("div");
  page.className = "dictionary";
  page.innerHTML = `<div class="empty-state" role="status">${escapeHtml(i18n.t("common.loading"))}</div>`;
  outlet.replaceChildren(page);

  if (!(await isImported())) {
    if (outlet.contains(page)) router.replace("/onboarding");
    return () => {};
  }
  if (!outlet.contains(page)) return () => {};
  document.title = `LEW — ${i18n.t("dictionary.title")}`;

  let words, progress;
  try {
    [words, progress] = await Promise.all([getAllWords(), getAllProgress()]);
  } catch (e) {
    console.error("[dictionary]", e);
    page.textContent = i18n.t("common.loadError");
    return () => {};
  }
  if (!outlet.contains(page)) return () => {};
  const progressById = new Map(progress.map((entry) => [entry.wordId, entry]));
  const types = [...new Set(words.map((word) => word.type).filter(Boolean))].sort();
  const allFilters = i18n.t("dictionary.filters");
  page.innerHTML = `
    <h1 class="page__title" data-companion-zone="dictionary">${escapeHtml(i18n.t("dictionary.title"))}</h1>
    <form class="dictionary__tools">
      <div class="search-field-wrap">
        <lew-icon name="search" size="18"></lew-icon>
        <input type="search" class="search-field" name="query"
          aria-label="${escapeHtml(i18n.t("dictionary.searchPlaceholder"))}"
          placeholder="${escapeHtml(i18n.t("dictionary.searchPlaceholder"))}"
          autocomplete="off" autocapitalize="none" spellcheck="false">
      </div>
      <details class="dictionary__filters">
        <summary>
          <span>${escapeHtml(allFilters)}</span>
          <span class="dictionary__selection"></span>
          <lew-icon name="arrowRight" size="16"></lew-icon>
        </summary>
        <div class="dictionary__fields">
          ${filterField("level", i18n.t("dictionary.level"), settings.CEFR_LEVELS.map((level) => [level, level]))}
          ${filterField("type", i18n.t("quiz.wordTypeLabel"), types.map((type) => [type, type]))}
          ${filterField("status", i18n.t("dictionary.status"), statuses.map((key) => [key, i18n.t(`dictionary.${key}`)]))}
        </div>
      </details>
    </form>
    <div class="dictionary__results-head" data-companion-zone="results">
      <h2 class="dictionary__count" tabindex="-1" aria-live="polite"></h2>
      <button class="btn btn--ghost" id="clear-search" type="button" hidden>${escapeHtml(i18n.t("dictionary.clear"))}</button>
    </div>
    <div id="results" class="dictionary__grid"></div>
    <div id="pager" class="row row--between mt-4" hidden>
      <button class="btn btn--secondary" data-action="prev" type="button" aria-label="${escapeHtml(i18n.t("common.back"))}">
        <lew-icon name="arrowLeft" size="18"></lew-icon>
      </button>
      <span class="text-muted"></span>
      <button class="btn btn--secondary" data-action="next" type="button" aria-label="${escapeHtml(i18n.t("common.next"))}">
        <lew-icon name="arrowRight" size="18"></lew-icon>
      </button>
    </div>`;

  const form = page.querySelector("form");
  const { query, level, type, status } = form.elements;
  const count = page.querySelector(".dictionary__count");
  const results = page.querySelector("#results");
  const clear = page.querySelector("#clear-search");
  const pager = page.querySelector("#pager");
  const prev = pager.querySelector('[data-action="prev"]');
  const next = pager.querySelector('[data-action="next"]');
  let matches = words;
  let currentPage = 0;
  let searchTimer;

  function applyFilters() {
    clearTimeout(searchTimer);
    const term = query.value.trim().toLowerCase();
    matches = words.filter((w) => {
      if (level.value && level.value !== w.level) return false;
      if (type.value && type.value !== w.type) return false;
      if (status.value) {
        const p = progressById.get(w.id);
        const state = isNewWord(p) ? "new" : p.points >= 100 ? "mastered" : "learning";
        if (state !== status.value) return false;
      }
      return !term || [w.word, w.translations?.ru, w.translations?.ua]
        .some((text) => text?.toLowerCase().includes(term));
    });
    const labels = [level, type, status].filter((el) => el.value).map((el) => el.selectedOptions[0].text);
    page.querySelector(".dictionary__selection").textContent = labels.join(" · ");
    clear.hidden = !query.value && !labels.length;
    currentPage = 0;
    renderPage();
  }

  function renderPage() {
    const start = currentPage * PAGE_SIZE;
    const end = Math.min(start + PAGE_SIZE, matches.length);
    count.textContent = matches.length
      ? i18n.t("dictionary.resultRange", { first: start + 1, last: end, total: matches.length })
      : i18n.t("dictionary.empty");
    const fragment = document.createDocumentFragment();
    const lang = settings.get("translationLang");
    for (const word of matches.slice(start, end)) {
      const card = document.createElement("word-card");
      card.setAttribute("word-data", JSON.stringify(word));
      card.setAttribute("lang", lang);
      card.setAttribute("data-points", String(progressById.get(word.id)?.points || 0));
      card.setAttribute("show-translation", "");
      fragment.appendChild(card);
    }
    if (!matches.length) {
      const hint = document.createElement("p");
      hint.className = "dictionary__empty";
      hint.textContent = i18n.t("dictionary.searchHint");
      fragment.appendChild(hint);
    }
    results.replaceChildren(fragment);
    pager.hidden = matches.length <= PAGE_SIZE;
    prev.disabled = currentPage === 0;
    next.disabled = end >= matches.length;
    pager.querySelector("span").textContent = `${currentPage + 1} / ${Math.ceil(matches.length / PAGE_SIZE)}`;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    applyFilters();
  });
  query.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilters, 200);
  });
  for (const select of [level, type, status]) select.addEventListener("change", applyFilters);
  clear.addEventListener("click", () => {
    form.reset();
    applyFilters();
    query.focus();
  });
  pager.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    currentPage += button === next ? 1 : -1;
    renderPage();
    count.focus({ preventScroll: true });
    count.scrollIntoView({ block: "start" });
  });
  applyFilters();
  return () => clearTimeout(searchTimer);
}
