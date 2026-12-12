import db from "./db.js";
import { todayKey } from "./date.js";
import { levenshtein, shuffle } from "./random.js";
import { PREVIEW_QUIZ_TYPE } from "./srs.js";
import * as settings from "./settings.js";
import * as i18n from "./i18n.js";

const CACHE_TTL_MS = 5 * 60 * 1000;
const _distractorCache = new Map();
const _progressIndexCache = { today: null, map: new Map() };

function regexEscape(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getCached(key) {
  const entry = _distractorCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    _distractorCache.delete(key);
    return null;
  }
  return entry.words;
}

function setCached(key, words) {
  if (_distractorCache.size > 64) {
    const oldest = _distractorCache.keys().next().value;
    if (oldest) _distractorCache.delete(oldest);
  }
  _distractorCache.set(key, { words, ts: Date.now() });
}

async function getPool(word, activeLevels) {
  if (activeLevels?.length && !activeLevels.includes(word.level)) {
    return [];
  }
  const key = word.level;
  let pool = getCached(key);
  if (!pool) {
    pool = await db.words
      .where("level")
      .equals(word.level)
      .toArray();
    setCached(key, pool);
  }
  return pool;
}

async function getProgressIndex() {
  const today = todayKey();
  if (_progressIndexCache.today === today && _progressIndexCache.map.size > 0) {
    return _progressIndexCache.map;
  }
  const all = await db.progress.toArray();
  const map = new Map();
  for (const p of all) {
    map.set(p.wordId, p);
  }
  _progressIndexCache.today = today;
  _progressIndexCache.map = map;
  return map;
}

export function invalidateDistractorCache() {
  _distractorCache.clear();
  _progressIndexCache.today = null;
  _progressIndexCache.map = new Map();
}

export { escapeHtml, regexEscape };

async function choiceOptions(word, activeLevels, label = w => w.word, audio = false) {
  const pool = await getPool(word, activeLevels);
  const progressMap = await getProgressIndex();
  const today = todayKey();
  const candidates = [];
  for (const other of shuffle(pool)) {
    const progress = progressMap.get(other.id);
    if (other.word === word.word || progress?.lastTouchedDate === today) continue;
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

function quizAudioUrl(word) {
  const first = settings.get("accent") === "uk" ? "uk" : "us";
  const other = first === "uk" ? "us" : "uk";
  return word.audio?.[`${first}_mp3`] || word.audio?.[`${first}_ogg`] ||
    word.audio?.[`${other}_mp3`] || word.audio?.[`${other}_ogg`] || "";
}

function quizSpec(tag, attrs) {
  return { tag, attrs };
}

export async function quizEnToL1(word, lang, activeLevels) {
  const correctTr = getTranslation(word, lang);
  const options = await choiceOptions(word, activeLevels, w => getTranslation(w, lang));
  return quizSpec("quiz-choice", {
    prompt: word.word,
    options: JSON.stringify(options),
    "correct-index": String(options.indexOf(correctTr)),
    "word-type": word.type || "",
  });
}

export async function quizL1ToEn(word, lang, activeLevels) {
  const translation = getTranslation(word, lang);
  const options = await choiceOptions(word, activeLevels);
  return quizSpec("quiz-choice", {
    prompt: translation,
    options: JSON.stringify(options),
    "correct-index": String(options.indexOf(word.word)),
    "word-type": word.type || "",
  });
}

export async function quizAudioToEn(word, lang, activeLevels) {
  const options = await choiceOptions(word, activeLevels, undefined, true);
  return quizSpec("quiz-choice", {
    prompt: i18n.t("quizType.audio-to-en"),
    options: JSON.stringify(options),
    "correct-index": String(options.indexOf(word.word)),
    "audio-url": quizAudioUrl(word),
    "word-type": word.type || "",
  });
}

export async function quizTileL1En(word, lang, mode = "l1") {
  const extra = Math.min(4, Math.max(2, Math.floor(word.word.length / 4)));
  return quizSpec("quiz-letters", {
    prompt: mode === "audio" ? i18n.t("quizType.tile-audio-en") : getTranslation(word, lang),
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
  return quizSpec("quiz-input", {
    prompt: getTranslation(word, lang),
    target: word.word,
    "word-type": word.type || "",
  });
}

export async function quizAudioTypeIn(word, lang) {
  return quizSpec("quiz-input", {
    prompt: i18n.t("quizType.audio-type-in"),
    target: word.word,
    "audio-url": quizAudioUrl(word),
    "word-type": word.type || "",
  });
}

export async function quizCloze(word, lang) {
  const example = word.examples?.[0];
  if (!example) return quizTypeIn(word, lang);
  const sentence = example.en;
  const escaped = regexEscape(word.word);
  const regex = new RegExp(`\\b${escaped}\\b`, "i");
  const masked = sentence.replace(regex, "___");
  if (masked === sentence) return quizTypeIn(word, lang);
  const translation = example[lang] || example.ru || "";
  return quizSpec("quiz-cloze", {
    sentence: masked,
    translation,
    target: word.word,
    "word-type": word.type || "",
  });
}

export async function quizClozeChoice(word, lang, activeLevels) {
  const example = word.examples?.[0];
  if (!example) return quizEnToL1(word, lang, activeLevels);
  const sentence = example.en;
  const escaped = regexEscape(word.word);
  const regex = new RegExp(`\\b${escaped}\\b`, "i");
  const masked = sentence.replace(regex, "___");
  if (masked === sentence) return quizEnToL1(word, lang, activeLevels);
  const translation = example[lang] || example.ru || "";
  const options = await choiceOptions(word, activeLevels);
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
