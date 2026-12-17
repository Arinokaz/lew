import * as settings from "../services/settings.js";
import * as i18n from "../services/i18n.js";
import * as router from "../router.js";
import { DAILY_NORM_OPTIONS, REPEAT_SESSION_OPTIONS, TRANSLATION_LANGS, UI_LANGS, ACCENTS, CEFR_LEVELS } from "../services/settings.js";
import { reimportDataset, resetAll } from "../services/backup.js";
import { bindBackupImport, exportBackup } from "../components/backup-action.js";
import { requestPersistence, storageStatus } from "../services/storage-status.js";
import { withTimeout } from "../services/db.js";
import { formatDateLong } from "../services/date.js";
import { clearAudioCache } from "../services/audio-cache.js";
import { startedDailyQuota } from "../services/srs.js";
import { openDialog } from "../components/dialog.js";
import { toastError, toastSuccess } from "../components/toast.js";
import "../components/toggle.js";
import "../components/slider.js";
import { ACTIONS, quickActions } from "../components/companion-actions.js";

export async function mount(outlet) {
  document.title = `LEW — ${i18n.t("settings.title")}`;
  outlet.innerHTML = `
    <div class="settings">
      <h1 class="page__title" data-companion-zone="settings">${i18n.t("settings.title")}</h1>

      <section class="section card">
        <h2 class="section__title">${i18n.t("settings.learningSection")}</h2>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.languageTranslation")}</div>
          <div class="setting-row__control setting-row__control--seg" id="ctl-tr-lang"></div>
        </div>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.dailyNorm")}</div>
          <div class="setting-row__control setting-row__control--seg" id="ctl-norm"></div>
        </div>
        <p id="norm-hint" class="text-muted" role="status"></p>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.repeatSessionSize")}</div>
          <div class="setting-row__control setting-row__control--seg" id="ctl-repeat-size"></div>
        </div>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.accent")}</div>
          <div class="setting-row__control setting-row__control--seg" id="ctl-accent"></div>
        </div>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.activeLevels")}</div>
          <div class="setting-row__control setting-row__control--seg" id="ctl-levels"></div>
        </div>
        <p class="text-muted">${i18n.t("settings.levelsHint")}</p>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.soundEnabled")}</div>
          <lew-toggle id="ctl-sound" aria-label="${i18n.t("settings.soundEnabled")}"></lew-toggle>
        </div>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.vibrationEnabled")}</div>
          <lew-toggle id="ctl-vibrate" aria-label="${i18n.t("settings.vibrationEnabled")}"></lew-toggle>
        </div>
      </section>

      <section class="section card">
        <h2 class="section__title" data-companion-zone="appearance">${i18n.t("settings.appearanceSection")}</h2>
        <fieldset class="style-picker">
          <legend>${i18n.t("settings.visualStyle")}</legend>
          <div class="style-picker__grid">
            ${settings.VISUAL_STYLES.map(style => `
              <label class="style-picker__option">
                <span class="style-picker__sample" data-visual-style="${style}" aria-hidden="true">
                  <span class="style-picker__visor"></span>
                  <strong lang="en">hello</strong>
                  <span class="style-picker__meter"></span>
                  <span class="style-picker__key"><lew-icon name="arrowRight" size="14"></lew-icon></span>
                </span>
                <span class="style-picker__caption">
                  <input type="radio" name="visual-style" value="${style}" ${style === settings.get("visualStyle") ? "checked" : ""}>
                  ${escapeHtml(i18n.t(`settings.styles.${style}`))}
                </span>
              </label>`).join("")}
          </div>
        </fieldset>
        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.theme")}</div>
          <div class="setting-row__control setting-row__control--seg" id="ctl-theme"></div>
        </div>
        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("companion.name")}</div>
          <lew-toggle id="ctl-companion" aria-label="${i18n.t("companion.name")}"></lew-toggle>
        </div>
        <fieldset class="companion-shortcuts">
          <legend>${escapeHtml(i18n.t("companion.shortcuts"))}</legend>
          <p class="text-muted">${escapeHtml(i18n.t("companion.shortcutsHint"))}</p>
          <div class="companion-shortcuts__items">${ACTIONS.map(({ id, icon }) =>
            `<label><input type="checkbox" value="${id}"><lew-icon name="${icon}" size="18"></lew-icon>${escapeHtml(i18n.t(`companion.${id}`))}</label>`
          ).join("")}</div>
        </fieldset>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.languageUI")}</div>
          <div class="setting-row__control setting-row__control--seg" id="ctl-ui-lang"></div>
        </div>

      </section>

      <section class="section card">
        <h2 class="section__title">${i18n.t("settings.dataSection")}</h2>

        <div class="storage-info">
          <h3>${i18n.t("storage.title")}</h3>
          <div id="storage-status" role="status">${i18n.t("common.loading")}</div>
          <button type="button" class="btn btn--secondary" id="btn-persist" hidden>${i18n.t("storage.enable")}</button>
          <p class="text-muted">${i18n.t("storage.hint")}</p>
        </div>
        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("storage.reminders")}</div>
          <lew-toggle id="ctl-reminders" aria-label="${i18n.t("storage.reminders")}"></lew-toggle>
        </div>
        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.exportData")}</div>
          <button class="btn" id="btn-export" type="button">${i18n.t("settings.exportAction")}</button>
        </div>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.importData")}</div>
          <button type="button" class="btn btn--secondary" id="btn-import">${i18n.t("settings.importAction")}</button>
          <input type="file" id="file-import" accept="application/json" hidden />
        </div>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.reimport")}</div>
          <button class="btn btn--secondary" id="btn-reimport" type="button">${i18n.t("settings.reimportAction")}</button>
        </div>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.clearAudioCache")}</div>
          <button class="btn btn--secondary" id="btn-clear-audio" type="button">${i18n.t("settings.clearAudioAction")}</button>
        </div>

        <div class="setting-row">
          <div class="setting-row__label">${i18n.t("settings.resetProgress")}</div>
          <button class="btn btn--danger" id="btn-reset" type="button" aria-label="${i18n.t("settings.resetAction")}">${i18n.t("settings.resetAction")}</button>
        </div>
      </section>
    </div>
  `;

  bindControls(outlet);
  bindActions(outlet);
  refreshStorage(outlet);

  return () => {};
}

async function refreshStorage(outlet) {
  const status = outlet.querySelector("#storage-status");
  const button = outlet.querySelector("#btn-persist");
  try {
    const data = await withTimeout(storageStatus(), 4000);
    if (!status.isConnected) return;
    if (!data) {
      status.textContent = i18n.t("common.loadError");
      return;
    }
    const lang = i18n.getLang() === "ua" ? "uk" : i18n.getLang();
    const { persistent, usage, lastExport } = data;
    const lines = [
      i18n.t("storage.counts", data),
      Number.isFinite(usage) && i18n.t("storage.usage", { size: (usage / 1048576).toLocaleString(lang, { maximumFractionDigits: 1 }) }),
      lastExport ? i18n.t("storage.last", { date: formatDateLong(`${lastExport}T12:00:00`, lang) }) : i18n.t("storage.never"),
      i18n.t(persistent == null ? "storage.unknown" : persistent ? "storage.protected" : "storage.temporary"),
    ];
    status.textContent = lines.filter(Boolean).join("\n");
    button.hidden = persistent || !navigator.storage?.persist;
  } catch {
    status.textContent = i18n.t("common.loadError");
  }
}

function renderSegmented(items, currentValue, matchFn, labelFn, groupRole = "radiogroup", itemRole = "radio") {
  return `<div class="segmented" role="${groupRole}">${items
    .map((it) => {
      const active = matchFn(it, currentValue);
      const ariaAttr = groupRole === "radiogroup" ? 'aria-checked' : 'aria-pressed';
      return `<button type="button" role="${itemRole}" class="segmented__btn ${
        active ? "segmented__btn--active" : ""
      }" data-val="${escapeAttr(String(it))}" ${ariaAttr}="${active}">${escapeHtml(labelFn ? labelFn(it) : String(it))}</button>`;
    })
    .join("")}</div>`;
}

function updateSegmented(host, currentValue, matchFn) {
  host.querySelectorAll("[data-val]").forEach((btn) => {
    const v = btn.getAttribute("data-val");
    const active = matchFn(v, currentValue);
    btn.classList.toggle("segmented__btn--active", active);
    const attr = btn.getAttribute("aria-checked") !== null ? "aria-checked" : "aria-pressed";
    btn.setAttribute(attr, String(active));
  });
}

function bindControls(outlet) {
  const trLangCtl = outlet.querySelector("#ctl-tr-lang");
  trLangCtl.innerHTML = renderSegmented(
    TRANSLATION_LANGS,
    settings.get("translationLang"),
    (v, cur) => v === cur,
    (l) => i18n.t(`langs.${l}`)
  );
  trLangCtl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    const v = btn.getAttribute("data-val");
    if (!settings.set("translationLang", v)) return;
    updateSegmented(trLangCtl, v, (val, cur) => val === cur);
  });

  const normCtl = outlet.querySelector("#ctl-norm");
  const normHint = outlet.querySelector("#norm-hint");
  const showNormHint = async () => {
    try {
      const current = await startedDailyQuota();
      const n = settings.get("dailyNorm");
      normHint.textContent = current && current !== n ? i18n.t("study.tomorrowNorm", { current, n }) : "";
    } catch (error) {
      if (normHint.isConnected) toastError(i18n.t("common.loadError"));
    }
  };
  showNormHint();
  normCtl.innerHTML = renderSegmented(
    DAILY_NORM_OPTIONS,
    String(settings.get("dailyNorm")),
    (v, cur) => Number(v) === Number(cur),
    (n) => String(n)
  );
  normCtl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    const v = Number(btn.getAttribute("data-val"));
    if (!settings.set("dailyNorm", v)) return;
    showNormHint();
    updateSegmented(normCtl, String(v), (val, cur) => Number(val) === Number(cur));
  });

  const repeatSizeCtl = outlet.querySelector("#ctl-repeat-size");
  repeatSizeCtl.innerHTML = renderSegmented(
    REPEAT_SESSION_OPTIONS,
    String(settings.get("repeatSessionSize")),
    (v, cur) => Number(v) === Number(cur),
    (n) => String(n)
  );
  repeatSizeCtl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    const v = Number(btn.getAttribute("data-val"));
    if (!settings.set("repeatSessionSize", v)) return;
    updateSegmented(repeatSizeCtl, String(v), (val, cur) => Number(val) === Number(cur));
  });

  const accentCtl = outlet.querySelector("#ctl-accent");
  accentCtl.innerHTML = renderSegmented(
    ACCENTS,
    settings.get("accent"),
    (v, cur) => v === cur,
    (a) => a.toUpperCase()
  );
  accentCtl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    const v = btn.getAttribute("data-val");
    if (!settings.set("accent", v)) return;
    updateSegmented(accentCtl, v, (val, cur) => val === cur);
  });

  const levelsCtl = outlet.querySelector("#ctl-levels");
  const updateLevels = () => {
    const cur = settings.get("activeLevels");
    levelsCtl.querySelectorAll("[data-val]").forEach((btn) => {
      const v = btn.getAttribute("data-val");
      const active = cur.includes(v);
      btn.classList.toggle("segmented__btn--active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  };
  levelsCtl.innerHTML = `<div class="segmented" role="group" aria-label="${escapeHtml(i18n.t("settings.activeLevels"))}">${CEFR_LEVELS.map((l) =>
    `<button type="button" role="checkbox" class="segmented__btn" data-val="${l}" aria-checked="false">${l}</button>`
  ).join("")}</div>`;
  updateLevels();
  levelsCtl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    const level = btn.getAttribute("data-val");
    const cur = settings.get("activeLevels");
    const next = cur.includes(level) ? cur.filter((l) => l !== level) : [...cur, level];
    if (next.length === 0) return;
    settings.set("activeLevels", next);
    updateLevels();
  });

  for (const [id, key] of Object.entries({
    companion: "companionEnabled", sound: "soundEnabled", vibrate: "vibrationEnabled", reminders: "backupReminders",
  })) {
    const toggle = outlet.querySelector(`#ctl-${id}`);
    toggle.toggleAttribute("checked", settings.get(key));
    toggle.onChange(value => {
      if (!settings.set(key, value)) toggle.toggleAttribute("checked", settings.get(key));
    });
  }
  const shortcuts = outlet.querySelector(".companion-shortcuts");
  const inputs = Array.from(shortcuts.querySelectorAll("input"));
  const selected = quickActions(settings.get("companionQuickActions"));
  inputs.forEach(input => { input.checked = selected.some(action => action.id === input.value); });
  shortcuts.addEventListener("change", ({ target }) => {
    if (!settings.set("companionQuickActions", inputs.filter(input => input.checked).map(input => input.value))) {
      target.checked = !target.checked;
    }
  });

  const uiLangCtl = outlet.querySelector("#ctl-ui-lang");
  uiLangCtl.innerHTML = renderSegmented(
    UI_LANGS,
    settings.get("uiLang"),
    (v, cur) => v === cur,
    (l) => l.toUpperCase()
  );
  uiLangCtl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    const lang = btn.getAttribute("data-val");
    if (!settings.set("uiLang", lang)) return;
    i18n.setLang(lang);
    if (typeof window !== "undefined" && window.__appShell) window.__appShell.refresh();
    mount(outlet);
    outlet.querySelector(`#ctl-ui-lang [data-val="${lang}"]`)?.focus({ preventScroll: true });
  });

  outlet.querySelector(".style-picker").addEventListener("change", ({ target }) => {
    if (!settings.set("visualStyle", target.value)) {
      outlet.querySelector(`.style-picker [value="${settings.get("visualStyle")}"]`).checked = true;
    }
  });
  const themeCtl = outlet.querySelector("#ctl-theme");
  const themeOpts = [
    { v: "light", l: i18n.t("settings.themeLight") },
    { v: "dark", l: i18n.t("settings.themeDark") },
    { v: "auto", l: i18n.t("settings.themeAuto") },
  ];
  const curTheme = settings.get("theme");
  themeCtl.innerHTML = `<div class="segmented" role="radiogroup">${themeOpts.map(
    (o) => `<button type="button" role="radio" class="segmented__btn ${
      o.v === curTheme ? "segmented__btn--active" : ""
    }" data-val="${o.v}" aria-checked="${o.v === curTheme}">${escapeHtml(o.l)}</button>`
  ).join("")}</div>`;
  themeCtl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-val]");
    if (!btn) return;
    const v = btn.getAttribute("data-val");
    if (!settings.set("theme", v)) return;
    themeCtl.querySelectorAll("[data-val]").forEach((b) => {
      const active = b.getAttribute("data-val") === v;
      b.classList.toggle("segmented__btn--active", active);
      b.setAttribute("aria-checked", String(active));
    });
  });
}

function bindActions(outlet) {
  outlet.querySelector("#btn-export").addEventListener("click", async (e) => {
    if (await exportBackup(e.currentTarget)) refreshStorage(outlet);
  });
  outlet.querySelector("#btn-persist").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      if (!await requestPersistence()) toastError(i18n.t("storage.denied"));
      await refreshStorage(outlet);
    } catch {
      toastError(i18n.t("storage.denied"));
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  bindBackupImport(outlet, () => router.silentGo("/"));

  outlet.querySelector("#btn-reimport").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!(await openDialog({ message: i18n.t("common.reimportConfirm") })) || !btn.isConnected) return;
    btn.disabled = true;
    try {
      await reimportDataset();
      refreshStorage(outlet);
      toastSuccess(i18n.t("common.reimportOk"));
    } catch (err) {
      console.error(err);
      toastError(i18n.t("common.importError"));
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  outlet.querySelector("#btn-clear-audio").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!(await openDialog({ message: i18n.t("common.cacheClearConfirm") }))) return;
    btn.disabled = true;
    try {
      await clearAudioCache();
      refreshStorage(outlet);
      toastSuccess(i18n.t("common.cacheCleared"));
    } catch {
      toastError(i18n.t("storage.writeError"));
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
  });

  outlet.querySelector("#btn-reset").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!(await openDialog({ message: i18n.t("settings.resetConfirm") })) || !btn.isConnected) return;
    if (!(await openDialog({ message: i18n.t("settings.resetConfirm2"), danger: true })) || !btn.isConnected) return;
    btn.disabled = true;
    try {
      const cleared = await resetAll();
      settings.reset();
      window.__appShell?.refresh();
      if (cleared) toastSuccess(i18n.t("common.resetProgressOk"));
      else toastError(i18n.t("common.resetPartial"));
      router.silentGo("/onboarding");
    } catch (err) {
      console.error(err);
      toastError(i18n.t("common.error"));
      if (btn.isConnected) btn.disabled = false;
    }
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function escapeAttr(str) {
  return String(str).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}
