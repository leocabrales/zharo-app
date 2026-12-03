/* Confirmar: el comercial elige el canal con el que cierra y la PC carga la operación en el admin de ZARO.
   Solo para canales con oferta (pre aprobado). Pide los datos del cliente que el alta necesita. */
const ZharoConfirmar = (() => {
  const LABEL = { columbia: "Columbia", galicia: "Galicia", creditcar: "CreditCar", nacion: "Nación" };
  const ESTADO = {
    pendiente: "Enviada, esperando la carga en el sistema de ZARO",
    cargando: "Cargando en el sistema de ZARO…",
    ensayo: "En revisión (modo ensayo): todavía no se cargó",
    cargada: "Operación cargada en el sistema de ZARO",
    error: "No se pudo cargar",
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

  function token() {
    try {
      const u = (typeof ZharoAuth !== "undefined" && ZharoAuth.currentUser) ? ZharoAuth.currentUser() : null;
      if (!u || !u.id_token) return "";
      if (u.exp && (Number(u.exp) * 1000) < Date.now() + 15000) return "";
      return u.id_token;
    } catch { return ""; }
  }

  async function exec() {
    if (typeof ZharoConfig === "undefined" || !ZharoConfig.gasExecUrl) return "";
    try { return await ZharoConfig.gasExecUrl(false); } catch { return ""; }
  }

  async function estado(caseId) {
    const t = token(), e = await exec();
    if (!t || !e) return null;
    try {
      const u = new URL(e);
      u.searchParams.set("action", "confirm_status");
      u.searchParams.set("case_id", caseId);
      u.searchParams.set("id_token", t);
      u.searchParams.set("t", String(Date.now()));
      const r = await fetch(u.toString(), { cache: "no-store", mode: "cors", credentials: "omit", redirect: "follow" });
      const d = await r.json();
      return d && d.ok ? (d.confirm || null) : null;
    } catch { return null; }
  }

  async function enviar(caseId, canal, datos, sel) {
    const t = token(), e = await exec();
    if (!t) return { ok: false, error: "Tu sesión venció. Volvé a entrar." };
    if (!e) return { ok: false, error: "No se pudo conectar. Probá de nuevo." };
    try {
      const r = await fetch(e, {
        method: "POST", cache: "no-store", mode: "cors", credentials: "omit",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({ source: "zharo-web", action: "confirmar", id_token: t, case_id: caseId, canal, datos,
          plazo: sel && sel.plazo || null, tipo: sel && sel.tipo || "" }),
      });
      return await r.json();
    } catch { return { ok: false, error: "No se pudo conectar. Probá de nuevo." }; }
  }

  // Botón (solo si la confirmación no existe o falló).
  // Botón Confirmar de una fila de plazo (solo si la consulta no se confirmó, o si falló / fue ensayo).
  function boton(canalId, conf, plazo, tipo) {
    if (conf && conf.estado !== "error" && conf.estado !== "ensayo") return "";
    return `<button type="button" class="cx-confirm" data-confirm="${esc(canalId)}" data-plazo="${esc(plazo || "")}" data-tipo="${esc(tipo || "")}" title="Confirmar${plazo ? " " + esc(plazo) + " meses" : ""}" aria-label="Confirmar${plazo ? " " + esc(plazo) + " meses" : ""}"><span class="cf-txt">Confirmar</span><span class="cf-ico" aria-hidden="true">✓</span></button>`;
  }

  function banner(conf) {
    if (!conf) return "";
    const rechZ = conf.estado === "cargada" && /rechaz/i.test(String(conf.mensaje || ""));
    const cls = rechZ ? "st-no" : conf.estado === "cargada" ? "st-ok" : conf.estado === "error" ? "st-no" : "st-review";
    const op = (conf.plazo ? ` a ${esc(conf.plazo)} meses` : "") + (conf.tipo && /uva/i.test(conf.tipo) ? " (UVA)" : "")
      + (conf.op ? ` · Operación #${esc(conf.op)}` : "");
    const msg = (conf.mensaje ? `<div class="cx-conf-msg">${esc(conf.mensaje)}</div>` : "")
      + (conf.mas_capital ? `<div class="cx-conf-msg">Pedido de más capital: neto ${esc(typeof ZharoOferta !== "undefined" ? ZharoOferta.fmtNeto(conf.mas_capital) : conf.mas_capital)} (revisión manual)</div>` : "");
    const otra = (conf.estado === "error" || conf.estado === "ensayo") ? `<div class="cx-conf-msg">Podés volver a confirmar.</div>` : "";
    return `<div class="cx-conf"><span class="q-st ${cls}"><i></i>${esc(rechZ ? "Cargada, pero rechazada por el sistema de ZARO" : (ESTADO[conf.estado] || conf.estado))}</span>
      <div class="cx-conf-sub">${esc(LABEL[conf.canal] || conf.canal || "")}${op}</div>${msg}${otra}</div>`;
  }

  function abrir(caso, oferta, onDone, sel) {
    sel = sel || {};
    const hasOf = typeof ZharoOferta !== "undefined";
    const netoN = sel.neto != null ? sel.neto : oferta && oferta.neto;
    const neto = netoN != null && hasOf ? ZharoOferta.fmtNeto(netoN) : "";
    const plN = sel.plazo || (oferta && oferta.cuotaPlazo);
    const pl = (plN ? ` a ${plN} meses` : "") + (sel.tipo && /uva/i.test(sel.tipo) ? " (UVA)" : "")
      + (sel.cuota != null && hasOf ? ` · 1ª cuota ${ZharoOferta.fmtCuota(sel.cuota)}` : "");
    const wrap = document.createElement("div");
    wrap.className = "cf-back";
    wrap.innerHTML = `<div class="cf-sheet" role="dialog" aria-modal="true">
      <h3>Confirmar con ${esc(LABEL[oferta.id] || oferta.id)}</h3>
      <p class="cf-sub">${esc(neto)}${esc(pl)}. Se carga la operación en el sistema de ZARO con tu usuario; en Observaciones queda el resultado de todos los canales.</p>
      <form class="cf-form" novalidate>
        <label>Celular del cliente</label>
        <input name="celular" inputmode="numeric" maxlength="10" placeholder="Ej: 1122334455 (10 números, sin 0 ni 15)">
        <label>Mail del cliente</label>
        <input name="email" type="email" autocomplete="off">
        <label>Tipo de ingresos</label>
        <select name="tipo_ingresos"><option value="">Elegí</option><option>Recibo de sueldo</option><option>Monotributo</option><option>Responsable Inscripto</option><option>Trabajador Informal</option></select>
        <label>Ingresos netos por mes</label>
        <input name="ingresos_netos" inputmode="numeric" placeholder="$">
        <label>Código postal</label>
        <input name="cp" inputmode="numeric" maxlength="4">
        <label>Estado civil</label>
        <select name="estado_civil"><option value="">Elegí</option><option value="soltero">Soltero/a</option><option value="casado">Casado/a</option><option value="divorciado">Divorciado/a</option><option value="viudo">Viudo/a</option></select>
        <label class="cf-check"><input type="checkbox" name="mas"> Necesita más capital (se pide revisión manual al canal)</label>
        <div class="cf-mas" hidden>
          <label>Neto que necesita</label>
          <input name="mas_capital" inputmode="numeric" placeholder="$">
        </div>
        <label>Comentario para el ejecutivo (opcional)</label>
        <textarea name="comentario" maxlength="300" rows="2" placeholder="Ej: la agencia lo vende a $ 5.000.000"></textarea>
        <div class="cf-err" aria-live="polite"></div>
        <div class="cf-actions">
          <button type="button" class="btn" data-cf-cancel>Cancelar</button>
          <button type="submit" class="btn primary">Confirmar y cargar</button>
        </div>
      </form></div>`;
    document.body.appendChild(wrap);
    const f = wrap.querySelector("form");
    const err = wrap.querySelector(".cf-err");
    const ing = f.ingresos_netos;
    ing.addEventListener("input", () => {
      const n = ing.value.replace(/\D/g, "");
      ing.value = n ? "$ " + Number(n).toLocaleString("es-AR") : "";
    });
    const masBox = wrap.querySelector(".cf-mas");
    f.mas.addEventListener("change", () => { masBox.hidden = !f.mas.checked; if (f.mas.checked) f.mas_capital.focus(); });
    f.mas_capital.addEventListener("input", () => {
      const n = f.mas_capital.value.replace(/\D/g, "");
      f.mas_capital.value = n ? "$ " + Number(n).toLocaleString("es-AR") : "";
    });
    const cerrar = () => wrap.remove();
    wrap.addEventListener("click", (e) => { if (e.target === wrap || e.target.closest("[data-cf-cancel]")) cerrar(); });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const datos = {
        celular: f.celular.value.replace(/\D/g, ""),
        email: f.email.value.trim(),
        tipo_ingresos: f.tipo_ingresos.value,
        ingresos_netos: f.ingresos_netos.value.replace(/\D/g, ""),
        cp: f.cp.value.replace(/\D/g, ""),
        estado_civil: f.estado_civil.value,
        mas_capital: f.mas.checked ? f.mas_capital.value.replace(/\D/g, "") : "",
        comentario: f.comentario.value.trim().slice(0, 300),
      };
      const faltan = [];
      if (!/^\d{10}$/.test(datos.celular)) faltan.push("celular (10 números)");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(datos.email)) faltan.push("mail");
      if (!datos.tipo_ingresos) faltan.push("tipo de ingresos");
      if (!datos.ingresos_netos) faltan.push("ingresos netos");
      if (!/^\d{4}$/.test(datos.cp)) faltan.push("código postal (4 números)");
      if (!datos.estado_civil) faltan.push("estado civil");
      if (f.mas.checked && !(Number(datos.mas_capital) > (Number(netoN) || 0))) faltan.push("neto que necesita (mayor al aprobado)");
      if (faltan.length) { err.textContent = "Revisá: " + faltan.join(", ") + "."; return; }
      const btn = f.querySelector("button[type=submit]");
      btn.disabled = true; btn.textContent = "Enviando…"; err.textContent = "";
      const r = await enviar(caso.id, oferta.id, datos, sel);
      if (r && r.ok) { cerrar(); onDone && onDone(r.confirm); return; }
      btn.disabled = false; btn.textContent = "Confirmar y cargar";
      err.textContent = r && r.error === "ya_confirmada" ? "Esta consulta ya fue confirmada."
        : r && r.error === "forbidden" ? "Solo quien cargó la consulta puede confirmarla."
        : r && r.error === "datos_incompletos" ? "Faltan datos: " + (r.faltan || []).join(", ")
        : (r && r.error && r.error.length > 20 ? r.error : "No se pudo enviar. Probá de nuevo.");
    });
    setTimeout(() => f.celular.focus(), 50);
  }

  return { estado, boton, banner, abrir };
})();
