import { pickRandom, shuffle } from "../services/random.js";
import * as i18n from "../services/i18n.js";
import { escapeHtml, escapeAttr } from "../utils/html.js";
import { openInfoDialog } from "./dialog.js";
import { getWordsByIds, withTimeout } from "../services/db.js";
import { postcards } from "../services/companion-memory.js";
import { get } from "../services/settings.js";

const GAMES = { repair: "settings", post: "letter", echo: "audio", mirror: "arrowLeft", pairs: "pocket", lamps: "sparkle" };
const SYMBOLS = ["leaf", "drop", "sparkle"];
const DIRECTIONS = ["arrowLeft", "arrowRight", "arrowUp", "arrowDown"];
const MIRROR = { arrowLeft: "arrowRight", arrowRight: "arrowLeft", arrowUp: "arrowUp", arrowDown: "arrowDown" };
// The playroom's vocabulary travels with the optional module, not with
// the quiz. All visible instructions and tile names use the current UI language.
const COPY = {
  ru: {
    invitation: "Во что сыграем? Можно подумать сколько угодно.", echo: "Эхо", mirror: "Кривое зеркало", pairs: "Парные карманы", lamps: "Ночник",
    echoHint: "Запомни три стрелки на моём экране. Спрячь их и повтори в том же порядке.",
    mirrorHint: "Будь моим отражением: лево и право меняются местами, а верх и низ — нет.",
    pairsHint: "В шести карманах спрятались три пары. Заглядывай в два за раз.",
    lampsHint: "Зажжём три звезды. Кнопка переключает свою лампу и соседние. Луна означает, что лампа погасла.",
    echoEnd: "Точь-в-точь мой сигнал! Теперь у нас свой код.", mirrorEnd: "Синхронно! Уже не пойму, кто из нас отражение.",
    pairsEnd: "Наконец-то в моих карманах порядок.", lampsEnd: "Все звёзды горят. Спасибо за уют!",
    home: "Другие игры", again: "Ещё раз", ready: "Запомнил, спрячь", peek: "Посмотреть снова", turn: "Закрыть два кармана",
    gotIt: "Есть!", tryAgain: "Почти! Попробуй ещё, начатое сохранилось.", keepLooking: "Разные. Запомни, где они.", matched: "Нашли пару!",
    arrowLeft: "Влево", arrowRight: "Вправо", arrowUp: "Вверх", arrowDown: "Вниз", leaf: "Лист", drop: "Капля", sparkle: "Звезда",
    lit: "Горит", dark: "Погасла", back: "Закрытый карман",
    repair: "Буквенная мастерская", post: "Почтальон", repairHint: "В слове отвалилась буква. Поможешь поставить её на место?",
    postHint: "У меня письмо на английском. В какой конверт с переводом его положить?",
    repairEnd: "Держится! Слово снова цело.", postEnd: "Письмо нашло свой конверт.", sample: "Из кармана робота", souvenir: "Из наших открыток",
  },
  ua: {
    invitation: "У що зіграємо? Думай скільки хочеш.", echo: "Відлуння", mirror: "Криве дзеркало", pairs: "Парні кишеньки", lamps: "Нічник",
    echoHint: "Запам’ятай три стрілки на моєму екрані. Сховай їх і повтори в тому самому порядку.",
    mirrorHint: "Будь моїм відображенням: ліворуч і праворуч міняються місцями, а верх і низ — ні.",
    pairsHint: "У шести кишеньках сховалися три пари. Зазирни у дві за раз.",
    lampsHint: "Запалімо три зірки. Кнопка перемикає свою лампу й сусідні. Місяць означає, що лампа згасла.",
    echoEnd: "Точнісінько мій сигнал! Тепер у нас свій код.", mirrorEnd: "Синхронно! То хто з нас відображення?",
    pairsEnd: "Нарешті в моїх кишенях лад.", lampsEnd: "Усі зірки сяють. Дякую за затишок!",
    home: "Інші ігри", again: "Ще раз", ready: "Запам’ятав, сховай", peek: "Подивитися ще раз", turn: "Закрити дві кишеньки",
    gotIt: "Є!", tryAgain: "Майже! Спробуй ще, розпочате збережено.", keepLooking: "Різні. Запам’ятай, де вони.", matched: "Знайшли пару!",
    arrowLeft: "Ліворуч", arrowRight: "Праворуч", arrowUp: "Угору", arrowDown: "Униз", leaf: "Листок", drop: "Крапля", sparkle: "Зірка",
    lit: "Світиться", dark: "Згасла", back: "Закрита кишенька",
    repair: "Майстерня літер", post: "Листоноша", repairHint: "Зі слова випала літера. Допоможеш повернути її на місце?",
    postHint: "У мене лист англійською. У який конверт із перекладом його покласти?",
    repairEnd: "Тримається! Слово знову ціле.", postEnd: "Лист знайшов свій конверт.", sample: "З кишеньки робота", souvenir: "З наших листівок",
  },
  en: {
    invitation: "What shall we play? Take as long as you like.", echo: "Echo", mirror: "Mirror me", pairs: "Pocket pairs", lamps: "Night light",
    echoHint: "Remember the three arrows on my screen. Hide them, then repeat them in order.",
    mirrorHint: "Be my reflection: swap left and right, but keep up and down.",
    pairsHint: "Three pairs hide in six pockets. Peek into two at a time.",
    lampsHint: "Light all three stars. Each switch toggles its lamp and its neighbours. A moon is an unlit lamp.",
    echoEnd: "That’s my signal! Now we share a secret code.", mirrorEnd: "In sync! Which one of us is the reflection?",
    pairsEnd: "My pockets are finally tidy.", lampsEnd: "All stars lit. Thanks for making it cosy!",
    home: "Other games", again: "Play again", ready: "Ready, hide them", peek: "Look again", turn: "Close both pockets",
    gotIt: "Got it!", tryAgain: "Almost! Try again from this step.", keepLooking: "Different. Remember where they are.", matched: "A pair!",
    arrowLeft: "Left", arrowRight: "Right", arrowUp: "Up", arrowDown: "Down", leaf: "Leaf", drop: "Drop", sparkle: "Star",
    lit: "Lit", dark: "Off", back: "Closed pocket",
    repair: "Letter workshop", post: "Post office", repairHint: "A letter fell out of this word. Can you fit it back in?",
    postHint: "I’ve got a letter in English. Which translation is on its envelope?",
    repairEnd: "It fits! The word is good as new.", postEnd: "The letter has found its envelope.", sample: "From my pocket", souvenir: "From our postcards",
  },
};
const t = key => COPY[i18n.getLang()][key];
const icon = name => `<lew-icon name="${name}" size="22" aria-hidden="true"></lew-icon>`;
const SAMPLES = [
  { word: "moon", translations: { ru: "луна", ua: "місяць" } },
  { word: "pocket", translations: { ru: "карман", ua: "кишеня" } },
  { word: "leaf", translations: { ru: "лист растения", ua: "листок рослини" } },
];

function button(key, content, label, disabled = false) {
  return `<button type="button" class="btn btn--secondary" data-key="${key}" aria-label="${escapeAttr(label)}" ${disabled ? "disabled" : ""}>${content}</button>`;
}

class CompanionArcade extends HTMLElement {
  connectedCallback() {
    this.innerHTML = '<div class="pocket-table"></div><span class="visually-hidden" role="status" aria-atomic="true"></span>';
    this.table = this.firstElementChild;
    this.status = this.lastElementChild;
    this.addEventListener("click", this.choose);
    this.home();
  }

  disconnectedCallback() {
    this.wordRequest = null;
    this.removeEventListener("click", this.choose);
  }

  home() {
    this.wordRequest = null;
    this.game = null;
    delete this.dataset.game;
    this.status.textContent = "";
    this.table.innerHTML = `<p>${escapeHtml(t("invitation"))}</p><div class="pocket-games">${Object.entries(GAMES).map(([key, image]) =>
      button(key, `${icon(image)} ${escapeHtml(t(key))}`, t(key))).join("")}</div>`;
  }

  start(game) {
    this.game = game;
    this.dataset.game = game;
    this.message = "";
    this.done = this.covered = false;
    this.flips = [];
    this.matched = new Set();
    this.progress = 0;
    this.revealed = "";
    if (game === "echo") this.sequence = Array.from({ length: 3 }, () => pickRandom(DIRECTIONS.slice(0, 2)));
    if (game === "mirror") this.sequence = shuffle(DIRECTIONS).slice(0, 3);
    if (game === "pairs") this.tiles = shuffle([...SYMBOLS, ...SYMBOLS]);
    if (game === "lamps") this.lights = 1 + Math.floor(Math.random() * 6);
  }

  async wordRound(game) {
    const request = this.wordRequest = {};
    const ids = postcards().map(c => c.id);
    let words = [];
    if (ids.length) {
      try {
        words = await withTimeout(getWordsByIds(ids), 2000, []);
      } catch {
        // Guest words also work before import and while storage is unavailable.
      }
    }
    if (request !== this.wordRequest || !this.isConnected) return;
    const lang = get("translationLang") === "ua" ? "ua" : "ru";
    const eligible = words.filter(w => typeof w.word === "string" && /[a-z]/i.test(w.word) && typeof w.translations?.[lang] === "string" && w.translations[lang]);
    const pool = eligible.length ? eligible : SAMPLES;
    const other = pool.filter(w => w.word !== this.card?.word);
    this.card = pickRandom(other.length ? other : pool);
    this.translation = this.card.translations[lang];
    this.source = eligible.length ? "souvenir" : "sample";
    this.start(game);
    if (game === "repair") {
      const letters = Array.from(this.card.word);
      const gaps = letters.map((ch, i) => /[a-z]/i.test(ch) ? i : -1).filter(i => i >= 0);
      const index = pickRandom(gaps);
      this.solution = letters[index].toLowerCase();
      letters[index] = "▢";
      this.clue = letters.join("");
      const decoy = pickRandom(Array.from("abcdefghijklmnopqrstuvwxyz").filter(ch => ch !== this.solution));
      this.choices = shuffle([this.solution, decoy]);
    } else {
      this.solution = this.translation;
      this.clue = this.card.word;
      const decoys = [...eligible, ...SAMPLES].filter(w => w.word !== this.card.word && w.translations[lang] !== this.solution);
      this.choices = shuffle([this.solution, pickRandom(decoys).translations[lang]]);
    }
    this.render();
  }

  choose = event => {
    const item = event.target.closest("button[data-key]");
    if (!item || item.disabled) return;
    const key = item.dataset.key;
    this.wordRequest = null;
    const next = key === "again" ? this.game : key;
    if (next === "post" || next === "repair") {
      this.wordRound(next);
      return;
    }
    if (key === "home") {
      const previous = this.game;
      this.home();
      this.querySelector(`[data-key="${previous}"]`).focus();
      return;
    }
    if (Object.hasOwn(GAMES, key)) this.start(key);
    else if (key === "again") this.start(this.game);
    else if (key === "cover") this.covered = true;
    else if (this.game === "repair" || this.game === "post") {
      this.done = this.choices[Number(key)] === this.solution;
      this.message = this.done ? "" : "tryAgain";
    } else if (key === "uncover") {
      this.covered = false;
      this.progress = 0;
      this.message = "";
    } else if (key === "turn") {
      this.flips = [];
      this.revealed = "";
      this.message = "";
    } else if (this.game === "pairs") this.flip(Number(key));
    else if (this.game === "lamps") {
      // Each switch toggles its lamp and its immediate neighbours.
      this.lights ^= [3, 7, 6][Number(key)];
      this.done = this.lights === 7;
    } else {
      const cue = this.sequence[this.progress];
      const expected = this.game === "echo" ? cue : MIRROR[cue];
      if (key === expected) {
        this.done = ++this.progress === this.sequence.length;
        this.message = this.done ? "" : "gotIt";
      } else {
        this.message = "tryAgain";
      }
    }
    this.render(key);
  };

  flip(index) {
    this.revealed = `${index + 1}: ${t(this.tiles[index])}`;
    this.flips.push(index);
    if (this.flips.length !== 2) return;
    const [a, b] = this.flips;
    if (this.tiles[a] !== this.tiles[b]) {
      this.message = "keepLooking";
      return;
    }
    this.matched.add(a).add(b);
    this.flips = [];
    this.done = this.matched.size === this.tiles.length;
    this.message = "matched";
  }

  board() {
    if (this.done) return button("again", escapeHtml(t("again")), t("again"));
    if (this.game === "repair" || this.game === "post") {
      return this.choices.map((choice, i) => button(i, escapeHtml(choice), choice)).join("");
    }
    if (this.game === "pairs") {
      const tiles = this.tiles.map((symbol, i) => {
        const faceUp = this.flips.includes(i) || this.matched.has(i);
        const name = faceUp ? t(symbol) : t("back");
        return button(i, faceUp ? icon(symbol) : String(i + 1), `${i + 1}: ${name}`, faceUp || this.flips.length === 2);
      });
      if (this.flips.length === 2) tiles.push(button("turn", escapeHtml(t("turn")), t("turn")));
      return tiles.join("");
    }
    if (this.game === "lamps") {
      return [0, 1, 2].map(i => {
        const lit = this.lights & (1 << i);
        return button(i, icon(lit ? "sparkle" : "moon"), `${i + 1}: ${t(lit ? "lit" : "dark")}`);
      }).join("");
    }
    if (this.game === "echo" && !this.covered) return button("cover", escapeHtml(t("ready")), t("ready"));
    const keys = this.game === "echo" ? DIRECTIONS.slice(0, 2) : DIRECTIONS;
    let buttons = keys.map(k => button(k, icon(k), t(k))).join("");
    if (this.game === "echo") buttons += button("uncover", escapeHtml(t("peek")), t("peek"));
    return buttons;
  }

  render(key) {
    let cues = [];
    if (!this.done && this.game === "echo" && !this.covered) cues = this.sequence;
    if (!this.done && this.game === "mirror") cues = [this.sequence[this.progress]];
    const result = this.done ? t(`${this.game}End`) : t(`${this.game}Hint`);
    const verbal = this.game === "repair" || this.game === "post";
    const label = verbal ? `<small>${escapeHtml(t(this.source))}</small><p>
      <strong lang="en">${escapeHtml(this.done ? this.card.word : this.clue)}</strong>
      ${this.done || this.game === "repair" ? ` · ${escapeHtml(this.translation)}` : ""}</p>` : "";
    const step = !this.done && (this.game === "mirror" || (this.game === "echo" && this.covered))
      ? `${this.progress + 1} / 3` : "";
    const feedback = this.message && !this.done ? t(this.message) : "";
    this.table.innerHTML = `<h3>${escapeHtml(t(this.game))}</h3>
      <p>${escapeHtml(result)}</p>
      ${label}
      <div class="pocket-cues">${icon(this.done ? "wave" : GAMES[this.game])}
        ${cues.map(icon).join("")} <span>${step}</span></div>
      ${feedback ? `<p>${escapeHtml(feedback)}</p>` : ""}
      <div class="pocket-games">${this.board()}</div>
      ${button("home", escapeHtml(t("home")), t("home"))}`;
    // Keep the keyboard on the same control when possible; advance from a
    // revealed tile to the next playable one without a timer or a focus trap.
    const target = this.querySelector(`[data-key="${key}"]:enabled`) || this.querySelector("button:enabled");
    target?.focus({ preventScroll: true });
    const clue = verbal && !this.done ? [this.clue, this.game === "repair" ? this.translation : ""] : [];
    const lamps = this.game === "lamps" && !this.done
      ? [0, 1, 2].map(i => `${i + 1}: ${t(this.lights & (1 << i) ? "lit" : "dark")}`) : [];
    this.status.textContent = [
      this.done || key === this.game || key === "again" || key === undefined ? result : "",
      ...clue, ...cues.map(t), ...lamps, step, this.revealed, feedback,
    ].filter(Boolean).join(" · ");
  }
}

customElements.define("companion-arcade", CompanionArcade);

export async function showArcade(signal) {
  await openInfoDialog({ title: i18n.t("companion.arcade"), html: "<companion-arcade></companion-arcade>", signal });
  return true;
}
