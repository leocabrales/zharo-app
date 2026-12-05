/* Config de la app. Sin secretos. El backend (Apps Script) se llama SOLO por POST, con la sesión en el cuerpo:
   nunca en la URL (no queda en historiales, logs ni proxies). */
// La app no se puede mostrar dentro de otra página (evita clickjacking).
if (typeof window !== "undefined" && window.top !== window.self) {
  try { document.documentElement.style.display = "none"; window.top.location = window.self.location.href; } catch (_) {}
}

const ZharoConfig = (() => {
  const KEYS = {
    googleClientId: "zharo_google_client_id",
    user: "zharo_user",
  };

  // Descriptor del backend: archivo servido junto con la app (no se lee de GitHub).
  const DESCRIPTOR = "status/submit.json";
  const DEFAULT_STATUS_BASE = "status";
  const GAS_EXEC_TTL_MS = 10 * 60 * 1000;
  const TIMEOUT_MS = 30000;
  const DEFAULT_GOOGLE_CLIENT_ID = "508282059589-ukbshtuf8u7jck1nto5ir4olrsqbrc6n.apps.googleusercontent.com";
  let gasExec = { url: "", fetchedAt: 0 };
  let gasExecPromise = null;

  function get(k, def = "") {
    if (k === "googleClientId") return DEFAULT_GOOGLE_CLIENT_ID;
    if (k === "statusBaseUrl") return DEFAULT_STATUS_BASE;
    return def;
  }
  function set() {}
  function isDev() { return false; }   // sin modo prueba: todo requiere login real
  function all() {
    return { googleClientId: DEFAULT_GOOGLE_CLIENT_ID, statusBaseUrl: DEFAULT_STATUS_BASE, devMode: false };
  }

  function httpsUrl(value) {
    try {
      const u = new URL(String(value || "").trim());
      return u.protocol === "https:" && u.hostname === "script.google.com" ? u.toString() : "";
    } catch { return ""; }
  }

  async function gasExecUrl(force) {
    const age = Date.now() - gasExec.fetchedAt;
    if (gasExec.url && !force && age < GAS_EXEC_TTL_MS) return gasExec.url;
    if (gasExecPromise) return gasExecPromise;
    gasExecPromise = (async () => {
      try {
        const r = await fetch(DESCRIPTOR + "?t=" + Date.now(), { cache: "no-store", credentials: "same-origin" });
        const d = r.ok ? await r.json() : null;
        const url = httpsUrl(d && d.url);
        if (url) gasExec = { url, fetchedAt: Date.now() };
      } catch (_) {}
      return gasExec.url;
    })().finally(() => { gasExecPromise = null; });
    return gasExecPromise;
  }

  // Sesión del usuario logueado (la entrega el servidor al entrar; vence sola).
  function token() {
    try {
      const u = JSON.parse(localStorage.getItem(KEYS.user) || "null");
      if (!u || !u.id_token) return "";
      if (u.exp && Number(u.exp) * 1000 < Date.now() + 15000) return "";
      return u.id_token;
    } catch { return ""; }
  }

  // Única salida hacia el backend. text/plain para que no haya preflight CORS.
  async function gasCall(action, data = {}, opts = {}) {
    const exec = await gasExecUrl(false);
    if (!exec) throw new Error("sin_backend");
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), opts.timeout || TIMEOUT_MS) : 0;
    try {
      const body = { ...data, action, id_token: opts.idToken != null ? opts.idToken : token() };
      const r = await fetch(exec, {
        method: "POST", cache: "no-store", mode: "cors", credentials: "omit", redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify(body),
        signal: ctrl ? ctrl.signal : undefined,
      });
      if (!r.ok) throw new Error("http_" + r.status);
      const out = await r.json();
      if (out && out.ok === false && out.error === "unauthorized" && typeof window !== "undefined") {
        try { window.dispatchEvent(new CustomEvent("zharo:unauthorized")); } catch (_) {}
      }
      return out;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function isPublicStatus(data) {
    return !!(data && typeof data === "object" && !Array.isArray(data) && data.ok !== false
      && data.channels && typeof data.channels === "object" && !Array.isArray(data.channels));
  }

  function caseIdFromUrl(url) {
    const m = String(url || "").match(/\/([A-Za-z0-9._~-]{1,80})\.json(?:\?.*)?$/);
    if (!m) return "";
    const id = m[1];
    const low = id.toLowerCase();
    if (low === "submit" || low === "casos_feed" || low === "casos_feed_admin") return "";
    return id;
  }

  // Compatibilidad con el código existente: "<base>/<caso>.json" = estado del caso, leído del backend por POST.
  async function fetchLiveJson(url) {
    const empty = { ok: false, notModified: false, missing: false, json: null, via: "gas" };
    const id = caseIdFromUrl(url);
    if (!id) return empty;
    try {
      const d = await gasCall("status", { id });
      if (isPublicStatus(d)) return { ok: true, notModified: false, missing: false, json: d, via: "gas" };
      if (d && d.ok === false && d.missing) return { ...empty, missing: true };
      return empty;
    } catch (_) {
      return empty;
    }
  }

  return { KEYS, get, set, isDev, all, DEFAULT_STATUS_BASE, fetchLiveJson, gasExecUrl, gasCall, token };
})();
