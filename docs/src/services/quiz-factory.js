import { getAllWords, getProgressIndex, getWordsByLevel, invalidateCache } from "./db.js";
import { todayKey } from "./date.js";
import { levenshtein, shuffle } from "./random.js";
import { PREVIEW_QUIZ_TYPE } from "./srs.js";
import { maskHeadword } from "../utils/text.js";
import * as settings from "./settings.js";
import * as i18n from "./i18n.js";

const pronunciationIndexes = new WeakMap();

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function invalidateDistractorCache() {
  invalidateCache("words");
  invalidateCache("progress");
}

export { escapeHtml };
export { regexEscape } from "../utils/text.js";

async function choiceOptions(word, activeLevels, { label = w => w.word, audio = false, meaningLang } = {}) {
  const pool = activeLevels?.length && !activeLevels.includes(word.level) ? [] : await getWordsByLevel(word.level);
  const progressMap = pool.length ? await getProgressIndex() : new Map();
  const today = todayKey();
  const accent = audio ? audioAccent(word) : null;
  const sound = accent && pronunciation(word, accent);
  const audioUrl = accent && audioFor(word, accent);
  // An English answer can also enter the pool under another part of speech.
  const excluded = new Set([word.word]);
  if (meaningLang) {
    const meaning = getTranslation(word, meaningLang);
    for (const other of pool) {
      if (meaning && getTranslation(other, meaningLang) === meaning) excluded.add(other.word);
    }
  }
  const candidates = [];
  for (const other of shuffle(pool)) {
    const progress = progressMap.get(other.id);
    if (excluded.has(other.word) || progress?.lastTouchedDate === today) continue;
    if (accent && ((sound && pronunciation(other, accent) === sound) ||
      (audioUrl && audioFor(other, accent) === audioUrl))) continue;
    candidates.push({
      text: label(other),
      distance: audio ? Math.min(4, levenshtein(word.word, other.word)) : 0,
      sameType: other.type === word.type,
      learned: progress?.points >= 40,
    });
  }
  candidates.sort((a, b) => a.distance - b.distance || b.sameType - a.sameType || b.learned - a.learned);
  const options = new Set([label(word)]);
  for (const { text } of candidates) {
    if (text) options.add(text);
    if (options.size === 4) break;
  }
  return shuffle([...options]);
}

function getTranslation(word, lang) {
  return word.translations?.[lang] || word.translations?.ru || "";
}

function audioFor(word, accent) {
  return word.audio?.[`${accent}_mp3`] || word.audio?.[`${accent}_ogg`] || "";
}

function audioAccent(word) {
  const first = settings.get("accent") === "uk" ? "uk" : "us";
  return audioFor(word, first) ? first : first === "uk" ? "us" : "uk";
}

function quizAudioUrl(word) {
  return audioFor(word, audioAccent(word));
}

function pronunciation(word, accent) {
  return word.phonetics?.[accent]?.replace(/[/ˈˌ\s]/g, "") || "";
}

async function audioPrompt(word, lang, quizType) {
  const title = i18n.t(`quizType.${quizType}`);
  const accent = audioAccent(word);
  const sound = pronunciation(word, accent);
  if (!sound) return title;
  const words = await getAllWords();
  let groups = pronunciationIndexes.get(words);
  if (!groups) {
    groups = new Map();
    for (const item of words) {
      for (const variant of ["us", "uk"]) {
        const key = `${variant}:${pronunciation(item, variant)}`;
        if (!groups.has(key)) groups.set(key, new Set());
        groups.get(key).add(item.word);
      }
    }
    pronunciationIndexes.set(words, groups);
  }
  const peers = groups.get(`${accent}:${sound}`);
  if (!peers || (peers.size === 1 && peers.has(word.word))) return title;
  const context = [getTranslation(word, lang), maskHeadword(word.examples?.[0]?.en, word.word)].filter(Boolean);
  return context.length ? `${title} — ${context.join(" · ")}` : title;
}

function quizSpec(tag, attrs) {
  return { tag, attrs };
}

export async function quizEnToL1(word, lang, activeLevels) {
  const { headwordPrompt } = await import("./learning-card.js");
  const correctTr = getTranslation(word, lang);
  const options = await choiceOptions(word, activeLevels, { label: w => getTranslation(w, lang) });
  return quizSpec("quiz-choice", {
    prompt: headwordPrompt(word),
    options: JSON.stringify(options),
    "correct-index": String(options.indexOf(correctTr)),
    "word-type": word.type || "",
  });
}

export async function quizL1ToEn(word, lang, activeLevels) {
  const { translationPrompt } = await import("./learning-card.js");
  const translation = translationPrompt(word, lang);
  const options = await choiceOptions(word, activeLevels, { meaningLang: lang || "ru" });
  return quizSpec("quiz-choice", {
    prompt: translation,
    options: JSON.stringify(options),
    "correct-index": String(options.indexOf(word.word)),
    "word-type": word.type || "",
  });
}

export async function quizAudioToEn(word, lang, activeLevels) {
  const options = await choiceOptions(word, activeLevels, { audio: true });
  return quizSpec("quiz-choice", {
    prompt: i18n.t("quizType.audio-to-en"),
    options: JSON.stringify(options),
    "correct-index": String(options.indexOf(word.word)),
    "audio-url": quizAudioUrl(word),
    "word-type": word.type || "",
  });
}

export async function quizTileL1En(word, lang, mode = "l1") {
  const prompt = mode === "audio" ? await audioPrompt(word, lang, "tile-audio-en")
    : (await import("./learning-card.js")).translationPrompt(word, lang);
  const extra = Math.min(4, Math.max(2, Math.floor(word.word.length / 4)));
  return quizSpec("quiz-letters", {
    prompt,
    target: word.word,
    extra: String(extra),
    "word-type": word.type || "",
    ...(mode === "audio" ? { "audio-url": quizAudioUrl(word) } : {}),
  });
}

export async function quizTileAudioEn(word, lang) {
  return quizTileL1En(word, lang, "audio");
}

export async function quizTypeIn(word, lang) {
  const { translationPrompt } = await import("./learning-card.js");
  return quizSpec("quiz-input", {
    prompt: translationPrompt(word, lang),
    target: word.word,
    "word-type": word.type || "",
  });
}

export async function quizAudioTypeIn(word, lang) {
  return quizSpec("quiz-input", {
    prompt: await audioPrompt(word, lang, "audio-type-in"),
    target: word.word,
    "audio-url": quizAudioUrl(word),
    "word-type": word.type || "",
  });
}

export async function quizCloze(word, lang) {
  const example = word.examples?.[0];
  if (!example) return quizTypeIn(word, lang);
  const masked = maskHeadword(example.en, word.word);
  if (!masked) return quizTypeIn(word, lang);
  const translation = example[lang] || example.ru || "";
  const { spellingHint } = await import("./learning-card.js");
  const hint = spellingHint(word, lang);
  return quizSpec("quiz-cloze", {
    sentence: masked,
    translation: hint ? `${translation} (${hint})` : translation,
    target: word.word,
    "word-type": word.type || "",
  });
}

export async function quizClozeChoice(word, lang, activeLevels) {
  const example = word.examples?.[0];
  if (!example) return quizEnToL1(word, lang, activeLevels);
  const masked = maskHeadword(example.en, word.word);
  if (!masked) return quizEnToL1(word, lang, activeLevels);
  const translation = example[lang] || example.ru || "";
  const options = await choiceOptions(word, activeLevels, { meaningLang: lang || "ru" });
  return quizSpec("quiz-cloze", {
    sentence: masked,
    translation,
    options: JSON.stringify(options),
    "correct-index": String(options.indexOf(word.word)),
    "word-type": word.type || "",
  });
}

export async function quizPreview(word, lang) {
  return quizSpec("quiz-preview", {
    "word-data": JSON.stringify(word),
    lang: lang || "ru",
  });
}

export const QUIZ_FACTORIES = {
  "en-to-l1": quizEnToL1,
  "l1-to-en": quizL1ToEn,
  "audio-to-en": quizAudioToEn,
  "cloze-choice": quizClozeChoice,
  "tile-l1-en": (w, l) => quizTileL1En(w, l, "l1"),
  "tile-audio-en": (w, l) => quizTileL1En(w, l, "audio"),
  "type-in": quizTypeIn,
  "cloze": quizCloze,
  "audio-type-in": quizAudioTypeIn,
  [PREVIEW_QUIZ_TYPE]: quizPreview,
};

export async function buildQuiz(quizType, word, lang, activeLevels) {
  const factory = QUIZ_FACTORIES[quizType];
  if (!factory) throw new Error(`Unknown quiz type: ${quizType}`);
  return factory(word, lang, activeLevels);
}

export const QUIZ_TYPES = Object.keys(QUIZ_FACTORIES).filter(
  (t) => t !== PREVIEW_QUIZ_TYPE
);

export function xpForQuizType(quizType, correct) {
  if (!correct) return 1;
  if (quizType === PREVIEW_QUIZ_TYPE) return 1;
  switch (quizType) {
    case "type-in":
    case "cloze":
    case "audio-type-in":
      return 10;
    case "tile-l1-en":
    case "tile-audio-en":
      return 8;
    case "cloze-choice":
      return 7;
    default:
      return 5;
  }
}
