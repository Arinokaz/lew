import db, { withTimeout } from "./db.js";
import { addDays, todayKey } from "./date.js";
import * as settings from "./settings.js";

export async function storageStatus() {
  const storage = globalThis.navigator?.storage;
  const [words, progress, lastExport, estimate, persistent] = await Promise.all([
    db.words.count(), db.progress.count(), db.meta.get("lastExport"),
    storage?.estimate?.().catch(() => null),
    storage?.persisted?.().catch(() => null),
  ]);
  return { words, progress, lastExport, usage: estimate?.usage, persistent };
}

export async function requestPersistence() {
  return navigator.storage.persist();
}

export function recordExport() {
  return db.transaction("rw", db.meta, async () => {
    await db.meta.put(todayKey(), "lastExport");
    await db.meta.delete("snoozedUntil");
  });
}

export function snoozeReminder() {
  return db.meta.put(todayKey(addDays(Date.now(), 7)), "snoozedUntil");
}

export async function reminderDue(now = new Date()) {
  if (!settings.get("backupReminders")) return false;
  const cutoff = todayKey(addDays(now, -30));
  const check = db.transaction("r", db.meta, db.stats, async () => {
    const [last, until] = await db.meta.bulkGet(["lastExport", "snoozedUntil"]);
    if (until > todayKey(now) || last > cutoff) return false;
    // Visiting the dashboard creates an empty row; count actual study only.
    const row = await db.stats.where("date").above(last || "").filter(s => s.reviewed > 0).first();
    return Boolean(row && (last || row.date <= cutoff));
  });
  return withTimeout(check, 2000, false);
}
