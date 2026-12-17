import { todayKey } from "./date.js";
import * as storage from "./storage.js";

const KEY = "companionPostcards";
const LIMIT = 7;

const GROWTH = ["seed", "sprout", "bud", "flower"];

// Water once per local date. A fully grown flower stays, even after months
// away. Repeated taps, bad local data and an older clock cannot add a stage.
export function waterGarden(day = todayKey()) {
  const saved = storage.get("companionGarden");
  const index = GROWTH.indexOf(saved?.plant);
  const watered = index < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(saved.day) || saved.day < day;
  const plant = GROWTH[Math.min(GROWTH.length - 1, index + Number(watered))];
  if (watered && !storage.set("companionGarden", { plant, day })) return { failed: true };
  return { plant, watered };
}

export function postcards() {
  return storage.getArray(KEY).slice(-LIMIT).filter(card =>
    Number.isSafeInteger(card?.id) && card.id >= 0 && typeof card.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(card.day));
}

export function postcardWord(answers, day = todayKey()) {
  const cards = postcards();
  if (cards.some(card => card.day === day)) return;
  const recalled = answers.filter(({ correct, skipped, studied, word }) =>
    correct && !skipped && !studied && Number.isSafeInteger(word?.id) && word.id >= 0);
  const saved = new Set(cards.map(card => card.id));
  return (recalled.find(({ word }) => !saved.has(word.id)) || recalled[0])?.word;
}

export async function savePostcard(id, day = todayKey()) {
  if (!Number.isSafeInteger(id) || id < 0) return "failed";
  const save = () => {
    const cards = postcards();
    if (cards.some(card => card.day === day)) return "already-saved";
    storage.set(KEY, [...cards, { day, id }].slice(-LIMIT));
    return postcards().some(card => card.day === day && card.id === id) ? "saved" : "failed";
  };
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(`lew.${KEY}`, save) : save();
}
