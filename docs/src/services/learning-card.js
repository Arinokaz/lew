import { examples, pronunciations, recordings, senses } from "../../data/learning-cards.js";
import { maskHeadword } from "../utils/text.js";
import { shuffle } from "./random.js";
import { CEFR_LEVELS } from "./settings.js";
import { isOxfordAudio } from "../utils/audio-url.js";
import { phraseFor } from "./phrases.js";

// Two probes per starting band. These are suggestions, never graded attempts.
export function placementCards(lang) {
  const groups = [
    [663, 4230, 1643, 539, 1334, 2015, 3817, 3304],
    [3901, 4413, 917, 3464, 761, 4609, 1955, 2972],
    [1614, 4886, 380, 995, 57, 630, 2151, 3792],
    [1231, 2529, 1298, 3086, 684, 1095, 1961, 288],
  ];
  return groups.flatMap(([a, b, ...others]) => [a, b].map((id, index) => ({
    word: senses[id][0],
    level: senses[id][2],
    options: shuffle([id, ...others.slice(index * 3, index * 3 + 3)]).map(option => ({
      text: senses[option][lang === "ua" ? 4 : 3], correct: option === id,
    })),
  })));
}

export function startPlacement(lang) {
  const cards = placementCards(lang);
  const scores = Object.fromEntries(CEFR_LEVELS.slice(0, -1).map(level => [level, 0]));
  let index = 0;
  return {
    cards,
    get index() { return index; },
    answer(option) {
      const card = cards[index++];
      if (card.options[option]?.correct) scores[card.level]++;
      if (index < cards.length) return null;

      // One early slip can be offset by harder answers. Never skip a band with two misses.
      const correct = Object.values(scores).reduce((sum, n) => sum + n, 0);
      const limit = Math.floor(correct / 2);
      const level = CEFR_LEVELS.find((band, i) => i === limit || scores[band] === 0);
      return { level, correct, total: cards.length, scores };
    },
  };
}

function senseFor(word) {
  const sense = senses[word?.id];
  return sense && sense[0] === word.word && sense[1] === word.type && sense[2] === word.level
    ? sense : null;
}

export function validIdentity(word) {
  return !Object.hasOwn(senses, word.id) || Boolean(senseFor(word));
}

export function validRecordings(word) {
  return Object.values(word.audio || {}).every(url => url === "" || isOxfordAudio(url));
}

export function matchesDictionary(words) {
  if (words.length !== Object.keys(senses).length) return false;
  const ids = new Set();
  return words.every(word => {
    if (!senseFor(word) || ids.has(word.id) || !validRecordings(word)) return false;
    ids.add(word.id);
    const example = word.examples?.[0];
    return [word.translations?.ru, word.translations?.ua, example?.en, example?.ru, example?.ua,
      word.audio?.us_mp3, word.audio?.uk_mp3, word.phonetics?.us, word.phonetics?.uk]
      .every(value => typeof value === "string" && value.trim()) && Boolean(maskHeadword(example.en, word.word));
  });
}

export function learningWord(word) {
  const sense = senseFor(word);
  if (!sense) return word;
  const result = { ...word, translations: { ...word.translations, ru: sense[3], ua: sense[4] } };
  if (pronunciations[word.id]) {
    const [us, uk] = pronunciations[word.id];
    result.phonetics = { us, uk };
  }
  if (recordings[word.id]) {
    result.audio = { ...word.audio };
    for (const [accent, path] of Object.entries(recordings[word.id])) {
      const base = `https://www.oxfordlearnersdictionaries.com/media/english/${accent}_pron`;
      result.audio[`${accent}_mp3`] = `${base}/${path}.mp3`;
      result.audio[`${accent}_ogg`] = `${base}_ogg/${path}.ogg`;
    }
  }
  if (examples[word.id]) {
    const [en, ru, ua] = examples[word.id];
    result.examples = [{ en, ru, ua }, ...(word.examples || []).slice(1)];
  }
  return result;
}

const glossGroups = new Map();
const headwordCounts = new Map();
for (const [headword, type] of Object.values(senses)) {
  const key = `${type}:${headword}`;
  headwordCounts.set(key, (headwordCounts.get(key) || 0) + 1);
}

export function headwordPrompt(word) {
  if (senseFor(word) && headwordCounts.get(`${word.type}:${word.word}`) > 1) {
    return word.examples?.[0]?.en || word.word;
  }
  return word.word;
}

function groupsFor(lang) {
  if (glossGroups.has(lang)) return glossGroups.get(lang);
  const groups = new Map();
  for (const [headword, type, , ru, ua] of Object.values(senses)) {
    const key = `${type}:${lang === "ua" ? ua : ru}`;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key).add(headword);
  }
  glossGroups.set(lang, groups);
  return groups;
}

export function spellingHint(word, lang) {
  const gloss = word.translations?.[lang] || word.translations?.ru || "";
  if (!senseFor(word)) return "";
  const group = groupsFor(lang).get(`${word.type}:${gloss}`);
  if (!group || group.size < 2) return "";

  // Show just enough spelling to distinguish synonyms of the same length.
  const target = word.word;
  const peers = [...group].filter(other => other !== target && other.length === target.length);
  let length = 1;
  while (length < target.length && peers.some(other => other.startsWith(target.slice(0, length)))) length++;
  // If only the last letter differs, show that letter rather than the whole answer.
  if (length === target.length) return "·".repeat(length - 1) + target.at(-1);
  return target.slice(0, length) + "·".repeat(target.length - length);
}

export function translationPrompt(word, lang) {
  const gloss = word.translations?.[lang] || word.translations?.ru || "";
  const hint = spellingHint(word, lang);
  if (!hint) return gloss;
  const context = maskHeadword(phraseFor(word.id)?.en, word.word)
    || maskHeadword(word.examples?.[0]?.en, word.word);
  return context ? `${gloss} (${hint}) — ${context}` : `${gloss} (${hint})`;
}
