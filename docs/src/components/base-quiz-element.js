import { escapeHtml } from "../utils/html.js";
import * as i18n from "../services/i18n.js";
import { playAudioUrl } from "../services/audio.js";
import { answerReview } from "./answer-review.js";

export class BaseQuizElement extends HTMLElement {
  constructor() {
    super();
    this._answered = false;
    this._onAnswer = null;
    this._answerTimer = null;
    this._audioTimer = null;
    this._audioRequest = 0;
  }

  disconnectedCallback() {
    this._cleanupKeys();
    clearTimeout(this._audioTimer);
    this._audioController?.abort();
    this._audioRequest += 1;
    if (this._answerTimer) {
      clearTimeout(this._answerTimer);
      this._answerTimer = null;
    }
  }

  setOnAnswer(fn, advance) {
    this._onAnswer = fn;
    this._onAdvance = advance;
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

  _hasAudio() {
    return this.hasAttribute("audio-url");
  }

  _audioContext(type) {
    const prompt = this.getAttribute("prompt") || "";
    const title = i18n.t(`quizType.${type}`);
    return prompt === title ? "" : prompt.replace(`${title} — `, "");
  }

  _canAnswer() {
    return !this._answered && (!this._hasAudio() || this._heardAudio);
  }

  _typedAnswer(input) {
    const guess = input.value.trim();
    if (guess) return guess;
    const hint = this.querySelector(".quiz__input-hint");
    if (!hint.textContent) {
      hint.textContent = i18n.t("quiz.enterOrSkip");
      input.addEventListener("input", () => { hint.textContent = ""; }, { once: true });
    }
    input.focus();
    return "";
  }

  _bindAudio() {
    const replay = this.querySelector('[data-action="replay"]');
    if (!replay) return;
    replay.addEventListener("click", () => this._playAudio());
    this._syncAudioGate();
  }

  _syncAudioGate() {
    if (!this._hasAudio() || this._answered) return;
    const locked = !this._heardAudio;
    for (const control of this.querySelectorAll(".quiz__option, .quiz-input__field, .tile-builder__tile, [data-action=submit]")) {
      if (locked && !control.disabled) {
        control.disabled = true;
        control.dataset.audioLocked = "";
      } else if (!locked && control.hasAttribute("data-audio-locked")) {
        control.disabled = false;
        delete control.dataset.audioLocked;
      }
    }
    const status = this.querySelector(".quiz__audio-status");
    if (status) {
      status.textContent = this._audioState ? i18n.t(`quiz.${this._audioState}`) : i18n.t("quiz.audioFirst");
    }
    const replay = this.querySelector('[data-action="replay"]');
    if (replay) replay.setAttribute("aria-disabled", String(this._audioState === "audioLoading"));
  }

  _playAudio() {
    if (this._answered || this._audioState === "audioLoading") return;
    this._audioState = "audioLoading";
    this._syncAudioGate();
    this._audioController?.abort();
    const controller = new AbortController();
    this._audioController = controller;
    const request = ++this._audioRequest;
    const finish = (played) => {
      if (request !== this._audioRequest || !this.isConnected || this._answered) return;
      this._audioRequest += 1;
      clearTimeout(this._audioTimer);
      this._heardAudio ||= played;
      this._audioState = played ? "audioReady" : this._heardAudio ? "audioReplayError" : "audioUnavailable";
      this._syncAudioGate();
    };
    this._audioTimer = setTimeout(() => {
      controller.abort();
      finish(false);
    }, 5000);
    playAudioUrl(this.getAttribute("audio-url"), { signal: controller.signal }).then(finish);
  }

  _handleSkip() {
    if (this._answered) return;
    this._answered = true;
    this._announceResult(false, this._target || "");
    this._fire({ correct: false, skipped: true }, true);
  }

  _fire(payload, skipped = false) {
    // The companion reacts to feedback; it never submits an answer or changes SRS.
    if (!skipped && !payload.studied) {
      this.dispatchEvent(new CustomEvent("lew:answer-feedback", { bubbles: true, detail: { correct: payload.correct } }));
    }
    this._cleanupKeys();
    this._audioController?.abort();
    const detail = { ...payload, skipped, unavailable: skipped && this.hasAttribute("audio-url") && !this._heardAudio };
    const start = performance.now();
    const advance = (result) => {
      if (this.isConnected) this._onAdvance?.(result);
    };
    this.querySelectorAll("button, input").forEach(control => { control.disabled = true; });
    const showResultAction = (label, action) => {
      const next = this.querySelector(".quiz__continue") || document.createElement("button");
      next.type = "button";
      next.className = "btn quiz__continue";
      next.textContent = i18n.t(label);
      next.disabled = !action;
      next.onclick = action && (() => { next.disabled = true; action(); });
      if (!next.isConnected) this.firstElementChild.appendChild(next);
      if (action && !document.querySelector('[aria-modal="true"]')) {
        next.focus({ preventScroll: true });
        next.scrollIntoView?.({ block: "nearest", behavior: "instant" });
      }
    };
    const needsContinue = !payload.correct && !skipped;
    const save = async () => {
      let result;
      try {
        result = await this._onAnswer?.(detail);
      } catch (error) {
        console.error("[quiz] save answer", error);
        if (this.isConnected) showResultAction("quiz.retrySave", save);
        return;
      }
      if (!this.isConnected) return;
      if (needsContinue) {
        showResultAction("quiz.continue", () => advance(result));
        return;
      }
      const delay = 500 - (performance.now() - start);
      if (skipped || payload.studied || delay <= 0) {
        advance(result);
      } else {
        this._answerTimer = setTimeout(() => {
          this._answerTimer = null;
          advance(result);
        }, delay);
      }
    };
    if (needsContinue) {
      if (this.feedbackWord) this.firstElementChild.insertAdjacentHTML("beforeend", answerReview(this.feedbackWord, payload.guess));
      showResultAction("quiz.continue", null);
    }
    save();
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
