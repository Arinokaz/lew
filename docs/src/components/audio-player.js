import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import { onAudioState, playAudioUrl } from "../services/audio.js";
import "./icon.js";

class AudioPlayer extends HTMLElement {
  static get observedAttributes() {
    return ["data-us", "data-uk"];
  }

  connectedCallback() {
    this._render();
    this._unsubState = onAudioState(({ source, state }) => {
      if (source && source === this._source) this._setState(state);
    });
  }

  disconnectedCallback() {
    this._source = null;
    if (this._unsubState) {
      this._unsubState();
      this._unsubState = null;
    }
  }

  attributeChangedCallback() {
    this._refresh();
  }

  _setState(state) {
    if (state === "interrupted") {
      this._button.setAttribute("aria-busy", "false");
      this._source = null;
      return;
    }
    this._button.setAttribute("aria-busy", String(state === "playing"));
    this._button.classList.toggle("audio-player__btn--error", state === "error");
    this.querySelector("[role=status]").textContent = state === "error" ? i18n.t("audio.error") : "";
  }

  _render() {
    const accent = settings.get("accent");
    const usUrl = this.getAttribute("data-us") || "";
    const ukUrl = this.getAttribute("data-uk") || "";
    const lang = i18n.getLang();
    const altLabel =
      lang === "en"
        ? ` (${accent === "us" ? "UK" : "US"})`
        : lang === "ua"
          ? ` (${accent === "us" ? "Бр" : "Ам"})`
          : ` (${accent === "us" ? "Бр" : "Ам"})`;
    this.innerHTML = `
      <button class="audio-player__btn audio-player__btn--accent-${accent}" type="button" aria-label="${i18n.t("audio.play")}">
        <lew-icon name="audio" size="20"></lew-icon>
      </button>
      ${
        usUrl && ukUrl
          ? `<button class="audio-player__btn audio-player__btn--accent-${accent === "us" ? "uk" : "us"}" type="button" aria-label="${i18n.t("audio.play")}${altLabel}">
              <span class="audio-player__alt">${accent === "us" ? (lang === "en" ? "UK" : "Бр") : (lang === "en" ? "US" : "Ам")}</span>
            </button>`
          : ""
      }
      <span class="audio-player__status" role="status"></span>
    `;
    const btns = this.querySelectorAll(".audio-player__btn");
    this._mainBtn = btns[0];
    if (this._mainBtn) {
      this._mainBtn.addEventListener("click", () => this.play(accent));
    }
    if (btns[1]) {
      btns[1].addEventListener("click", () => this.play(accent === "us" ? "uk" : "us"));
    }
    this._refresh();
  }

  _refresh() {
    const usUrl = this.getAttribute("data-us") || "";
    const ukUrl = this.getAttribute("data-uk") || "";
    this._urls = { us: usUrl || ukUrl, uk: ukUrl || usUrl };
  }

  async play(accent = settings.get("accent")) {
    const url = this._urls[accent];
    for (const button of this.querySelectorAll("button")) {
      button.classList.remove("audio-player__btn--error");
      button.setAttribute("aria-busy", "false");
    }
    this._button = this.querySelector(`.audio-player__btn--accent-${accent}`) || this._mainBtn;
    const source = Symbol();
    this._source = source;
    this._setState("loading");
    const played = await playAudioUrl(url, { source });
    if (!played && source === this._source && this.isConnected) this._setState("error");
  }
}

customElements.define("audio-player", AudioPlayer);
