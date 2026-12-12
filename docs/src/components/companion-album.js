import { postcards } from "../services/companion-memory.js";
import { getWordsByIds, withTimeout } from "../services/db.js";
import { get } from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import { escapeHtml } from "../utils/html.js";
import { openInfoDialog } from "./dialog.js";

// Loaded only when the album is opened. Resolve at most seven IDs, in the
// current dictionary and translation language, without touching SRS or stats.
export async function showAlbum(stillHere, signal) {
  const cards = postcards().reverse();
  let words;
  try {
    words = cards.length ? await withTimeout(getWordsByIds(cards.map(c => c.id)), 3000, null) : [];
  } catch {
    words = null;
  }
  if (!stillHere()) return;
  const lang = get("translationLang");
  const dates = new Intl.DateTimeFormat(i18n.getLang() === "ua" ? "uk" : i18n.getLang(), { month: "short", day: "numeric" });
  const pages = cards.map(({ day, id }) => {
    const word = words?.find(w => w.id === id);
    const date = new Date(`${day}T12:00:00`);
    if (typeof word?.word !== "string" || !word.word || !Number.isFinite(date.getTime())) return "";
    return `<details class="companion-postcard"><summary>${escapeHtml(dates.format(date))} ·
      <b lang="en">${escapeHtml(word.word.charAt(0).toUpperCase())}…</b>
      ${escapeHtml(word.translations?.[lang] || word.translations?.ru)}</summary>
      <strong lang="en">${escapeHtml(word.word)}</strong> <small lang="en">${escapeHtml(word.type)}</small></details>`;
  }).join("");
  await openInfoDialog({
    signal,
    title: i18n.t("companion.album"),
    html: words === null ? escapeHtml(i18n.t("common.loadError")) :
      `<p>${escapeHtml(i18n.t(pages ? "companion.albumHint" : "companion.albumEmpty"))}</p>${pages}`,
  });
  return true;
}
