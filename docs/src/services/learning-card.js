import { examples, senses } from "../../data/learning-cards.js";
import { maskHeadword } from "../utils/text.js";

function senseFor(word) {
  const sense = senses[word?.id];
  return sense && sense[0] === word.word && sense[1] === word.type && sense[2] === word.level
    ? sense : null;
}

export function learningWord(word) {
  const sense = senseFor(word);
  if (!sense) return word;
  const result = { ...word, translations: { ...word.translations, ru: sense[3], ua: sense[4] } };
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
  const context = maskHeadword(word.examples?.[0]?.en, word.word);
  return context ? `${gloss} (${hint}) — ${context}` : `${gloss} (${hint})`;
}
