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
  if (watered) storage.set("companionGarden", { plant, day });
  return { plant, watered };
}

export function postcards() {
  return storage.getArray(KEY).slice(-LIMIT).filter(card =>
    Number.isSafeInteger(card?.id) && card.id >= 0 && typeof card.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(card.day));
}

// Keep a souvenir, not an answer log. A day without a lesson costs nothing.
export function rememberLesson(answers, day = todayKey()) {
  const cards = postcards();
  if (cards.some(card => card.day === day)) return null;
  const recalled = answers.filter(a => a.correct && !a.skipped && !a.studied && Number.isSafeInteger(a.word?.id) && a.word.id >= 0);
  const chosen = recalled.find(a => !cards.some(card => card.id === a.word.id)) || recalled[0];
  if (!chosen) return null;
  storage.set(KEY, [...cards, { day, id: chosen.word.id }].slice(-LIMIT));
  return chosen.word;
}
