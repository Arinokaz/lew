import { t, getLang } from "../services/i18n.js";
import { DAILY_CAP, MAX_POINTS, PREVIEW_DAILY_CAP, normalizeProgress, pointsForQuizType } from "../services/srs.js";
import { get } from "../services/settings.js";
import { escapeHtml, escapeAttr } from "../utils/html.js";
import "./progress-bar.js";

export function reviewDate(time) {
  return new Intl.DateTimeFormat(getLang() === "ua" ? "uk" : getLang(),
    { day: "numeric", month: "long", year: "numeric" }).format(time).replace(/\.$/, "");
}

export function wordProgress(progress) {
  const p = normalizeProgress(progress);
  const label = p.points >= MAX_POINTS ? t("study.longTerm")
    : p.accumulatedToday === DAILY_CAP ? t("study.secured")
    : t("study.balance", { n: p.accumulatedToday });
  return `<details class="word-progress">
    <summary>${escapeHtml(label)}</summary>
    <p>${escapeHtml(t("study.overall", { n: p.points }))}</p>
    ${p.points < MAX_POINTS && p.accumulatedToday < DAILY_CAP
      ? `<p>${escapeHtml(t("study.previewLeft", { n: PREVIEW_DAILY_CAP - p.previewAccumulatedToday }))}</p>` : ""}
  </details>`;
}

function chip({ word, value, label, done }) {
  return `<li class="study-chip${done ? " study-chip--done" : ""}">
    <span class="study-chip__fill" aria-hidden="true" style="width:${value * 100 / DAILY_CAP}%"></span>
    <span lang="en">${escapeHtml(word.word)}</span>
    <small>${escapeHtml(label)}</small>
  </li>`;
}

// Keep headwords concealed before recall. After the round, show the balance
// actually saved, including previously completed cards and neutral skips.
export function groupProgress(items, { results = false, open = false, chipsOnly = false, actions = "" } = {}) {
  const rows = [];
  let total = 0, active = 0, doneCount = 0, next = Infinity, partial = 0, recall = 0, remaining = 0;
  for (const item of items) {
    if (item.stale) continue;
    const p = normalizeProgress(item.progress);
    const longTerm = p.points >= MAX_POINTS && item.event !== "mastered";
    const reset = item.event === "reset-to-active" || item.event === "reset-to-new";
    const done = longTerm ? item.event === "progress" && !item.studied : p.accumulatedToday === DAILY_CAP;
    const value = done ? DAILY_CAP : p.accumulatedToday;
    if (longTerm && !done) recall++;
    if (!longTerm && !(reset && item.mode === "repeat")) {
      // One answer per card per round: the largest shortfall determines the number of rounds.
      remaining = Math.max(remaining, DAILY_CAP - value);
      active++;
      total += value;
      if (value && !done) partial++;
    }
    if (done) {
      doneCount++;
      next = Math.min(next, p.nextReview);
    }
    const label = done ? "✓" : reset ? t("study.reset") : longTerm ? t("study.recall") : `${value}/${DAILY_CAP}`;
    rows.push({ word: item.word, value, label, done });
  }
  if (!rows.length) return actions;
  const chips = rows.map(chip);
  const list = `<ul class="study-chips">${chips.slice(0, 25).join("")}</ul>
    ${chips.length > 25 ? `<details><summary>${t("study.more", { n: chips.length - 25 })}</summary>
      <ul class="study-chips">${chips.slice(25).join("")}</ul></details>` : ""}`;
  if (chipsOnly) return list;
  const note = partial ? t("study.midnight")
    : results && total && total < active * DAILY_CAP && items[0]?.mode === "learn" ? t("study.finishGroup") : "";
  const rounds = type => Math.max(recall ? 1 : 0, Math.ceil(remaining / pointsForQuizType(type)));
  const equalBalance = partial && rows.every(row => row.value === rows[0].value);
  const date = results && Number.isFinite(next) ? `<p>${escapeHtml(t("study.groupDate", { date: reviewDate(next) }))}</p>` : "";
  const complete = doneCount === items.length;
  return `<section class="study-progress">
    <strong>${escapeHtml(t("study.group", { done: doneCount, n: rows.length }))}</strong>
    ${partial ? `<span>${equalBalance ? t("study.each", { n: rows[0].value }) : t("study.unfinished", { n: partial, left: active * DAILY_CAP - total })}</span>` : ""}
    ${active ? `<progress-bar label="${escapeAttr(t("study.points"))}" value="${total}" max="${active * DAILY_CAP}"></progress-bar>` : ""}
    ${results && complete ? `<strong>${t("study.complete")}</strong>${date}` : ""}
    ${results && remaining ? `<p class="study-rounds">${t("study.roundsLeft", {
      choice: `<strong>${rounds("en-to-l1")}</strong>`, tiles: `<strong>${rounds("tile-l1-en")}</strong>`,
      typed: `<strong>${rounds("type-in")}</strong>`,
    })}</p>` : ""}
    ${results && recall ? `<p>${t("study.longHint")}</p>` : ""}
    ${actions}
    ${!open ? `<details><summary>${t("study.byWord")}</summary>${list}</details>` : ""}
    ${!results && remaining ? `<details class="study-rounds">
      <summary>${t("study.rounds")}</summary>
      <p>${t("study.roundsHint")}</p>
      ${[["chooseAnswer", "en-to-l1"], ["buildAnswer", "tile-l1-en"], ["writeAnswer", "type-in"]]
        .map(([label, type]) => `<p>${t(`quiz.${label}`)}: <strong>${rounds(type)}</strong></p>`).join("")}
    </details>` : ""}
    ${open ? list : ""}
    ${note ? `<div class="study-reminder">
      ${results && get("companionEnabled") ? `<span class="session-result__perch" data-companion-zone="reminder" aria-hidden="true"></span>` : ""}
      <p class="study-progress__note">${escapeHtml(note)}</p></div>` : ""}
    ${complete ? "" : date}
  </section>`;
}
