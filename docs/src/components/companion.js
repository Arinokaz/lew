import { get, onChange } from "../services/settings.js";
import { onAudioState } from "../services/audio.js";
import { postcards, waterGarden } from "../services/companion-memory.js";
import { todayKey } from "../services/date.js";
import * as storage from "../services/storage.js";
import * as i18n from "../services/i18n.js";
import { chooseJump, collectPerches, menuFootprint, orbitFor, placeOverlay } from "./companion-layout.js";
import { ACTIONS, quickActions } from "./companion-actions.js";
import { CompanionGestures, GAZE_RADIUS } from "./companion-gestures.js";
import { tricks, refillProgramme, wordTrick, deskPastime } from "./companion-repertoire.js";
import "./icon.js";

const GUESSES = [
  { id: "higher", icon: "arrowUp", run: pet => pet.guessDice(true) },
  { id: "lower", icon: "arrowDown", run: pet => pet.guessDice(false) },
];
const STAGE = [
  { id: "nextAct", icon: "masks", run: pet => pet.nextAct() },
  { id: "favourite", icon: "heart", run: pet => pet.pinAct() },
];
const REROLL = [{ id: "reroll", icon: "repeat", run: pet => pet.startDice() }];
const CLOSED = orbitFor(0);
const CHOICE_PAUSE_MS = 18000;
const MIMES = new Map([
  ["sleep", "sleepy"], ["tired", "sleepy"], ["shy", "peek"], ["wide", "wide"],
  ["surprised", "wide"], ["narrow", "squint"], ["round", "round"],
]);
const GAZES = ["subject", "viewer", "action", "viewer"];
// Look at the prompt or a neutral control, never at an individual answer.
const SUBJECTS = ".quiz__prompt, .quiz-preview__headword, .cloze, .dashboard__task, .sample-card strong";
const ACTIONS_TO_WATCH = "[data-action=next], [data-action=submit], [data-action=finish], [data-action=replay], .exercise-start__quick, #cta-repeat, #cta-learn, #start, .session-result a";
const GUIDE_ACTIONS = ".quiz__continue, [data-action=next], [data-action=finish], .exercise-start__quick, #cta-repeat, #cta-learn, #start, .session-result a, input[type=search]";

function visibleRect(element) {
  const rect = element.getBoundingClientRect();
  const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
  const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
  if (left >= right || top >= bottom) return null;
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  return element.contains(hit) ? rect : null;
}

function firstVisible(root, selector) {
  for (const element of root.querySelectorAll(selector)) {
    if (element.matches(":disabled")) continue;
    const rect = visibleRect(element);
    if (rect) return rect;
  }
  return null;
}

class Companion extends HTMLElement {
  connectedCallback() {
    // A shell reconnect can replace this child before its queued callback runs.
    if (!this.isConnected) return;
    this.shell = this.closest("app-shell");
    if (!this.shell) return;
    this.shortcuts = quickActions(get("companionQuickActions"));
    this.main = this.shell.querySelector("main");
    this.visited = new Set();
    this.returning = false;
    this.places = [];
    this.gestures = new CompanionGestures();
    this.idlePhase = 0;
    this.wonderedCards = new WeakSet();
    this.greetings = 0;
    this.taps = [];
    this.rememberedHello = storage.getBool("companionHandshake");
    this.firstRoll = 0;
    delete this.dataset.verdict;
    this.awaySince = null;
    this.welcomeBack = false;
    this.misses = 0;
    this.roomToken = 0;
    this.programme = [];
    this.inTheatre = false;
    this.lastTrick = null;
    this.nextAside = 0;
    this.pastimeTurn = 0;
    this.removeAttribute("resting");
    this.innerHTML = `
      <button type="button" class="companion-body" aria-expanded="false" aria-controls="companion-orbit">
        <span class="companion-face" aria-hidden="true">
          <i><lew-icon name="spiral" size="10"></lew-icon></i><i><lew-icon name="spiral" size="10"></lew-icon></i>
          <lew-icon class="companion-die" name="die1" size="18"></lew-icon>
          <span class="companion-score"></span>
          <lew-icon class="companion-letter" name="letter" size="17"></lew-icon>
          <lew-icon class="companion-prop" size="14"></lew-icon>
        </span>
      </button>
      <div id="companion-orbit" role="group" hidden>${ACTIONS.map(() => `
        <button type="button" class="companion-orb">
          <lew-icon size="15"></lew-icon>
        </button>`).join("")}</div>
      <span class="visually-hidden" role="status"></span>`;
    this.bodyButton = this.querySelector(".companion-body");
    this.menu = this.querySelector("[role=group]");
    this.dieIcon = this.querySelector(".companion-die");
    this.prop = this.querySelector(".companion-prop");
    this.controller = new AbortController();
    const options = { signal: this.controller.signal };
    this.bindGestures(options);
    this.bodyButton.addEventListener("click", event => {
      if (this.handledTouch && (event.detail || event.pointerType === "touch")) return;
      this.refresh();
      if (!this.hidden && !this.jumpTimer) this.activateBody(true);
    }, options);
    this.menu.addEventListener("click", event => {
      const button = event.target.closest("[data-command]");
      if (!button) return;
      this.refresh(); // Revalidate after e.g. keyboard resize, before acting.
      if (!this.menu.hidden && button.getAttribute("aria-disabled") !== "true") {
        this.commands.find(a => a.id === button.dataset.command)?.run(this);
      }
    }, options);
    this.addEventListener("keydown", event => {
      if (this.menu.hidden) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.setOpen(false, true);
      } else if (["ArrowRight", "ArrowLeft"].includes(event.key)) {
        event.preventDefault();
        const index = Array.from(this.menu.children).indexOf(document.activeElement);
        const next = event.key === "ArrowRight" ? index + 1 : Math.max(0, index) - 1;
        this.menu.children[(next + this.commands.length) % this.commands.length]?.focus({ preventScroll: true });
      }
    }, options);
    for (const type of ["pointerdown", "focusin"]) {
      document.addEventListener(type, event => {
        if (!this.hidden) this.nextPastime = Math.max(this.nextPastime || 0, performance.now() + 24000);
        if (!this.contains(event.target)) {
          if (type === "pointerdown") this.roomToken++;
          this.setOpen(false);
        }
        if (type === "focusin") this.schedule();
      }, options);
    }
    document.addEventListener("lew:answer-feedback", event => {
      if (!get("companionEnabled") || document.hidden || this.hasAttribute("resting")) return;
      const previousMisses = this.misses;
      this.misses = event.detail.correct ? 0 : previousMisses + 1;
      if (!this.hidden && this.menu.hidden && !this.jumpTimer) this.answerReaction(event, previousMisses);
    }, options);
    this.unsubscribeAudio = onAudioState(({ state }) => {
      if (state === "playing" && this.idleAllowed()) this.react("listening", 1300);
    });
    document.addEventListener("toggle", event => {
      if (!event.target.open) return;
      if (event.target.matches(".dictionary__filters")) this.aside("search", "squint", "rock");
      if (event.target.matches(".result-recap")) this.aside("dictionary", "thoughtful", "fold");
    }, { ...options, capture: true });
    document.addEventListener("lew:word-open", () => this.aside("dictionary", "round", "dip"), options);
    // Pages replace the quiz subtree between cards. Watch the mounted shell
    // rather than requiring each page to manage the pet's lifetime.
    this.observer = new MutationObserver(records => {
      if (records.some(r => !this.contains(r.target))) this.schedule();
    });
    this.observer.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["hidden", "open", "class", "data-theme"] });
    this.resize = new ResizeObserver(this.schedule);
    this.resize.observe(this.main);
    document.addEventListener("scroll", this.schedule, { ...options, capture: true, passive: true });
    document.addEventListener("focusout", this.schedule, options);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.roomToken++;
        this.awaySince = Date.now();
        this.setOpen(false);
        this.stopIdle();
        this.clearReaction();
        this.cancelJump();
      } else {
        this.welcomeBack = this.awaySince !== null && Date.now() - this.awaySince >= 60000;
        this.awaySince = null;
        this.schedule();
      }
    }, options);
    window.addEventListener("resize", this.schedule, options);
    window.visualViewport?.addEventListener("resize", this.schedule, options);
    window.visualViewport?.addEventListener("scroll", this.schedule, options);
    this.unsubscribe = onChange((key, value) => {
      if (key === "companionQuickActions") {
        this.shortcuts = quickActions(value);
        this.setOpen(false);
      }
      this.schedule();
      if (key === "theme") {
        const dark = value === "dark" || (value === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
        this.aside(dark ? "moon" : "sparkle", dark ? "wide" : "squint", "pop");
      }
    });
    this.schedule();
  }

  disconnectedCallback() {
    if (!this.controller || this.controller.signal.aborted) return;
    this.roomController?.abort();
    this.stopIdle();
    this.resetGestures();
    this.controller.abort();
    this.resize.disconnect();
    this.observer.disconnect();
    this.unsubscribe();
    this.unsubscribeAudio();
    cancelAnimationFrame(this.frame);
    this.cancelJump();
    this.clearReaction();
    this.removeAttribute("open");
    this.place = this.scene = null;
    this.frame = 0;
  }

  schedule = () => {
    if (!this.isConnected || this.frame || document.hidden) return;
    if (this.shell.hasAttribute("companion-off") && !get("companionEnabled")) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.refresh(); });
  };

  bindGestures(options) {
    this.bodyButton.addEventListener("pointerdown", event => {
      if (!event.isPrimary) return;
      this.handledTouch = event.pointerType === "touch";
      if (!this.handledTouch || this.jumpTimer) return;
      this.touch = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false, caught: this.dataset.mood === "sneak" };
      this.bodyButton.setPointerCapture(event.pointerId);
      if (this.menu.hidden) this.follow(event);
    }, options);
    document.addEventListener("pointermove", event => {
      if (!event.isPrimary || this.hidden || !this.place || this.jumpTimer) return;
      if (event.pointerType === "touch") {
        if (event.pointerId !== this.touch?.id) return;
        if (Math.hypot(event.clientX - this.touch.x, event.clientY - this.touch.y) > 8) this.touch.dragged = true;
      } else if (event.buttons) return;
      // Only the first move out of range matters (it ends a visit). Distant
      // pointer traffic should not feed trigonometry, DOM writes or layout.
      if (!this.inRange && (Math.abs(event.clientX - this.place.x) > GAZE_RADIUS ||
          Math.abs(event.clientY - this.place.y) > GAZE_RADIUS)) return;
      if (this.menu.hidden) this.follow(event);
    }, { ...options, passive: true });

    this.bodyButton.addEventListener("pointerup", event => {
      if (this.touch?.id !== event.pointerId) return;
      const tap = !this.touch.caught && !this.touch.dragged && Math.hypot(event.clientX - this.touch.x, event.clientY - this.touch.y) <= 8;
      if (this.menu.hidden) this.follow(event);
      this.touch = null;
      this.gestures.endStroke();
      this.removeAttribute("tracking");
      this.schedule();
      if (tap) {
        this.refresh();
        if (!this.hidden && !this.jumpTimer) this.activateBody(true);
      }
    }, options);
    // The robot handles taps on pointer release. Do not synthesise a second
    // click on whatever happens to be under the finger after it moves.
    this.bodyButton.addEventListener("touchend", event => {
      if (event.cancelable) event.preventDefault();
    }, { ...options, passive: false });
    const cancelTouch = event => {
      if (event.pointerId === this.touch?.id) {
        this.resetGestures();
        this.schedule();
      }
    };
    this.bodyButton.addEventListener("pointercancel", cancelTouch, options);
    this.bodyButton.addEventListener("lostpointercapture", cancelTouch, options);
    document.addEventListener("pointerout", event => {
      if (!event.relatedTarget && !this.touch) this.resetGestures();
    }, options);
    window.addEventListener("blur", () => this.resetGestures(), options);
  }

  resetGestures() {
    if (this.touch) {
      const id = this.touch.id;
      this.touch = null;
      if (this.bodyButton.hasPointerCapture(id)) this.bodyButton.releasePointerCapture(id);
    }
    this.gestures.reset();
    this.inRange = false;
    this.removeAttribute("tracking");
  }

  follow(event) {
    if (this.hasAttribute("resting")) return;
    const dx = event.clientX - this.place.x;
    const dy = event.clientY - this.place.y;
    const distance = Math.hypot(dx, dy);
    const nearby = distance <= GAZE_RADIUS;
    if (nearby && this.dataset.mood === "sneak") this.react("innocent", 1000);
    if (nearby && this.dataset.mood === "nibbling") this.propReaction("crumbs", "innocent", "fall", 1100);
    if (distance > GAZE_RADIUS + 14) this.inRange = false;
    if (nearby && !this.inRange) {
      const now = performance.now();
      this.approaches = now - this.lastApproach < 8000 ? this.approaches + 1 : 1;
      this.lastApproach = now;
      this.inRange = true;
      this.toggleAttribute("familiar", this.approaches >= 4);
    }
    if (nearby && !this.hasAttribute("tracking")) {
      this.clearWonder();
      this.waitForChoice(null);
      this.schedule();
    }
    this.toggleAttribute("tracking", nearby);
    if (nearby) {
      this.lastPointerMove = performance.now();
      const scale = 1 / Math.max(distance, 16);
      this.style.setProperty("--pointer-x", `${dx * scale * 4}px`);
      this.style.setProperty("--pointer-y", `${dy * scale * 3}px`);
    }
    const mood = this.gestures.sample(dx, dy, event.timeStamp);
    if (mood) this.react(mood, 1600);
  }

  refresh() {
    const main = this.shell.querySelector("main");
    if (main !== this.main) {
      this.resize.unobserve(this.main);
      this.main = main;
      this.resize.observe(main);
      this.scene = null;
    }
    const enabled = get("companionEnabled");
    if (this.roomController && (!enabled || !this.roomScene?.isConnected || this.roomScene !== this.main.firstElementChild)) {
      this.roomController.abort();
    }
    this.shell.toggleAttribute("companion-off", !enabled);
    const typing = document.activeElement?.matches("input:not([type]), input:is([type=text], [type=search], [type=email], [type=url], [type=tel], [type=password], [type=number]), textarea, [contenteditable=true]");
    if (!enabled || (typing && matchMedia("(pointer: coarse)").matches) ||
        document.querySelector('[aria-modal="true"], #more-menu:not([hidden])')) {
      this.hide();
      return;
    }
    const scene = this.main.firstElementChild;
    const changed = this.scene !== scene;
    if (changed) {
      this.nextPastime = performance.now() + 24000;
      if (this.route !== location.pathname) this.removeAttribute("resting");
      if (this.route !== location.pathname || !scene?.querySelector("#quiz-mount")) this.misses = 0;
      this.stopIdle();
      this.clearWonder();
      this.resetGestures();
      this.scene = scene;
      this.visited.clear();
      this.setOpen(false);
      this.cancelJump();
      if (this.route !== location.pathname || this.hasAttribute("data-motion") || ["inhale", "exhale", "roll", "pointing", "letter"].includes(this.dataset.mood)) this.clearReaction();
      else if (this.dataset.mood === "sneak") this.lookAt(null);
      this.route = location.pathname;
      this.inRange = false;
      this.lastApproach = -Infinity;
      this.removeAttribute("familiar");
    }
    this.places = collectPerches(this.shell, CLOSED);
    if (!this.places.length) { this.hide(); return; }
    let place = this.places.find(p => p.id === this.place?.id);
    if (!place || (changed && !this.matches(":hover, :focus-within"))) {
      this.setOpen(false);
      place = (!this.returning && this.places.find(p => p.home)) ||
        chooseJump(this.places, this.place?.id, this.visited, false) || this.places[0];
    }
    this.hidden = false;
    if (!this.menu.hidden) {
      this.place = place;
      this.updateCommands();
      return;
    }
    this.land(place);
    this.syncIdle();
    if (changed && !document.hidden && scene?.matches(".session-result") && !this.hasAttribute("resting")) {
      const finish = scene.dataset.finishKind;
      if (finish === "perfect") this.propReaction("trophy", "happy", "spring", 1550);
      else if (finish === "study") this.propReaction("dictionary", "nestle", "fold", 1550);
      else this.propReaction("flag", "steady", "rock", 1550);
    }
    const pocket = scene?.querySelector(".companion-souvenir[hidden]");
    if (pocket) this.bodyButton.dataset.letter = pocket.querySelector("strong").textContent.trim().charAt(0).toUpperCase();
    else delete this.bodyButton.dataset.letter;
    this.bodyButton.setAttribute("aria-label", i18n.t(pocket ? "companion.pocket" : this.shortcuts.length ? "companion.name" : "companion.hello"));
    if (this.welcomeBack) {
      this.welcomeBack = false;
      if (this.idleAllowed()) this.react("waking", 1500);
    }
    if (this.rememberedHello && !this.main.hasAttribute("aria-busy") && this.idleAllowed()) {
      this.rememberedHello = false;
      this.react("rhythm", 1800);
      this.announce("rhythm");
    }
  }

  updateCommands() {
    this.commands = this.shortcuts;
    if (this.inTheatre) this.commands = STAGE;
    if (this.firstRoll) this.commands = this.dataset.verdict ? REROLL : GUESSES;
    const orbit = orbitFor(this.commands.length);
    let bodyLabel = this.bodyButton.hasAttribute("data-letter") ? "pocket" : "name";
    if (!this.menu.hidden) bodyLabel = "closeActions";
    this.bodyButton.setAttribute("aria-label", i18n.t(`companion.${bodyLabel}`));
    this.menu.setAttribute("aria-label", i18n.t("companion.name"));
    Array.from(this.menu.children).forEach((button, i) => {
      const action = this.commands[i];
      button.hidden = !action;
      if (!action) {
        delete button.dataset.command;
        return;
      }
      button.dataset.command = action.id;
      button.style.left = `${orbit.points[i].x}px`;
      button.style.top = `${orbit.points[i].y}px`;
      const icon = button.firstElementChild;
      if (icon.getAttribute("name") !== action.icon) icon.setAttribute("name", action.icon);
      const available = !action.available || action.available(this);
      const label = i18n.t(`companion.${action.id === "quiet" && this.hasAttribute("resting") ? "unquiet" : action.id}`);
      if (action.id === "quiet") button.setAttribute("aria-pressed", String(this.hasAttribute("resting")));
      else if (action.id === "favourite") button.setAttribute("aria-pressed", String(this.favourite === this.lastTrick));
      else button.removeAttribute("aria-pressed");
      button.setAttribute("aria-disabled", String(!available));
      button.setAttribute("aria-label", available ? label : `${label} — ${i18n.t(`companion.${action.unavailable}`)}`);
    });
    if (this.menu.hidden) return;
    const dock = placeOverlay(this.shell, this.place, this.menuFootprint);
    if (!dock) {
      this.setOpen(false, true);
      return;
    }
    this.style.left = `${dock.x}px`;
    this.style.top = `${dock.y}px`;
  }

  activateBody(restoreFocus = false) {
    if (this.dataset.mood === "letter" && this.menu.hidden) {
      this.openRoom("album");
      return;
    }
    const pocket = this.scene?.querySelector(".companion-souvenir[hidden]");
    if (pocket && this.menu.hidden) {
      if (this.dataset.mood === "hiding") return;
      this.react("hiding", 260, () => {
        if (!pocket.isConnected) return;
        const letters = new Set(storage.getArray("companionLetters").filter(ch => /^[A-Z]$/.test(ch)));
        const letter = this.bodyButton.dataset.letter;
        if (/^[A-Z]$/.test(letter)) letters.add(letter);
        const alphabet = Array.from(letters).sort();
        storage.set("companionLetters", alphabet);
        pocket.querySelector("small").textContent = alphabet.join(" · ");
        pocket.hidden = false;
        this.react("peek", 900);
        pocket.scrollIntoView({ block: "nearest" });
        this.querySelector("[role=status]").textContent = pocket.textContent.trim();
        this.schedule();
      });
      return;
    }
    if (!this.shortcuts.length) {
      this.react("hello");
      this.announce("greeted");
    } else this.setOpen(this.menu.hidden, restoreFocus);
  }

  answerReaction(event, previousMisses) {
    const card = event.target;
    const word = card.feedbackWord;
    const mime = MIMES.get(word?.word);
    const fitsMeaning = word?.word !== "round" || word.type === "adjective";
    if (event.detail.correct && previousMisses) {
      this.react("together", 1250);
    } else if (!event.detail.correct && previousMisses) {
      this.react("steady", 1300);
    } else if (mime && fitsMeaning) {
      this.react(event.detail.correct ? "happy" : "thoughtful", 230, () => this.react(mime, 1400));
    } else if (wordTrick(word)) {
      this.perform(word.word, card);
    } else if (event.detail.correct && Math.random() < 0.3) {
      this.react("happy", 220, () => {
        // The next card may already be mounted. Never glance at its options.
        if (!card.isConnected) return;
        this.lookAt(firstVisible(card, ".quiz__correct-answer, .quiz__option--correct"));
        this.react("sneak", 1200);
      });
    } else this.react(event.detail.correct ? "happy" : "thoughtful");
  }

  land(place) {
    const previous = this.place;
    this.place = place;
    // Scroll and focus events often revalidate the same resting place.
    const moved = previous?.id !== place.id || previous.x !== place.x || previous.y !== place.y;
    if (!moved) return;
    this.resetGestures();
    this.visited.delete(place.id);
    this.visited.add(place.id);
    this.dataset.place = place.id;
    this.style.left = `${place.x}px`;
    this.style.top = `${place.y}px`;
  }

  lookAt(rect) {
    if (this.jumpTimer) return;
    const dx = rect ? rect.left + rect.width / 2 - this.place.x : 0;
    const dy = rect ? rect.top + rect.height / 2 - this.place.y : 0;
    const distance = Math.max(1, Math.hypot(dx, dy));
    this.style.setProperty("--eye-x", `${4 * dx / distance}px`);
    this.style.setProperty("--eye-y", `${3 * dy / distance}px`);
  }

  stopIdle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = 0;
    this.idlePhase = 0;
    this.waitForChoice(null);
  }

  clearWonder() {
    if (this.dataset.mood !== "wonder") return;
    clearTimeout(this.moodTimer);
    delete this.dataset.mood;
  }

  waitingChoice() {
    const card = this.main.querySelector("quiz-choice, quiz-cloze");
    return card && firstVisible(card, ".quiz__option:enabled") ? card : null;
  }

  waitForChoice(card) {
    if (this.waitingCard === card) return;
    clearTimeout(this.questionTimer);
    this.waitingCard = card;
    if (!card || this.wonderedCards.has(card)) return;
    this.questionTimer = setTimeout(() => {
      if (this.idleAllowed() && !this.hasAttribute("tracking") && this.waitingChoice() === card) {
        this.wonderedCards.add(card);
        this.lookAt(null);
        this.react("wonder", 2400);
      }
    }, CHOICE_PAUSE_MS);
  }

  idleAllowed() {
    return this.isConnected && !this.hidden && !document.hidden && this.menu.hidden &&
      !this.jumpTimer && !this.dataset.mood && !this.touch && !this.hasAttribute("resting");
  }

  syncIdle() {
    if (!this.idleAllowed()) {
      this.stopIdle();
      return;
    }
    // A parked mouse need not hold the robot's attention indefinitely.
    if (performance.now() - this.lastPointerMove > 4000) this.removeAttribute("tracking");
    if (!this.hasAttribute("tracking")) {
      const gaze = GAZES[this.idlePhase];
      let rect = null;
      if (gaze === "action") rect = firstVisible(this.main, ".quiz__continue") || firstVisible(this.main, ACTIONS_TO_WATCH);
      if (!rect && gaze !== "viewer") rect = firstVisible(this.main, SUBJECTS) || firstVisible(this.main, "h1");
      this.lookAt(rect);
      this.waitForChoice(this.waitingChoice());
    }
    if (!this.idleTimer) {
      this.idleTimer = setTimeout(() => {
        this.idleTimer = 0;
        if (this.deskBreak()) return;
        this.idlePhase = (this.idlePhase + 1) % GAZES.length;
        // A single blink on an existing gaze beat; no animation clock.
        this.toggleAttribute("blink", this.idlePhase === 1 && !this.hasAttribute("tracking"));
        this.syncIdle();
      }, 3200 + Math.random() * 1800);
    }
  }

  deskBreak() {
    // Sample on the existing gaze beat, never add a polling timer. Quiet
    // typing, even on a desktop with no virtual keyboard, takes precedence.
    const now = performance.now();
    if (now < this.nextPastime || !this.idleAllowed() || this.hasAttribute("tracking")) return false;
    this.nextPastime = now + 45000;
    if (document.body.dataset.quizActive === "true" || this.main.querySelector("#quiz-mount") ||
        document.activeElement?.matches("input, textarea, select, [contenteditable=true]")) return false;
    const page = this.scene?.matches(".dashboard") ? "dashboard" : this.route?.split("/").pop();
    const [icon, mood, motion] = deskPastime(page, new Date().getHours(), this.pastimeTurn++);
    this.propReaction(icon, mood, motion, 1600);
    return true;
  }

  setOpen(open, restoreFocus = false) {
    if (this.menu.hidden === !open) return;
    this.resetGestures();
    this.roomToken++;
    this.clearReaction();
    this.menu.hidden = !open;
    this.firstRoll = 0;
    this.inTheatre = false;
    this.removeAttribute("guessing");
    delete this.dataset.verdict;
    this.toggleAttribute("open", open);
    this.bodyButton.setAttribute("aria-expanded", String(open));
    if (open) {
      this.menuFootprint = menuFootprint(this.shortcuts);
    } else {
      if (this.place) {
        this.style.left = `${this.place.x}px`;
        this.style.top = `${this.place.y}px`;
      }
      this.schedule();
    }
    this.updateCommands();
    this.syncIdle();
    if (open && !this.menu.hidden) this.menu.firstElementChild?.focus({ preventScroll: true });
    else if (restoreFocus) this.bodyButton.focus({ preventScroll: true });
  }

  hide() {
    this.welcomeBack = false;
    this.stopIdle();
    this.clearReaction();
    this.resetGestures();
    this.hidden = true;
    this.setOpen(false);
    this.cancelJump();
    this.places = [];
    if (!this.scene?.isConnected) this.scene = null;
  }

  cancelJump() {
    clearTimeout(this.jumpTimer);
    this.jumpTimer = 0;
    this.removeAttribute("departing");
  }

  clearReaction() {
    clearTimeout(this.moodTimer);
    delete this.dataset.motion;
    this.endGuide();
    this.taps.length = 0;
    delete this.dataset.mood;
  }

  react(mood, duration = 950, after) {
    this.stopIdle();
    clearTimeout(this.moodTimer);
    this.endGuide();
    delete this.dataset.motion;
    this.dataset.mood = mood;
    this.moodTimer = setTimeout(() => {
      delete this.dataset.mood;
      delete this.dataset.motion;
      this.endGuide();
      if (after && !this.hidden && !document.hidden) after();
      this.syncIdle();
    }, duration);
  }

  greet() {
    if (this.dataset.mood === "rhythm" && !this.menu.hidden) {
      const now = performance.now();
      this.taps.push(now);
      this.taps = this.taps.slice(-3);
      const [a, b, c] = this.taps;
      const quick = b - a, pause = c - b;
      if (quick >= 60 && quick <= 520 && pause >= Math.max(430, quick * 1.4) && pause <= 1800) {
        storage.set("companionHandshake", true);
        this.setOpen(false, true);
        this.react("secret", 1400);
        this.announce("secret");
      }
      return;
    }
    this.greetings++;
    // Let a greeting on the dashboard recall a shared study day, once per
    // postcard. Nothing opens on its own and there is no absence penalty.
    if (this.scene?.matches(".dashboard")) {
      const last = postcards().at(-1);
      if (last && last.day < todayKey() && last.day !== storage.getString("companionShownPostcard")) {
        this.setOpen(false, true);
        storage.set("companionShownPostcard", last.day);
        this.react("letter", 4500);
        this.announce("foundLetter");
        return;
      }
    }
    if (this.greetings % 2 === 0 || storage.getBool("companionHandshake")) {
      this.taps.length = 0;
      this.react("rhythm", 7000, () => this.setOpen(false, true));
      this.announce("rhythm");
    } else {
      this.setOpen(false, true);
      this.react("hello");
      this.announce("greeted");
    }
  }

  announce(key) {
    this.querySelector("[role=status]").textContent = i18n.t(`companion.${key}`);
  }

  async openRoom(room) {
    this.setOpen(false, true);
    this.clearReaction();
    const token = ++this.roomToken;
    const scene = this.scene;
    this.roomController?.abort();
    const controller = new AbortController();
    this.roomController = controller;
    this.roomScene = scene;
    const stillHere = () => this.isConnected && get("companionEnabled") &&
      !document.hidden && this.main.firstElementChild === scene && scene?.isConnected && !scene.querySelector("#quiz-mount");
    try {
      const canOpen = () => token === this.roomToken && stillHere() && !this.hidden && !document.querySelector('[aria-modal="true"]');
      let shown;
      if (room === "album") {
        const { showAlbum } = await import("./companion-album.js");
        shown = await showAlbum(canOpen, controller.signal);
      } else {
        const { showArcade } = await import("./companion-arcade.js");
        if (canOpen()) shown = await showArcade(controller.signal);
      }
      if (shown && stillHere() && document.activeElement === document.body) {
        this.refresh();
        if (!this.hidden) this.bodyButton.focus({ preventScroll: true });
      }
    } catch {
      if (stillHere()) this.querySelector("[role=status]").textContent = i18n.t("common.loadError");
    } finally {
      if (this.roomController === controller) this.roomController = this.roomScene = null;
    }
  }

  propReaction(icon, mood, motion, duration, after) {
    this.react(mood, duration, after);
    this.prop.setAttribute("name", icon);
    this.dataset.motion = motion;
  }

  aside(icon, mood, motion) {
    // Busy lessons, open menus and rapid toggles take priority over an aside.
    const now = performance.now();
    if (now < this.nextAside || !get("companionEnabled") || !this.idleAllowed()) return;
    this.nextAside = now + 4500;
    this.propReaction(icon, mood, motion, 1100);
  }

  nextAct() {
    const entering = !this.inTheatre;
    this.inTheatre = true;
    if (!this.programme.length) {
      this.programme = refillProgramme(this.lastTrick);
      if (!this.lastTrick) {
        this.favourite = storage.getString("companionFavourite");
        const index = this.programme.indexOf(this.favourite);
        if (index >= 0) this.programme.push(...this.programme.splice(index, 1));
      }
    }
    this.lastTrick = this.programme.pop();
    this.updateCommands();
    if (entering && !this.menu.hidden) this.menu.firstElementChild.focus({ preventScroll: true });
    this.announce(`acts.${this.lastTrick}`);
    this.perform(this.lastTrick);
  }

  pinAct() {
    const remove = this.favourite === this.lastTrick;
    this.favourite = remove ? "" : this.lastTrick;
    if (remove) storage.remove("companionFavourite");
    else storage.set("companionFavourite", this.lastTrick);
    this.updateCommands();
    this.announce(remove ? "unpinned" : "pinned");
  }

  perform(name, card) {
    const [setup, firstFace, entrance, reveal, lastFace, exit] = tricks[name];
    this.propReaction(setup, firstFace, entrance, card ? 210 : 850, () => {
      if (!card || card.isConnected) this.propReaction(reveal, lastFace, exit, card ? 780 : 1300);
    });
  }

  water() {
    this.setOpen(false, true);
    const { plant, watered } = waterGarden();
    this.announce(watered ? plant : "watered");
    this.propReaction(watered ? "drop" : "butterfly", "thoughtful", watered ? "fall" : "fly", 700, () =>
      this.propReaction(plant, "nestle", "spring", 1700));
  }

  toggleQuiet() {
    const quiet = this.toggleAttribute("resting");
    this.setOpen(false, true);
    this.removeAttribute("blink");
    this.lookAt(null);
    this.announce(quiet ? "resting" : "greeted");
    if (!quiet) this.react("waking");
  }

  guide() {
    this.setOpen(false, true);
    // Whitelist the instruction and neutral actions. Never point to an option,
    // simulate a click, move focus into the quiz or scroll towards a target.
    for (const selector of [GUIDE_ACTIONS, SUBJECTS, "h1"]) {
      for (const element of this.main.querySelectorAll(selector)) {
        if (element.matches(":disabled")) continue;
        const rect = visibleRect(element);
        if (!rect) continue;
        this.removeAttribute("tracking");
        this.lookAt(rect);
        this.react("pointing", 1500);
        this.guideTarget = element;
        element.setAttribute("data-companion-guide", "");
        this.querySelector("[role=status]").textContent = element.getAttribute("aria-label") || element.textContent.trim();
        return;
      }
    }
    this.react("puzzled");
  }

  endGuide() {
    this.guideTarget?.removeAttribute("data-companion-guide");
    this.guideTarget = null;
  }

  breathe() {
    this.setOpen(false, true);
    this.announce("inhale");
    this.react("inhale", 3000, () => {
      this.announce("exhale");
      this.react("exhale", 4000);
    });
  }

  startDice() {
    // Both guesses are possible on the first roll; the second uses all six faces.
    this.firstRoll = 2 + Math.floor(Math.random() * 4);
    delete this.dataset.verdict;
    this.dieIcon.setAttribute("name", `die${this.firstRoll}`);
    this.setAttribute("guessing", "");
    this.updateCommands();
    this.menu.firstElementChild.focus({ preventScroll: true });
    this.querySelector("[role=status]").textContent = i18n.t("companion.firstRoll", { n: this.firstRoll });
  }

  guessDice(higher) {
    if (!this.firstRoll || this.dataset.verdict || this.menu.hidden) return;
    const second = 1 + Math.floor(Math.random() * 6);
    const difference = second - this.firstRoll;
    const outcome = difference === 0 ? "tie" : (difference > 0) === higher ? "win" : "miss";
    this.removeAttribute("guessing");
    this.dataset.verdict = outcome;
    this.querySelector(".companion-score").textContent = `${this.firstRoll}→${second}`;
    this.querySelector("[role=status]").textContent = i18n.t(`companion.${outcome}`, { first: this.firstRoll, n: second });
    this.updateCommands();
    this.menu.firstElementChild.focus({ preventScroll: true });
  }

  jump() {
    const to = chooseJump(this.places, this.place.id, this.visited, this.returning);
    if (!to) return;
    this.setOpen(false, true);
    this.stopIdle();
    const from = this.place.id;
    const scene = this.scene;
    const arrive = () => {
      this.cancelJump();
      this.refresh();
      if (this.hidden || this.scene !== scene || this.place.id !== from) return;
      let destination = this.places.find(place => place.id === to.id);
      if (this.returning && !destination?.home) {
        destination = chooseJump(this.places, from, this.visited, true);
      }
      if (!destination) return;
      this.land(destination);
      this.returning = !destination.home;
      if (Math.random() < 0.09 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        this.react("late-eyes", 350, () => this.react("innocent", 850));
      } else this.react("arrived");
      this.querySelector("[role=status]").textContent = i18n.t("companion.jumped");
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { arrive(); return; }
    this.lookAt({ left: to.x, top: to.y, width: 0, height: 0 });
    this.toggleAttribute("departing", true);
    this.jumpTimer = setTimeout(arrive, 210);
  }
}

customElements.define("lew-companion", Companion);
