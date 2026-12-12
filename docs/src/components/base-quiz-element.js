import { escapeHtml } from "../utils/html.js";
import * as i18n from "../services/i18n.js";

export class BaseQuizElement extends HTMLElement {
  constructor() {
    super();
    this._answered = false;
    this._onAnswer = null;
    this._answerTimer = null;
  }

  disconnectedCallback() {
    this._cleanupKeys();
    if (this._answerTimer) {
      clearTimeout(this._answerTimer);
      this._answerTimer = null;
    }
  }

  setOnAnswer(fn) {
    this._onAnswer = fn;
  }

  _installKeyHandler(handler) {
    this._cleanupKeys();
    if (!handler) return;
    this._keyHandler = (e) => {
      if (e.defaultPrevented || document.querySelector('[aria-modal="true"], lew-companion[open]') || e.target.closest?.("lew-companion")) return;
      if ((e.key === "Enter" || e.key === " ") && e.target.closest?.("summary, button, a[href]")) return;
      handler(e);
    };
    document.addEventListener("keydown", this._keyHandler);
  }

  _cleanupKeys() {
    if (this._keyHandler) {
      document.removeEventListener("keydown", this._keyHandler);
      this._keyHandler = null;
    }
  }

  _handleSkip() {
    if (this._answered) return;
    this._announceResult(false, this._target || "");
    this._fire({ correct: false, skipped: true }, true);
  }

  _fire(payload, skipped = false) {
    // The companion reacts to feedback; it never submits an answer or changes SRS.
    if (!skipped && !payload.studied) {
      this.dispatchEvent(new CustomEvent("lew:answer-feedback", { bubbles: true, detail: { correct: payload.correct } }));
    }
    this._cleanupKeys();
    const delay = skipped || payload.studied ? 0 : 500;
    const fire = () => {
      if (this._onAnswer) this._onAnswer({ ...payload, skipped: !!skipped });
    };
    if (!payload.correct && !skipped) {
      const next = document.createElement("button");
      next.type = "button";
      next.className = "btn quiz__continue";
      next.textContent = i18n.t("quiz.continue");
      this.querySelectorAll("button, input").forEach(control => { control.disabled = true; });
      this.firstElementChild.appendChild(next);
      next.addEventListener("click", () => { next.disabled = true; fire(); }, { once: true });
      next.focus();
      return;
    }
    if (delay > 0) {
      this._answerTimer = setTimeout(() => {
        this._answerTimer = null;
        fire();
      }, delay);
    } else {
      fire();
    }
  }

  _disableInputs() {}

  _announceResult(correct, correctText) {
    const label = this.querySelector(".quiz__correct-answer");
    if (!label) return;
    if (correct) {
      label.innerHTML = `<span class="text-success" role="status">✓ ${escapeHtml(correctText || "")}</span>`;
    } else {
      label.innerHTML = `<span class="text-error" role="status">${escapeHtml(i18n.t("quiz.correctAnswer"))}: <strong>${escapeHtml(correctText || "")}</strong></span>`;
    }
    label.setAttribute("tabindex", "-1");
    requestAnimationFrame(() => {
      if (!this.querySelector(".quiz__continue")) label.focus({ preventScroll: true });
    });
  }
}
