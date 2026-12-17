import { phraseFor, topics } from "../services/phrases.js";
import { t } from "../services/i18n.js";
import { escapeHtml } from "../utils/html.js";

export function phraseMarkup(id, lang) {
  const phrase = phraseFor(id);
  if (!phrase) return "";
  const ukrainian = lang === "ua";
  return `<p class="study-phrase"><strong lang="en">${escapeHtml(phrase.en)}</strong> —
    <span lang="${ukrainian ? "uk" : "ru"}">${escapeHtml(ukrainian ? phrase.ua : phrase.ru)}</span></p>`;
}

export function topicFilter() {
  return `<label class="dictionary__field">
    <span>${escapeHtml(t("dictionary.topic"))}</span>
    <select name="topic">
      <option value="">${escapeHtml(t("dictionary.all"))}</option>
      ${topics.map(key => `<option value="${key}">${escapeHtml(t(`dictionary.topics.${key}`))}</option>`).join("")}
    </select>
  </label>`;
}
