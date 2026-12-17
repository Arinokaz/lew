import db, { invalidateCache, replaceWords } from "./db.js";
import { learningWord, matchesDictionary } from "./learning-card.js";
import { CEFR_LEVELS } from "./settings.js";

export function mapWord(raw) {
  if (!Number.isSafeInteger(raw?.id) || raw.id < 0) {
    throw new Error("Invalid raw entry");
  }
  const v = raw.value;
  if (!v || typeof v !== "object") {
    throw new Error(`Entry ${raw.id} has no value`);
  }
  if (typeof v.word !== "string" || !v.word.trim()) {
    throw new Error(`Entry ${raw.id} has invalid word`);
  }
  if (!v.translations || typeof v.translations !== "object") {
    throw new Error(`Entry ${raw.id} has no translations`);
  }
  if (!CEFR_LEVELS.includes(v.level)) {
    throw new Error(`Entry ${raw.id} has no level`);
  }

  return learningWord({
    id: raw.id,
    word: v.word,
    translations: {
      ru: v.translations.ru || "",
      ua: v.translations.ua || "",
    },
    type: v.type || "",
    level: v.level,
    audio: {
      us_mp3: v.us?.mp3 || "",
      us_ogg: v.us?.ogg || "",
      uk_mp3: v.uk?.mp3 || "",
      uk_ogg: v.uk?.ogg || "",
    },
    phonetics: {
      us: v.phonetics?.us || "",
      uk: v.phonetics?.uk || "",
    },
    examples: Array.isArray(v.examples)
      ? v.examples.map((ex) => ({
          en: ex.en || "",
          ru: ex.ru || "",
          ua: ex.ua || "",
        }))
      : [],
  });
}

export function mapAll(rawArray) {
  return rawArray.map(mapWord);
}

export async function importFromArray(rawArray, onProgress, fullDataset = false) {
  if (!Array.isArray(rawArray) || !rawArray.length) throw new Error("Empty dictionary");
  const mapped = [];
  const total = rawArray.length;
  for (let i = 0; i < total; i++) {
    mapped.push(mapWord(rawArray[i]));
    if (onProgress && (i % 500 === 0 || i === total - 1)) {
      onProgress(i + 1, total);
    }
  }
  if (fullDataset) {
    if (!matchesDictionary(mapped)) throw new Error("Incomplete or incompatible Oxford dictionary");
    await replaceWords(mapped);
  } else {
    if (new Set(mapped.map(word => word.id)).size !== total) throw new Error("Duplicate word ID");
    await db.transaction("rw", db.words, () => db.words.bulkPut(mapped));
    invalidateCache("words");
  }
  return { imported: mapped.length, skipped: 0 };
}

export async function importFromUrl(url = "./data/words.json", onProgress) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status}`);
  }
  const raw = await res.json();
  return importFromArray(raw, onProgress, true);
}


export { isImported } from "./db.js";
