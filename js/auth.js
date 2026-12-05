/* Login Google. Quién está habilitado lo decide SOLO el servidor (Apps Script, lista privada):
   después del login se pregunta "whoami" con el token de Google. No hay lista pública de mails. */
const ZharoAuth = (() => {
  async function loadAllow() { return {}; }

  function normEmail(e) {
    return String(e || "").trim().toLowerCase();
  }

  function vigente(u) {
    return !!(u && u.provider === "google" && u.verified && u.id_token && (!u.exp || u.exp * 1000 > Date.now() + 60000));
  }

  function isAllowed(email) {
    const u = currentUser();
    return vigente(u) && normEmail(u.email) === normEmail(email);
  }

  function isAdmin(email) {
    const u = currentUser();
    if (!vigente(u) || !u.admin) return false;
    return !email || normEmail(email) === normEmail(u.email);
  }

  function currentUser() {
    try {
      const raw = localStorage.getItem(ZharoConfig.KEYS.user);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function saveUser(u) {
    localStorage.setItem(ZharoConfig.KEYS.user, JSON.stringify(u));
  }

  // Borra todo lo de ZHARO que quedó en este dispositivo (sesión, casos guardados, formularios precargados).
  function borrarDatosLocales() {
    for (const store of [localStorage, sessionStorage]) {
      try {
        const keys = [];
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (k && /^zharo/i.test(k)) keys.push(k);
        }
        keys.forEach((k) => store.removeItem(k));
      } catch (_) {}
    }
  }

  async function logout() {
    try { await ZharoConfig.gasCall("logout", {}, { timeout: 5000 }); } catch (_) {}   // corta la sesión en el servidor
    borrarDatosLocales();
    try { if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect(); } catch (_) {}
    location.href = "index.html";
  }

  async function requireAuth(opts = {}) {
    const u = currentUser();
    if (vigente(u)) return u;
    if (u) localStorage.removeItem(ZharoConfig.KEYS.user);      // sesión vencida: volver a entrar
    if (opts.redirect !== false) {
      const next = encodeURIComponent(location.pathname.split("/").pop() + location.search);
      location.href = "index.html?next=" + next;
    }
    return null;
  }

  function enterDev() { return null; }   // modo prueba desactivado: sin login real no se usa nada

  // Canjea el login de Google por una sesión del servidor (va en el cuerpo de un POST, nunca en la URL).
  async function whoami(idToken) {
    return ZharoConfig.gasCall("whoami", {}, { idToken });
  }

  function parseJwt(token) {
    try {
      const payload = token.split(".")[1];
      const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
      return JSON.parse(decodeURIComponent(escape(json)));
    } catch { return null; }
  }

  async function onCredential(response) {
    const data = parseJwt(response.credential);
    if (!data || !data.email) {
      alert("No pude leer el login de Google.");
      return;
    }
    let who = null, redFalla = false;
    try { who = await whoami(response.credential); } catch { redFalla = true; }
    if (redFalla || !who) {
      alert("No pudimos conectar con ZHARO. Revisá la conexión y probá de nuevo.");
      return;
    }
    if (!who.ok || !who.session) {
      alert("Tu mail no está habilitado en ZHARO.\nPedile a Leo que te dé de alta.");
      return;
    }
    saveUser({
      email: normEmail(who.email || data.email),
      name: data.name || data.email,
      picture: data.picture || "",
      provider: "google",
      verified: true,
      admin: !!who.admin,
      at: Date.now(),
      exp: who.exp || null,
      id_token: who.session,          // sesión del servidor (no el token de Google)
    });
    const q = new URLSearchParams(location.search);
    // Sin destino pedido, va al menú principal (index); si venía de una pantalla, vuelve a esa.
    const next = q.get("next");
    location.href = next && /^[\w.-]+\.html(\?.*)?$/.test(next) ? next : "index.html";
  }

  async function initGoogleButton(elId) {
    const clientId = ZharoConfig.get("googleClientId");
    const wrap = document.getElementById(elId);
    if (!wrap) return;

    if (!clientId) {
      wrap.innerHTML = `<div class="muted" style="text-align:center">
        No se pudo cargar el login de Google.
      </div>`;
      return;
    }

    if (!window.google || !google.accounts || !google.accounts.id) {
      wrap.innerHTML = `<div class="muted">Cargando Google…</div>`;
      return;
    }

    google.accounts.id.initialize({
      client_id: clientId,
      callback: onCredential,
      auto_select: true,
      ux_mode: "popup",
    });
    wrap.innerHTML = "";
    google.accounts.id.renderButton(wrap, {
      theme: "outline",
      size: "large",
      shape: "pill",
      text: "signin_with",
      locale: "es-419",
      width: 320,
    });
  }

  // Si el servidor dice que la sesión no vale (vencida, revocada o dado de baja), volver a entrar.
  if (typeof window !== "undefined") {
    window.addEventListener("zharo:unauthorized", () => {
      if (/(^|\/)(index\.html)?$/.test(location.pathname)) return;
      try { localStorage.removeItem(ZharoConfig.KEYS.user); } catch (_) {}
      requireAuth();
    });
  }

  return { loadAllow, borrarDatosLocales, isAllowed, isAdmin, normEmail, currentUser, saveUser, logout, requireAuth, enterDev, initGoogleButton, onCredential };
})();
