const listeners = new Set();

const BASE = new URL("./", document.baseURI).pathname;

let current = toRel(location.pathname || "/");
let position = history.state?.position ?? 0;
let confirming = false;

if (typeof window !== "undefined" && "scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}

function toFull(rel) {
  if (!rel || rel === "/") return BASE || "/";
  const stripped = rel.replace(/^\//, "");
  return (BASE || "") + stripped;
}

function toRel(full) {
  const f = full || "/";
  if (f === BASE || f === `${BASE}index.html`) return "/";
  if (BASE && f.startsWith(BASE)) return "/" + f.slice(BASE.length);
  return f;
}

async function confirmExit() {
  const { openDialog } = await import("./components/dialog.js");
  const i18n = await import("./services/i18n.js");
  return openDialog({
    message: i18n.t("quiz.leaveConfirm"),
    confirmLabel: i18n.t("quiz.leave"),
    cancelLabel: i18n.t("common.cancel"),
    danger: true,
  });
}

export function saveView(view) {
  if (!confirming) history.replaceState({ ...history.state, view }, "");
}

export function init() {
  history.replaceState({ ...history.state, position }, "");
  window.addEventListener("popstate", async () => {
    if (confirming) return;
    if (document.body.dataset.quizActive === "true" && toRel(location.pathname) !== current) {
      // The browser has already moved. Only cancellation needs another traversal.
      confirming = true;
      const from = current;
      const leave = await confirmExit();
      confirming = false;
      if (current !== from) return;
      if (!leave) {
        const delta = position - (history.state?.position ?? position - 1);
        if (delta) history.go(delta);
        return;
      }
    }
    const next = toRel(location.pathname || "/");
    position = history.state?.position ?? position - 1;
    if (next === current) return;
    current = next;
    emit(current, { restoreScroll: true });
  });

  document.addEventListener("click", async (e) => {
    const link = e.target.closest("a[data-link]");
    if (!link) return;
    if (link.origin !== location.origin || !link.pathname.startsWith(BASE)) return;
    const href = toRel(link.pathname);
    e.preventDefault();
    if (document.body.dataset.quizActive === "true" && href !== current) {
      if (!confirming && await confirmExit()) go(href);
      return;
    }
    go(href);
  });

  current = toRel(location.pathname || "/");
  return current;
}

export function go(path, opts = {}) {
  const rel = path || "/";
  if (rel === current && !opts.force) return;
  const userInitiated = opts.userInitiated !== false;
  const full = toFull(rel);
  if (!opts.replace) {
    history.replaceState({ ...history.state, position, scrollY: window.scrollY }, "", toFull(current));
    history.pushState({ position: position + 1 }, "", full);
    position++;
  } else {
    history.replaceState({ position, view: rel === current ? history.state?.view : undefined }, "", full);
  }
  current = rel;
  emit(current, { restoreScroll: false, userInitiated });
}

export function silentGo(path) {
  return go(path, { userInitiated: false });
}

export function replace(path, opts = {}) {
  go(path, { replace: true, ...opts });
}

export function currentPath() {
  return current;
}

export function onChange(handler) {
  listeners.add(handler);
  return () => listeners.delete(handler);
}

function emit(path, opts = {}) {
  for (const fn of listeners) {
    try {
      fn(path, opts);
    } catch (e) {
      console.warn("[router] listener error", e);
    }
  }
}
