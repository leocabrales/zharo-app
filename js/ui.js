function zharoToast(msg) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    t.className = "toast";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._tm);
  t._tm = setTimeout(() => t.classList.remove("show"), 2200);
}

// Escapa texto para meterlo en HTML (un solo helper para toda la app).
function zharoEsc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
}
function zharoSafeImg(u) {
  return /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(String(u || "")) ? zharoEsc(u) : "";
}

function zharoPaintChrome(active) {
  const u = ZharoAuth.currentUser();
  const bar = document.getElementById("userbar");
  const dark = document.body.classList.contains("login-body");
  if (bar && u) {
    const img = zharoSafeImg(u.picture);
    const nombre = zharoEsc(u.name || u.email), mail = zharoEsc(u.email || "");
    if (dark) {
      bar.innerHTML = `<div class="who">${img ? `<img src="${img}" alt="" referrerpolicy="no-referrer">` : ""}<div><span>${nombre}</span><small>${mail}</small></div></div>
        <button type="button" id="btnLogout">Salir</button>`;
    } else {
      bar.innerHTML = `${img ? `<img src="${img}" alt="" referrerpolicy="no-referrer">` : ""}<span>${nombre}</span>
        <button class="btn ghost" type="button" id="btnLogout" style="padding:6px 10px;font-size:12px">Salir</button>`;
    }
    const b = document.getElementById("btnLogout");
    if (b) b.onclick = () => ZharoAuth.logout();
  }
  document.querySelectorAll("[data-nav]").forEach(a => {
    if (a.getAttribute("data-nav") === active) a.classList.add("active");
  });
}

function zharoBuildText(d) {
  const auto = [d.marca, d.modelo, d.version, d.anio].filter(Boolean).join(" ");
  const neto = d.neto === "máximo" || d.neto == null ? "máximo" :
    (typeof d.neto === "number" ? d.neto.toLocaleString("es-AR").replace(/,/g, ".") : String(d.neto));
  return [
    `AGENCIA: ${d.agencia || ""}`,
    `DNI: ${d.dni || ""}`,
    `NOMBRE Y APELLIDO: ${d.nombre || ""}`,
    `AUTO (marca, modelo, versión y año): ${auto}`,
    `NETO A SOLICITAR: ${neto}`,
    `PLAZO (meses): ${d.plazo || ""}`,
  ].join("\n");
}

async function zharoSubmitCase(data, user) {
  const text = zharoBuildText(data);
  const caseId = (crypto && crypto.randomUUID) ? crypto.randomUUID() : ("c_" + Date.now().toString(36));
  const auto = [data.marca, data.modelo, data.version, data.anio].filter(Boolean).join(" ");

  const payload = {
    source: "zharo-web",
    case_id: caseId,
    from_name: user?.name || "",
    username: user?.email || "",
    email: user?.email || "",
    text,
    date: Math.floor(Date.now() / 1000),
    form: data,
  };

  const saved = ZharoCasos.add({
    id: caseId,
    email: user?.email,
    agencia: data.agencia,
    dni: data.dni,
    nombre: data.nombre,
    auto,
    neto: data.neto,
    plazo: data.plazo,
    status: "cotizando",
    payload,
    channels: ZharoCasos.emptyChannels(),
  });

  let remote = { ok: false, skipped: true, reason: "sin_envio" };

  // Único camino: el Apps Script, con el login de Google del comercial (el servidor lo verifica).
  // Sin respaldos por GitHub ni webhooks: ningún dato del cliente pasa por lugares públicos.
  const idToken = (user && user.id_token) || "";
  if (!idToken) {
    remote = { ok: false, skipped: false, error: "Tu sesión venció. Volvé a entrar.", unauthorized: true };
    return { saved, payload, remote, text, caseId };
  }
  const pub = { url: await ZharoConfig.gasExecUrl(false), contentType: "text/plain;charset=UTF-8" };
  if (pub.url) {
    try {
      const r = await fetch(pub.url, {
        method: "POST",
        headers: { "Content-Type": pub.contentType },
        body: JSON.stringify({ ...payload, id_token: idToken }),
        mode: "cors",
        redirect: "follow",
      });
      let j = null;
      try { j = await r.json(); } catch (_) { j = null; }
      const ok = r.ok && !!(j && j.ok);
      remote = { ok, status: r.status, skipped: false, via: "public" };
      if (j && j.error === "unauthorized") {
        remote.unauthorized = true;
        remote.error = "Tu sesión venció o tu mail no está habilitado. Volvé a entrar.";
      } else if (!ok) {
        const msgs = { rate_limited: "Cargaste muchos casos en la última hora. Esperá unos minutos y volvé a intentar.",
                       forbidden: "No se pudo cargar el caso. Volvé a intentarlo desde el formulario.",
                       payload_too_large: "Los datos cargados son demasiado largos. Revisá el formulario." };
        remote.error = (j && (j.message || msgs[j.error] || j.error)) || ("HTTP " + r.status);
      }
    } catch (e) {
      remote = { ok: false, skipped: false, error: String(e && e.message || e), via: "public" };
    }
  }
  return { saved, payload, remote, text, caseId };
}

function zharoRegisterSW() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const host = location.hostname;
  const ok = location.protocol === "https:" || host === "localhost" || host === "127.0.0.1";
  if (!ok) return;
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
if (typeof window !== "undefined") {
  if (document.readyState === "complete") zharoRegisterSW();
  else window.addEventListener("load", zharoRegisterSW);
}
