import { collections } from "../../data/phrases.js";

export const topics = Object.keys(collections);
const phrases = new Map();
for (const topic of topics) {
  for (const [id, en, ru, ua] of collections[topic]) {
    phrases.set(id, { topic, en, ru, ua });
  }
}

// Keep collocations separate from graded sentences and saved progress.
export function phraseFor(id) {
  return phrases.get(id);
}
