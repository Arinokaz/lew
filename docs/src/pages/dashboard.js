import { getAllProgress, getWordLevels, isImported } from "../services/db.js";
import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import { ensureTodayStats, getLast7DaysStats } from "../services/stats.js";
import { refreshStreakOnVisit, getRecentAchievements } from "../services/streak.js";
import { getDailyLearnGroup, getDueBatch, CEFR_LEVELS, getCurrentLevel, pointsForQuizType, DAILY_CAP, normalizeProgress } from "../services/srs.js";
import { getString } from "../services/storage.js";
import { todayKey } from "../services/date.js";
import { reminderDue, snoozeReminder } from "../services/storage-status.js";
import { pace } from "../quiz-selector.js";
import { groupProgress, reviewDate } from "../components/study-progress.js";
import { toastError } from "../components/toast.js";
import { escapeHtml, escapeAttr } from "../utils/html.js";
import "../components/streak-badge.js";
import "../components/progress-bar.js";
import "../components/stat-tile.js";
import "../components/level-meter.js";
import "../components/icon.js";

const LEVEL_TOTALS = { A1: 1076, A2: 992, B1: 903, B2: 1573, C1: 1404 };
function debtBreakdownParts(byLevel) {
  return CEFR_LEVELS
    .filter((l) => byLevel[l] > 0)
    .map((l) => `${l}: ${byLevel[l]}`)
    .join(" · ");
}

export async function mount(outlet) {
  const imported = await isImported();
  if (!imported) {
    router.replace("/onboarding");
    return () => {};
  }

  document.title = `LEW — ${i18n.t("dashboard.title")}`;
  let active = true;
  const day = todayKey();
  const cleanup = () => { active = false; };

  const activeLevels = settings.get("activeLevels");

  outlet.innerHTML = `
    <div class="dashboard" aria-busy="true">
      <h1 class="page__title">${i18n.t("dashboard.today")}</h1>
      <div class="dashboard__hero">
        <div class="skeleton-box skeleton-box--tall" role="status" aria-label="${i18n.t("common.loading")}"></div>
      </div>
      <section class="section dashboard__stats" aria-hidden="true">
        <div class="skeleton-box"></div>
        <div class="skeleton-box"></div>
      </section>
    </div>
  `;

  try {
    await ensureTodayStats();
    const goal = settings.get("dailyNorm");
    const [streakRes, statsRes, recentRes, debtRes, weekRes, groupRes, reminder] = await Promise.allSettled([
      refreshStreakOnVisit(),
      computeDashboardStats(),
      getRecentAchievements(3),
      getDueBatch(activeLevels, 100, { includeMastered: true, partialOnly: true }),
      getLast7DaysStats(),
      getDailyLearnGroup(activeLevels, goal),
      reminderDue(),
    ]);
    const streak = streakRes.status === "fulfilled" ? streakRes.value : 0;
    const stats =
      statsRes.status === "fulfilled"
        ? statsRes.value
        : {
            byLevel: { A1: 0, A2: 0, B1: 0, B2: 0, C1: 0 },
            activeByLevel: { A1: 0, A2: 0, B1: 0, B2: 0, C1: 0 },
            totalMastered: 0,
          };
    const recent =
      recentRes.status === "fulfilled" ? recentRes.value : [];
    const debt =
      debtRes.status === "fulfilled"
        ? debtRes.value.debt
        : { total: 0, byLevel: { A1: 0, A2: 0, B1: 0, B2: 0, C1: 0 } };
    const breakdown = debtBreakdownParts(debt.byLevel);
    if (streakRes.status === "rejected") {
      console.warn("[dashboard] streak failed", streakRes.reason);
    }

    if (!active) return cleanup;

    const group = groupRes.status === "fulfilled" ? groupRes.value : null;
    const currentLevel = debt.total ? CEFR_LEVELS.filter(level => debt.byLevel[level]).join(" · ")
      : group?.[0]?.word.level || getCurrentLevel(activeLevels, stats.byLevel);
    const finished = group?.filter(item => normalizeProgress(item.progress).accumulatedToday === DAILY_CAP).length;
    const done = group && finished === group.length;
    const started = group?.some(item => item.progress?.lastTouchedDate === day);
    const learnAction = done ? "dashboard.practiceMore" : started ? "study.resume" : "dashboard.startSession";
    const dayComplete = done && !debt.total && debtRes.status === "fulfilled";
    const hour = new Date().getHours();
    const greeting = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "day" : "evening";
    const yesterday = weekRes.value?.at(-2);
    const next = debtRes.value?.next;
    const size = debt.total ? Math.min(debt.total, settings.get("repeatSessionSize")) : group?.length ?? goal;
    const lastType = getString(`exercise.${debt.total ? "repeat" : "learn"}`, "en-to-l1");
    const paceText = pace(pointsForQuizType(lastType), size);
    const milestone = [10, 50, 100, 250, 500, 1000].find(n => n > stats.activated);
    const task = debt.total ? i18n.t("dashboard.reviewCount", { count: debt.total })
      : i18n.t(dayComplete ? "dashboard.goalReached" : "learn.title");
    const actions = `<div class="dashboard__actions">
      ${debt.total ? `<button class="btn" id="cta-repeat" type="button">
        <lew-icon name="repeat" size="18"></lew-icon>${escapeHtml(i18n.t("dashboard.reviewAction"))}
      </button>` : ""}
      <button class="btn${debt.total ? " btn--secondary" : ""}" id="cta-learn" type="button">
        <lew-icon name="${done ? "quiz" : "dictionary"}" size="18"></lew-icon>${escapeHtml(i18n.t(learnAction))}
      </button>
    </div>`;
    outlet.innerHTML = `
      <div class="dashboard">
        <div class="dashboard__heading" data-companion-zone="today">
          <div>
            <p class="edition-date">${escapeHtml(new Intl.DateTimeFormat(i18n.getLang() === "ua" ? "uk" : i18n.getLang(), { weekday: "long", day: "numeric", month: "long" }).format(new Date()))}</p>
            <h1 class="page__title">${i18n.t(`study.${greeting}`)}</h1>
          </div>
          <streak-badge count="${escapeAttr(String(streak))}"></streak-badge>
        </div>
        <section class="dashboard__hero">
          <div class="dashboard__edition" data-companion-zone="edition">
            Oxford 5000 ${currentLevel ? `<span>${escapeHtml(currentLevel)}</span>` : ""}
          </div>
          <h2 class="dashboard__task">${escapeHtml(task)}</h2>
          <p class="text-muted">${escapeHtml(dayComplete
            ? Number.isFinite(next) ? i18n.t("study.next", { date: reviewDate(next) }) : i18n.t("dashboard.noWords")
            : i18n.t("study.round", { n: size, pace: paceText }))}</p>
          ${debt.total || !group?.length ? actions : ""}
          ${breakdown ? `<p>${escapeHtml(i18n.t("repeat.debtBreakdown", { parts: breakdown }))}</p>` : ""}
          ${debt.partial ? `<details class="study-progress">
            <summary>${i18n.t("study.partial", { n: debt.partial })}</summary>
            ${groupProgress(debtRes.value.session, { open: true, chipsOnly: true })}
          </details>` : ""}
          ${debt.total && group?.length ? `<h3>${i18n.t("study.newGroup")}</h3>` : ""}
          ${group?.length ? groupProgress(group, { actions: debt.total ? "" : actions }) : ""}
          ${!group || debtRes.status !== "fulfilled" ? `<p role="alert">${i18n.t("common.loadError")}</p>` : ""}
          ${yesterday?.reviewed ? `<p class="text-muted">${yesterday.learned
            ? i18n.t("study.yesterday", { n: yesterday.reviewed, done: yesterday.learned })
            : yesterday.correct ? i18n.t("study.yesterdayCorrect", { n: yesterday.correct })
            : i18n.t("study.yesterdayCards", { n: yesterday.reviewed })}</p>` : ""}
        </section>
        ${reminder.value ? `<section class="section card backup-reminder">
          <h2 class="section__title">${i18n.t("storage.reminder")}</h2>
          <p>${i18n.t("storage.prompt")}</p>
          <div class="row row--wrap gap-2">
            <button type="button" class="btn" data-backup="export">${i18n.t("storage.download")}</button>
            <button type="button" class="btn btn--secondary" data-backup="later">${i18n.t("storage.later")}</button>
            <button type="button" class="btn btn--ghost" data-backup="disable">${i18n.t("storage.disable")}</button>
          </div>
        </section>` : ""}
        ${weekRes.status === "fulfilled" ? renderWeek(weekRes.value) : ""}
        ${milestone ? `<section class="section card"><progress-bar label="${escapeAttr(i18n.t("study.milestone"))}" value="${stats.activated}" max="${milestone}"></progress-bar></section>` : ""}

        <section class="section">
          <button class="dashboard__levels-toggle" id="levels-toggle" type="button" aria-expanded="false" aria-controls="levels-panel">
            <span class="section__title">${escapeHtml(i18n.t("dashboard.progressTitle"))}</span>
            <span class="dashboard__levels-summary text-subtle">${escapeHtml(dashboardLevelsSummary(stats))}</span>
            <lew-icon name="arrowRight" size="18"></lew-icon>
          </button>
          <div class="dashboard__levels" id="levels-panel" hidden>
            ${CEFR_LEVELS.filter(level => activeLevels.includes(level)).map(
              (lvl) =>
                `<level-meter level="${escapeAttr(lvl)}" mastered="${stats.byLevel[lvl]}" active="${stats.activeByLevel[lvl]}" total="${LEVEL_TOTALS[lvl]}"></level-meter>`
            ).join("")}
          </div>
        </section>

        ${
          recent && recent.length
            ? `<section class="section">
                <h2 class="section__title">${escapeHtml(i18n.t("dashboard.achievementsTitle"))}</h2>
                <div class="dashboard__achievements">
                  ${recent
                    .map(
                      (a) => `
                      <div class="ach-card" title="${escapeAttr(a.title)}">
                        <div class="ach-card__icon" aria-hidden="true">${escapeHtml(a.icon)}</div>
                        <div class="ach-card__title">${escapeHtml(a.title)}</div>
                      </div>
                    `
                    )
                    .join("")}
                </div>
              </section>`
            : ""
        }
      </div>
    `;

    const reminderCard = outlet.querySelector(".backup-reminder");
    reminderCard?.addEventListener("click", async event => {
      const button = event.target.closest("[data-backup]");
      if (!button) return;
      try {
        if (button.dataset.backup === "export") {
          // Keep the full dictionary validator off the initial dashboard load.
          const { exportBackup } = await import("../components/backup-action.js");
          if (!active || !await exportBackup(button)) return;
        }
        if (button.dataset.backup === "later") await snoozeReminder();
        if (button.dataset.backup === "disable" && !settings.set("backupReminders", false)) return;
        reminderCard.remove();
      } catch {
        toastError(i18n.t("storage.writeError"));
      }
    });
    const ctaRepeat = outlet.querySelector("#cta-repeat");
    if (ctaRepeat) {
      ctaRepeat.addEventListener("click", () => router.go("/repeat"));
    }
    const ctaLearn = outlet.querySelector("#cta-learn");
    if (ctaLearn) {
      ctaLearn.addEventListener("click", () => router.go(done ? "/quiz" : "/learn"));
    }
    const levelsToggle = outlet.querySelector("#levels-toggle");
    const levelsPanel = outlet.querySelector("#levels-panel");
    if (levelsToggle && levelsPanel) {
      levelsToggle.addEventListener("click", () => {
        const expanded = levelsToggle.getAttribute("aria-expanded") === "true";
        const next = !expanded;
        levelsToggle.setAttribute("aria-expanded", String(next));
        levelsPanel.hidden = !next;
        levelsToggle.classList.toggle("dashboard__levels-toggle--open", next);
      });
    }
  } catch (e) {
    console.error("[dashboard]", e);
    if (!active) return cleanup;
    toastError(i18n.t("common.error"));
  }

  return cleanup;
}

async function computeDashboardStats() {
  const [allProgress, levels] = await Promise.all([getAllProgress(), getWordLevels()]);
  let activated = 0;
  const byLevel = { A1: 0, A2: 0, B1: 0, B2: 0, C1: 0 };
  const activeByLevel = { A1: 0, A2: 0, B1: 0, B2: 0, C1: 0 };
  let masteredCount = 0;
  for (const p of allProgress) {
    const level = levels.get(p.wordId);
    if (!level) continue;
    const pts = p.points || 0;
    if (pts > 0) activated++;
    if (Object.hasOwn(byLevel, level)) {
      if (pts >= 100) {
        byLevel[level] += 1;
        masteredCount += 1;
      } else if (pts > 0) {
        activeByLevel[level] += 1;
      }
    }
  }

  return {
    byLevel,
    activeByLevel,
    totalMastered: masteredCount,
    activated,
  };
}

function renderWeek(week) {
  const locale = i18n.getLang() === "ua" ? "uk" : i18n.getLang();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: "long" });
  const days = week.map((row, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (week.length - 1 - index));
    const count = row?.reviewed || 0;
    return `<li ${index === week.length - 1 ? 'aria-current="date"' : ""}>
      <span class="visually-hidden">${fullDate.format(date)}: ${escapeHtml(i18n.t("dashboard.cardsSeen", { count }))}</span>
      <span aria-hidden="true" class="week-rhythm__day">${weekday.format(date)}</span>
      <span aria-hidden="true" class="week-rhythm__stamp${count ? " week-rhythm__stamp--filled" : ""}">${count ? '<lew-icon name="check" size="18"></lew-icon>' : "·"}</span>
    </li>`;
  });
  return `<section class="week-rhythm section">
    <div class="week-rhythm__head"><h2 class="section__title">${i18n.t("dashboard.weekRhythm")}</h2>
      <a href="/stats" data-link>${i18n.t("nav.stats")} <lew-icon name="arrowRight" size="16"></lew-icon></a></div>
    <ol>${days.join("")}</ol>
    <p data-companion-zone="week">${escapeHtml(i18n.t("dashboard.todayCards", { count: week.at(-1)?.reviewed || 0 }))}</p>
  </section>`;
}

function dashboardLevelsSummary(stats) {
  const totalMastered = stats.totalMastered || 0;
  const totalActive = Object.values(stats.activeByLevel || {}).reduce((s, n) => s + n, 0);
  return `${i18n.t("dashboard.totalMastered")}: ${totalMastered} · ${i18n.t("study.inTraining")}: ${totalActive}`;
}
