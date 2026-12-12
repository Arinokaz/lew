import { shuffle } from "../services/random.js";

// Two beats per trick: an object sets up the joke, a second object finishes it.
// The same props fit inside the visor when the OS turns motion off.
export const tricks = {
  rain:      ["drop", "wide", "fall", "umbrella", "peek", "spring"],
  paper:     ["letter", "squint", "fold", "plane", "wide", "fly"],
  snow:      ["snowflake", "round", "float", "drop", "puzzled", "fall"],
  hat:       ["hat", "innocent", "dip", "rabbit", "wide", "spring"],
  bubble:    ["bubble", "round", "float", "sparkle", "puzzled", "pop"],
  magnet:    ["magnet", "squint", "dip", "clip", "wide", "snap"],
  kite:      ["leaf", "peek", "fly", "kite", "happy", "float"],
  drum:      ["drum", "steady", "spring", "note", "secret", "fly"],
  butterfly: ["leaf", "sleepy", "dip", "butterfly", "wide", "fly"],
  star:      ["sparkle", "wide", "fall", "pocket", "innocent", "dip"],
  clock:     ["learn", "sleepy", "rock", "bell", "wide", "rock"],
  tea:       ["drop", "thoughtful", "fall", "cup", "nestle", "float"],
};

// Draw a full shuffled programme before repeating; avoid an encore across
// the seam as well. This bag lives only for the lifetime of the companion.
export function refillProgramme(previous, rng = Math.random) {
  const programme = shuffle(Object.keys(tricks), rng);
  if (programme.at(-1) === previous) {
    const last = programme.length - 1;
    [programme[0], programme[last]] = [programme[last], programme[0]];
  }
  return programme;
}

export function wordTrick(word) {
  return word?.type === "noun" && Object.hasOwn(tricks, word.word) ? word.word : null;
}

const DESK_JOBS = {
  dictionary: ["bookmark", "thoughtful", "dip"],
  stats: ["abacus", "squint", "slide"],
  settings: ["settings", "squint", "turn"],
  learn: ["pencil", "round", "scribble"],
  repeat: ["repeat", "peek", "turn"],
  quiz: ["die5", "wide", "rock"],
  onboarding: ["wave", "hello", "rock"],
};
const HOBBIES = [
  ["cloth", "polishing", "wipe"],
  ["cookie", "nibbling", "dip"],
  ["bubble", "round", "spring"],
];

export function deskPastime(page, hour, turn) {
  if (turn % 2) return HOBBIES[Math.floor(turn / 2) % HOBBIES.length];
  if (page === "dashboard") {
    if (hour < 6 || hour >= 21) return ["moon", "sleepy", "float"];
    if (hour < 12) return ["cup", "waking", "spring"];
    return ["plane", "peek", "fly"];
  }
  return DESK_JOBS[page] || ["pencil", "thoughtful", "scribble"];
}
