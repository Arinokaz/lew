class ToastStack extends HTMLElement {
  constructor() {
    super();
    this._toasts = new Map();
  }

  connectedCallback() {
    if (!this.id) this.id = "toast-stack";
    window.addEventListener("lew:toast", this._onToast);
  }

  _onToast = e => this.show(e.detail);

  disconnectedCallback() {
    window.removeEventListener("lew:toast", this._onToast);
    for (const { timer, toast } of this._toasts.values()) {
      clearTimeout(timer);
      toast.remove();
    }
    this._toasts.clear();
  }

  show({ id, message, kind = "info", duration = 3500, onClick }) {
    if (!id) id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (this._toasts.has(id)) return id;
    const toast = document.createElement(onClick ? "button" : "div");
    toast.className = `toast toast--${kind}`;
    if (onClick) {
      toast.type = "button";
      toast.classList.add("toast--action");
      toast.addEventListener("click", onClick);
    } else toast.setAttribute("role", kind === "error" ? "alert" : "status");
    toast.textContent = message;
    const inline = kind === "achievement" && document.querySelector(".session-result__achievements");
    if (inline) {
      inline.appendChild(toast);
      return id;
    }
    this.appendChild(toast);
    const timer = duration > 0 ? setTimeout(() => this.dismiss(id), duration) : null;
    this._toasts.set(id, { toast, timer });
    return id;
  }

  collectAchievements(host) {
    for (const [id, { toast, timer }] of this._toasts) {
      if (!toast.classList.contains("toast--achievement") || toast.classList.contains("toast--closing")) continue;
      clearTimeout(timer);
      this._toasts.delete(id);
      host.appendChild(toast);
    }
  }

  dismiss(id) {
    const entry = this._toasts.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.toast.classList.add("toast--closing");
    entry.timer = setTimeout(() => {
      entry.toast.remove();
      this._toasts.delete(id);
    }, 200);
  }
}

customElements.define("toast-stack", ToastStack);

export function toast(message, opts = {}) {
  window.dispatchEvent(
    new CustomEvent("lew:toast", {
      detail: { message, ...opts },
    })
  );
}

export function toastSuccess(message, opts = {}) {
  return toast(message, { kind: "success", ...opts });
}

export function toastError(message, opts = {}) {
  return toast(message, { kind: "error", ...opts });
}
