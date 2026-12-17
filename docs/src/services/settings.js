import * as storage from "./storage.js";

export const VISUAL_STYLES = Object.freeze(["classic", "orbit", "aurora", "workshop"]);

export const DEFAULTS = Object.freeze({
  theme: "auto",
  visualStyle: "classic",
  uiLang: "ru",
  translationLang: "ru",
  dailyNorm: 15,
  repeatSessionSize: 15,
  accent: "us",
  activeLevels: ["A1", "A2", "B1", "B2", "C1"],
  soundEnabled: true,
  vibrationEnabled: true,
  companionEnabled: true,
  companionQuickActions: null,
  backupReminders: true,
});

let cache = null;

export function isPreference(key, value) {
  switch (key) {
    case "theme": return ["light", "dark", "auto"].includes(value);
    case "visualStyle": return VISUAL_STYLES.includes(value);
    case "uiLang": return UI_LANGS.includes(value);
    case "translationLang": return TRANSLATION_LANGS.includes(value);
    case "dailyNorm": return DAILY_NORM_OPTIONS.includes(value);
    case "repeatSessionSize": return REPEAT_SESSION_OPTIONS.includes(value);
    case "accent": return ACCENTS.includes(value);
    case "activeLevels": return Array.isArray(value) && value.length > 0 && value.every(level => CEFR_LEVELS.includes(level));
    case "companionQuickActions": return value === null || (Array.isArray(value) && value.every(id => typeof id === "string" && id.trim()));
    default: return Object.hasOwn(DEFAULTS, key) && typeof value === "boolean";
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", event => {
    if (event.key === null || (event.key.startsWith("lew.") && Object.hasOwn(DEFAULTS, event.key.slice(4)))) cache = null;
  });
}

function load() {
  if (cache) return cache;
  cache = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) {
    const stored = storage.get(key);
    if (isPreference(key, stored)) cache[key] = stored;
  }
  return cache;
}

export function reload() {
  cache = null;
  applyTheme();
  applyLanguage();
  for (const [key, value] of Object.entries(load())) notifyChange(key, value);
}

export function get(key) {
  return load()[key];
}

export function set(key, value) {
  load();
  if (key === "visualStyle" && !VISUAL_STYLES.includes(value)) value = DEFAULTS.visualStyle;
  if (!isPreference(key, value) || !storage.set(key, value)) return false;
  cache[key] = value;
  if ((key === "visualStyle" || key === "theme") && typeof document !== "undefined") applyTheme();
  if (key === "uiLang" && typeof document !== "undefined") applyLanguage();
  notifyChange(key, value);
  return true;
}

export function getAll() {
  return { ...load() };
}

export function reset() {
  cache = { ...DEFAULTS };
  for (const key of Object.keys(DEFAULTS)) storage.remove(key);
  if (typeof document !== "undefined") {
    applyTheme();
    applyLanguage();
  }
  for (const [key, value] of Object.entries(DEFAULTS)) {
    notifyChange(key, value);
  }
}

const listeners = new Set();
export function onChange(handler) {
  listeners.add(handler);
  return () => listeners.delete(handler);
}

function notifyChange(key, value) {
  for (const fn of listeners) {
    try {
      fn(key, value);
    } catch (e) {
      console.warn("[settings] listener error", e);
    }
  }
}

export function applyTheme() {
  const theme = get("theme");
  const root = document.documentElement;
  root.dataset.visualStyle = get("visualStyle");
  if (theme === "dark") {
    root.setAttribute("data-theme", "dark");
    root.style.colorScheme = "dark";
  } else if (theme === "light") {
    root.setAttribute("data-theme", "light");
    root.style.colorScheme = "light";
  } else {
    root.removeAttribute("data-theme");
    root.style.colorScheme = "light dark";
  }
}

export function applyLanguage() {
  const lang = get("uiLang");
  document.documentElement.lang = lang === "ua" ? "uk" : lang;
}

export const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1"];
export const DAILY_NORM_OPTIONS = [5, 10, 15, 20, 25];
export const REPEAT_SESSION_OPTIONS = [10, 15, 20, 50, 100];
export const TRANSLATION_LANGS = ["ru", "ua"];
export const UI_LANGS = ["ru", "ua", "en"];
export const ACCENTS = ["us", "uk"];
