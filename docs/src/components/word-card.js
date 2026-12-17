import * as i18n from "../services/i18n.js";
import * as settings from "../services/settings.js";
import { escapeHtml, escapeAttr } from "../utils/html.js";
import { phraseMarkup } from "./phrase.js";

class WordCard extends HTMLElement {
  static get observedAttributes() {
    return ["word-data", "lang", "show-translation", "expanded", "data-points", "data-today"];
  }

  connectedCallback() {
    this._render();
    this.addEventListener("click", this._onToggle);
    this.addEventListener("keydown", this._onKey);
  }

  disconnectedCallback() {
    this.removeEventListener("click", this._onToggle);
    this.removeEventListener("keydown", this._onKey);
  }

  _onToggle = (e) => {
    if (e.target.closest("button, input, select, textarea, audio-player, a")) return;
    this._toggleExpanded();
  };

  _onKey = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      if (e.target === this) {
        e.preventDefault();
        this._toggleExpanded();
      }
    }
  };

  _toggleExpanded() {
    const next = !this.hasAttribute("expanded");
    if (next) this.setAttribute("expanded", "");
    else this.removeAttribute("expanded");
    this.setAttribute("aria-expanded", String(next));
    this.dispatchEvent(new CustomEvent("lew:word-toggle", { bubbles: true }));
    if (next) this.dispatchEvent(new CustomEvent("lew:word-open", { bubbles: true }));
  }

  attributeChangedCallback(name) {
    if (!this.isConnected) return;
    if (name === "expanded") {
      const expanded = this.hasAttribute("expanded");
      this.setAttribute("aria-expanded", String(expanded));
      const details = this.querySelector(".word-card__details");
      if (details) details.hidden = !expanded;
      this.querySelector(".word-card__expand")?.setAttribute("aria-expanded", String(expanded));
      return;
    }
    this._render();
  }

  _render() {
    const wordDataAttr = this.getAttribute("word-data");
    if (!wordDataAttr) {
      this.innerHTML = "";
      return;
    }
    let word;
    try {
      word = JSON.parse(wordDataAttr);
    } catch (e) {
      this.innerHTML = `<div class="empty-state">${i18n.t("wordCard.invalidData")}</div>`;
      return;
    }
    const showTranslation = this.hasAttribute("show-translation");
    const isExpanded = this.hasAttribute("expanded");
    const lang = this.getAttribute("lang") || "ru";
    const translation = word.translations?.[lang] || "";
    const example = word.examples?.[0];
    const exampleTranslation = example?.[lang] || "";
    const points = Number(this.getAttribute("data-points") || 0);

    this.setAttribute("role", "article");
    this.setAttribute("tabindex", "0");
    this.setAttribute("aria-expanded", String(isExpanded));

    this.innerHTML = `
      <div class="word-card">
        <div class="word-card__top">
          <div class="word-card__head-block">
            <div class="word-card__headword" lang="en">${escapeHtml(word.word)}</div>
            <div class="word-card__meta">
              ${word.type ? `<span class="word-card__type">${escapeHtml(word.type)}</span>` : ""}
              ${word.level ? `<span class="word-card__level">${escapeHtml(word.level)}</span>` : ""}
              <span class="word-card__phonetic">${escapeHtml(word.phonetics?.[settings.get("accent")] || "")}</span>
            </div>
          </div>
          <div class="word-card__actions">
            <audio-player
              data-us="${escapeAttr(word.audio?.us_mp3 || "")}"
              data-uk="${escapeAttr(word.audio?.uk_mp3 || "")}"
            ></audio-player>
            <button class="word-card__expand" type="button" aria-label="${escapeAttr(i18n.t("wordCard.toggleDetails"))}: ${escapeAttr(word.word)}" aria-expanded="${String(isExpanded)}">
              <lew-icon name="arrowRight" size="20"></lew-icon>
            </button>
          </div>
        </div>
        <div class="word-card__details" ${isExpanded ? "" : "hidden"}>
          ${showTranslation ? `<div class="word-card__translation">${escapeHtml(translation)}</div>` : ""}
          <div class="word-card__progress">
            <div class="word-card__progress-bar" aria-hidden="true">
              <div class="word-card__progress-fill" style="width:${Math.min(100, points)}%"></div>
            </div>
            <span class="word-card__progress-label">${escapeHtml(i18n.t("study.overall", { n: points }))}</span>
          </div>
          ${this.hasAttribute("data-today") ? `<p class="word-card__progress-label">${escapeHtml(i18n.t("study.balance", { n: this.dataset.today }))}</p>` : ""}
          ${showTranslation ? phraseMarkup(word.id, lang) : ""}
          ${
            example
              ? `<div class="word-card__examples">
                  <div class="word-card__example">${escapeHtml(example.en || "")}</div>
                  <div class="word-card__example text-muted">${escapeHtml(exampleTranslation)}</div>
                </div>`
              : ""
          }
        </div>
      </div>
    `;

    const expandBtn = this.querySelector(".word-card__expand");
    if (expandBtn) {
      expandBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this._toggleExpanded();
      });
    }
  }
}

customElements.define("word-card", WordCard);
