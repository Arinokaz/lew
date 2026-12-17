import * as router from "./router.js";
import * as settings from "./services/settings.js";
import * as i18n from "./services/i18n.js";
import { refreshStreakOnVisit } from "./services/streak.js";
import "./components/toast.js";
import { toast } from "./components/toast.js";

async function bootstrap() {
  window.addEventListener("lew:storage-error", () => {
    toast(i18n.t("storage.writeError"), { id: "storage-error", kind: "error" });
  });
  window.addEventListener("lew:replacement", () => {
    settings.reload();
    i18n.setLang(settings.get("uiLang"));
    window.__appShell?.refresh();
    router.replace("/", { force: true });
    toast(i18n.t("storage.replaced"), { id: "replacement" });
  });
  settings.applyTheme();
  i18n.setLang(settings.get("uiLang"));
  settings.applyLanguage();
  router.init();

  const outlet = document.getElementById("app");
  if (!outlet) return;

  const splash = document.getElementById("splash");
  if (splash) {
    splash.classList.add("splash--hidden");
    setTimeout(() => splash.remove(), 300);
  }

  const firstInteraction = () => {
    const ctx = window.AudioContext || window.webkitAudioContext;
    if (ctx && !window.__audioCtx) {
      try {
        window.__audioCtx = new ctx();
        window.__audioCtx.resume().catch(() => {});
      } catch (e) {}
    }
    document.removeEventListener("pointerdown", firstInteraction, true);
    document.removeEventListener("keydown", firstInteraction, true);
  };
  document.addEventListener("pointerdown", firstInteraction, true);
  document.addEventListener("keydown", firstInteraction, true);

  const { bootstrap: bootShell } = await import("./components/app-shell.js");
  const shell = await bootShell(outlet);

  if (router.currentPath() !== "/" || shell.hasAttribute("onboarding")) {
    try {
      await refreshStreakOnVisit();
    } catch (e) {
      console.warn("[streak] refresh failed", e);
    }
  }

  registerSW();
}

function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  if (location.protocol !== "http:" && location.protocol !== "https:") return;
  const register = () => {
    navigator.serviceWorker
      .register("./service-worker.js")
      .then((reg) => {
        if (!reg) return;
        if (reg.waiting) promptUpdate(reg);
        reg.addEventListener("updatefound", () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              promptUpdate(reg);
            }
          });
        });
      })
      .catch((e) => console.warn("[SW] registration failed", e));
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

function promptUpdate(reg) {
  if (!navigator.serviceWorker?.controller) return;
  let confirming = false;
  const reload = async () => {
    if (confirming) return;
    confirming = true;
    if (document.body.dataset.quizActive === "true") {
      try {
        const { openDialog } = await import("./components/dialog.js");
        const confirmed = await openDialog({
          message: i18n.t("quiz.leaveConfirm"),
          confirmLabel: i18n.t("quiz.leave"),
          danger: true,
        });
        if (!confirmed) {
          confirming = false;
          return;
        }
      } catch (error) {
        console.error("[SW] update confirmation", error);
        confirming = false;
        return;
      }
    }
    if (!reg.waiting) return location.reload();
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
    reg.waiting.postMessage({ type: "SKIP_WAITING" });
  };
  toast(i18n.t("app.swUpdate"), { duration: 0, onClick: reload, id: "sw-update" });
}

bootstrap().catch((e) => {
  console.error("[app] bootstrap failed", e);
  const app = document.getElementById("app");
  if (app) {
    app.innerHTML = `
      <div class="empty-state">
        <div class="empty-state__title">${i18n.t("app.startupError")}</div>
        <pre style="white-space:pre-wrap;text-align:left;max-width:600px;margin:auto">${(e?.stack || e?.message || String(e)).replace(/</g, "&lt;")}</pre>
      </div>
    `;
  }
});
