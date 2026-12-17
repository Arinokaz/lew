import { get } from "../services/settings.js";
import { t } from "../services/i18n.js";
import { escapeAttr, escapeHtml } from "../utils/html.js";
import { phraseMarkup } from "./phrase.js";
import "./audio-player.js";

export function answerReview(word, guess) {
  const lang = get("translationLang");
  const example = word.examples?.[0];
  const translation = word.translations?.[lang] || word.translations?.ru || "";
  const phonetic = word.phonetics?.[get("accent")] || "";
  const audio = word.audio;
  return `<div class="answer-review">
    ${guess != null ? `<p class="text-error">${escapeHtml(t("study.guess"))}: <bdi>${escapeHtml(guess || "—")}</bdi></p>` : ""}
    <div class="answer-review__head">
      <div><strong lang="en">${escapeHtml(word.word)}</strong> <small lang="en">${escapeHtml(word.type || "")} ${escapeHtml(phonetic)}</small>
        <p>${escapeHtml(translation)}</p></div>
      ${audio?.us_mp3 || audio?.uk_mp3 ? `<audio-player data-us="${escapeAttr(audio.us_mp3 || "")}" data-uk="${escapeAttr(audio.uk_mp3 || "")}"></audio-player>` : ""}
    </div>
    ${phraseMarkup(word.id, lang)}
    ${example?.en ? `<p lang="en">${escapeHtml(example.en)}</p>
      <p class="text-muted">${escapeHtml(example[lang] || example.ru || "")}</p>` : ""}
  </div>`;
}
