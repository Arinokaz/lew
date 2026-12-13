export function regexEscape(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function maskHeadword(sentence, headword) {
  if (!sentence || !headword) return null;
  const matches = [...sentence.matchAll(new RegExp(`\\b${regexEscape(headword)}\\b`, "gi"))];
  if (matches.length !== 1) return null;
  const start = matches[0].index;
  return sentence.slice(0, start) + "___" + sentence.slice(start + headword.length);
}
