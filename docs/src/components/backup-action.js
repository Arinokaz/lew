import { recordExport } from "../services/storage-status.js";
import { get } from "../services/settings.js";
import { t, setLang } from "../services/i18n.js";
import { openDialog } from "./dialog.js";
import { toastError, toastSuccess } from "./toast.js";

export function bindBackupImport(outlet, onRestored) {
  const fileInput = outlet.querySelector("#file-import");
  const button = outlet.querySelector("#btn-import");
  button.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file || button.disabled) return;
    button.disabled = true;
    try {
      const { readBackup, restoreBackup } = await import("../services/backup.js");
      let backup;
      try {
        backup = readBackup(await file.text(), { replace: true });
      } catch {
        toastError(t("common.restoreInvalid"));
        return;
      }
      if (!button.isConnected) return;
      const message = t("common.restoreConfirm", backup.counts) +
        (backup.data.preferences ? ` ${t("common.restorePreferences")}` : "");
      if (!await openDialog({ message, danger: true }) || !button.isConnected) return;
      const counts = await restoreBackup(backup);
      setLang(get("uiLang"));
      window.__appShell?.refresh();
      if (counts.preferencesRestored) toastSuccess(t("common.importOk", counts));
      else toastError(t("common.restorePartial"));
      if (button.isConnected) onRestored();
    } catch (error) {
      console.error("[backup] restore", error);
      toastError(t("common.importError"));
    } finally {
      fileInput.value = "";
      button.disabled = false;
    }
  });
}

export async function exportBackup(button) {
  if (button.disabled) return false;
  button.disabled = true;
  let backup;
  try {
    backup = await import("../services/backup.js");
    const data = await backup.exportToJson();
    if (!button.isConnected) return false;
    backup.downloadJson(data);
    toastSuccess(t("common.exportOk"));
    // The browser only reports the download request, not the file's final destination.
    try {
      await recordExport();
    } catch {
      toastError(t("storage.writeError"));
    }
    return true;
  } catch (error) {
    toastError(t(backup && error instanceof backup.InvalidExport ? "storage.invalidExport" : "common.exportError"));
    return false;
  } finally {
    button.disabled = false;
  }
}
