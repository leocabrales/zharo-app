/* Mejor opción + compartir (WhatsApp / Web Share). Solo datos reales del banco. */
const ZharoOferta = (() => {
  const LABELS = { columbia: "Columbia", galicia: "Galicia", creditcar: "CreditCar", nacion: "Nación" };
  const IDS = ["columbia", "galicia", "creditcar", "nacion"];
  const OFFER = new Set(["pre_aprobado", "sujeto_analisis"]);

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  }

  function ids() {
    return (typeof ZharoCasos !== "undefined" && ZharoCasos.CHANNEL_IDS) || IDS;
  }

  function label(id) {
    if (typeof ZharoCasos !== "undefined" && ZharoCasos.CHANNEL_LABEL) return ZharoCasos.CHANNEL_LABEL[id] || id;
    return LABELS[id] || id;
  }

  function stateOf(ch) {
    const raw = (ch && (ch.resultado || ch.state)) || "";
    if (typeof ZharoCasos !== "undefined" && ZharoCasos.normResultado) return ZharoCasos.normResultado(raw);
    return String(raw || "");
  }

  function stateLabel(s) {
    if (typeof ZharoCasos !== "undefined" && ZharoCasos.stateLabel) return ZharoCasos.stateLabel(s);
    if (s === "pre_aprobado") return "Pre aprobado";
    if (s === "sujeto_analisis") return "Sujeto a análisis";
    return s || "";
  }

  function num(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    let s = String(v).trim().replace(/[$\s]/g, "");
    if (!s || /m[aá]ximo/i.test(s)) return null;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function requestedPlazo(caso) {
    // Plazo que pidió la agencia (uno solo). Una lista de plazos del banco ("6,8,10,...") no es el pedido.
    const cands = caso ? [caso.plazo_pedido, caso.plazo, caso._raw && caso._raw.plazo_pedido,
                          caso._raw && caso._raw.plazo, caso.plazos] : [];
    for (const raw of cands) {
      if (raw == null || raw === "") continue;
      const t = String(raw).trim();
      if (!/^\d{1,3}(\s*(m|meses))?$/i.test(t)) continue;
      const n = Number(t.replace(/\D/g, ""));
      if (n > 0 && n <= 120) return n;
    }
    return null;
  }

  function cuotaFromOptions(options, plazo) {
    if (!Array.isArray(options)) return null;
    let fallback = null;
    for (const o of options) {
      if (!o || typeof o !== "object") continue;
      if (Array.isArray(o.plazos)) {
        if (plazo != null) {
          const hit = o.plazos.find((x) => x && Number(x.plazo) === plazo && num(x.primera_cuota) != null);
          if (hit) return { valor: num(hit.primera_cuota), plazo: Number(hit.plazo), kind: "primera" };
        }
        const sel = o.plazos.find((x) => x && (plazo == null || Number(x.plazo) === Number(o.plazo)) && num(x.primera_cuota) != null);
        if (sel && fallback == null) fallback = { valor: num(sel.primera_cuota), plazo: Number(sel.plazo), kind: "primera" };
      }
      const v = num(o.primera_cuota);
      if (v != null) {
        const p = num(o.plazo);
        if (plazo != null && p === plazo) return { valor: v, plazo: p, kind: "primera" };
        if (fallback == null) fallback = { valor: v, plazo: p, kind: "primera" };
      }
    }
    return fallback;
  }

  const esUva = (o) => /uva/i.test(String((o && o.tipo) || ""));

  function netoFrom(ch) {
    // Con tasa fija y UVA, el resumen es la tasa fija: neto y cuota tienen que ser del mismo producto.
    const optsAll = Array.isArray(ch && ch.options) ? ch.options : [];
    const fijas = optsAll.filter((o) => o && !esUva(o) && !/plus/i.test(String(o.tipo || "")) && num(o.neto) != null);
    if (fijas.length && optsAll.some((o) => o && esUva(o))) return Math.max(...fijas.map((o) => num(o.neto)));
    const direct = num(ch && ch.neto);
    let best = direct;
    if (Array.isArray(ch && ch.options)) {
      for (const o of ch.options) {
        if (/plus/i.test(String((o && o.tipo) || ""))) continue; // Línea Plus: va en sus filas, el resumen es la Clásica
        const n = num(o && o.neto);
        if (n != null && (best == null || n > best)) best = n;
      }
    }
    return best;
  }

  // Tasa fija primero: la UVA arranca más barata pero se ajusta todos los meses, no se mezcla con la fija.
  // UVA al plazo: su propio neto (en Galicia la UVA suele dar más capital) y su 1ª cuota.
  function uvaAl(uvas, plazo) {
    const c = cuotaFromOptions(uvas, plazo);
    if (!c) return null;
    let neto = null;
    for (const o of uvas) {
      const hit = (o.plazos || []).find((x) => x && Number(x.plazo) === Number(c.plazo));
      neto = num(hit && hit.neto) ?? (Number(o.plazo) === Number(c.plazo) ? num(o.neto) : null) ?? num(o.neto);
      if (neto != null) break;
    }
    return Object.assign(c, { neto });
  }

  function cuotaFrom(ch, plazo) {
    const opts = Array.isArray(ch && ch.options) ? ch.options : null;
    if (opts) {
      const fija = cuotaFromOptions(opts.filter((o) => !esUva(o)), plazo);
      if (fija) return Object.assign(fija, { tipo: opts.some(esUva) ? "Tasa fija" : null });
      const uva = cuotaFromOptions(opts.filter(esUva), plazo);
      if (uva) return Object.assign(uva, { tipo: "UVA" });
    }
    const fromOpts = cuotaFromOptions(ch && ch.options, plazo);
    if (fromOpts) return fromOpts;
    const primera = num(ch && (ch.primera_cuota ?? ch.cuota));
    if (primera != null) return { valor: primera, plazo: num(ch.plazo) || plazo, kind: "primera" };
    const prom = num(ch && (ch.cuota_promedio ?? ch.promedio));
    if (prom != null) return { valor: prom, plazo: num(ch.plazo) || plazo, kind: "promedio" };
    return null;
  }

  // Costo comparable: 1ª cuota (sin seguro) por cada $1.000.000 de neto, al plazo pedido.
  // UVA no entra: su 1ª cuota es más baja pero se ajusta, no es comparable con tasa fija.
  function costoAlPlazo(ch, plazo) {
    if (plazo == null || !Array.isArray(ch && ch.options)) return null;
    let best = null;
    const consider = (cuota, neto) => {
      if (cuota == null || neto == null || neto <= 0) return;
      const ratio = cuota * 1e6 / neto;
      if (!best || ratio < best.ratio) best = { cuota, neto, ratio, plazo };
    };
    for (const o of ch.options) {
      if (!o || typeof o !== "object" || /uva/i.test(String(o.tipo || ""))) continue;
      const neto = num(o.neto) ?? num(ch.neto);
      if (Array.isArray(o.plazos) && o.plazos.length) {
        const hit = o.plazos.find((x) => x && Number(x.plazo) === plazo);
        if (hit) consider(num(hit.primera_cuota), neto);
      } else if (num(o.plazo) === plazo) {
        consider(num(o.primera_cuota), neto);
      }
    }
    return best;
  }

  function offerList(caso) {
    const plazo = requestedPlazo(caso);
    const channels = (caso && caso.channels) || {};
    const out = [];
    for (const id of ids()) {
      const ch = channels[id] || {};
      const state = stateOf(ch);
      if (!OFFER.has(state)) continue;
      const neto = netoFrom(ch);
      const cuota = cuotaFrom(ch, plazo);
      out.push({
        id,
        nombre: label(id),
        state,
        stateLabel: stateLabel(state),
        neto,
        cuota: cuota ? cuota.valor : null,
        cuotaKind: cuota ? cuota.kind : null,
        cuotaPlazo: cuota ? cuota.plazo : null,
        cuotaTipo: cuota ? (cuota.tipo || null) : null,
        cuotaUva: (cuota && cuota.tipo === "Tasa fija") ? uvaAl((ch.options || []).filter(esUva), cuota.plazo) : null,
        costo: costoAlPlazo(ch, plazo),
        pdf_url: ch.pdf_url || null,
      });
    }
    return out;
  }

  function cmpNeto(a, b) {
    if (b.neto !== a.neto) return (b.neto == null ? -1 : b.neto) - (a.neto == null ? -1 : a.neto);
    // Mismo neto (p. ej. todos dan lo pedido): primero pre aprobado, después el más barato al plazo pedido.
    if (a.state !== b.state) return a.state === "pre_aprobado" ? -1 : 1;
    const ra = a.costo ? a.costo.ratio : Infinity, rb = b.costo ? b.costo.ratio : Infinity;
    if (ra !== rb) return ra - rb;
    if (a.state !== b.state) return a.state === "pre_aprobado" ? -1 : 1;
    return ids().indexOf(a.id) - ids().indexOf(b.id);
  }

  function cmpCosto(a, b) {
    if (a.costo.ratio !== b.costo.ratio) return a.costo.ratio - b.costo.ratio;
    if (a.state !== b.state) return a.state === "pre_aprobado" ? -1 : 1;
    return ids().indexOf(a.id) - ids().indexOf(b.id);
  }

  function bestOption(caso) {
    const offers = offerList(caso);
    const withNeto = offers.filter((o) => o.neto != null);
    const mayorNeto = withNeto.length ? [...withNeto].sort(cmpNeto)[0] : null;
    // "Más barata": menor cuota por cada $1M de neto, al plazo pedido (solo bancos con cuota a ese plazo).
    // Se compara a igual monto: solo canales que llegan al neto pedido (el cliente elige capital primero).
    // Si ninguno llega (o se pidió "máximo"), se comparan todos.
    const pedido = num(caso && (caso.neto_pedido ?? caso.neto));
    let withCosto = offers.filter((o) => o.costo);
    if (pedido) {
      const llegan = withCosto.filter((o) => o.neto != null && o.neto >= pedido * 0.995);
      if (llegan.length) withCosto = llegan;
    }
    const barata = withCosto.length ? [...withCosto].sort(cmpCosto)[0] : null;
    const menorCuota = barata ? Object.assign({}, barata, {
      cuota: barata.costo.cuota, cuotaPlazo: barata.costo.plazo, cuotaKind: "primera",
      cuotaTipo: barata.cuotaTipo,
      porMillon: barata.costo.ratio }) : null;
    const same = !!(mayorNeto && menorCuota && mayorNeto.id === menorCuota.id);
    return { offers, mayorNeto, menorCuota, same };
  }

  // Cuotas reales del banco por plazo (mismo neto) para un canal: {plazo: cuota}. Sin UVA.
  function cuotasPorPlazo(ch) {
    const m = {};
    for (const o of (ch && ch.options) || []) {
      if (!o || /uva/i.test(String(o.tipo || ""))) continue;
      for (const x of o.plazos || []) {
        const pl = num(x && x.plazo), cu = num(x && x.primera_cuota);
        if (pl != null && cu != null && m[pl] == null) m[pl] = cu;
      }
      const pl = num(o.plazo), cu = num(o.primera_cuota);
      if (pl != null && cu != null && m[pl] == null) m[pl] = cu;
    }
    return m;
  }

  // Una sola sugerencia para el comercial, siempre con números reales del banco (no va al PDF ni a WhatsApp).
  function sugerencia(caso, best) {
    best = best || bestOption(caso);
    if (!best.offers.length) return null;
    const pedido = num(caso && (caso.neto_pedido ?? caso.neto));
    const plazo = requestedPlazo(caso);
    const pre = best.offers.filter((o) => o.state === "pre_aprobado" && o.neto != null);
    // 1) Lo pedido solo sale sujeto a análisis (o no sale): bajar el monto lo deja pre aprobado.
    if (pedido && !pre.some((o) => o.neto >= pedido * 0.995)) {
      // Solo tiene sentido si lo pedido sale en algún banco pero sujeto a análisis: bajando un poco queda pre aprobado.
      const llega = best.offers.filter((o) => o.state !== "pre_aprobado" && o.neto != null && o.neto >= pedido * 0.995);
      const cand = pre.filter((o) => o.neto >= pedido * 0.6).sort(cmpNeto)[0];
      if (cand && llega.length) {
        return `Lo pedido sale con ${llega[0].nombre} sujeto a análisis. Si bajás a ${fmtNeto(cand.neto)}, ${cand.nombre} lo da pre aprobado.`;
      }
    }
    // 2) Más plazo con el mismo banco baja la cuota bastante (mismo neto).
    if (plazo) {
      const o = best.same ? best.mayorNeto : (best.mayorNeto || best.menorCuota);
      const chans = [o, best.menorCuota].filter(Boolean);
      for (const x of chans) {
        const m = cuotasPorPlazo(((caso && caso.channels) || {})[x.id]);
        const base = m[plazo];
        if (base == null) continue;
        const pl = Object.keys(m).map(Number).filter((p) => p > plazo && m[p] <= base * 0.85).sort((a, b) => a - b)[0];
        if (pl) return `Pasando a ${pl} meses con ${x.nombre}, la 1ª cuota baja de ${fmtCuota(base)} a ${fmtCuota(m[pl])} (mismo neto).`;
      }
    }
    return null;
  }

  function fmtNeto(n) {
    if (n == null) return "—";
    if (typeof ZharoCasos !== "undefined" && ZharoCasos.fmtMoney) return "$ " + ZharoCasos.fmtMoney(n);
    return "$ " + Number(n).toLocaleString("es-AR", { maximumFractionDigits: 0 });
  }

  function fmtCuota(n) {
    const v = num(n);
    if (v == null) return "—";
    return "$ " + v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function cuotaCaption(o) {
    if (!o || o.cuota == null) return null;
    const kind = o.cuotaKind === "promedio" ? "Cuota promedio (sin seguro)" : "1ª cuota (sin seguro)";
    const pl = o.cuotaPlazo ? ` · ${o.cuotaPlazo} meses` : "";
    const tp = o.cuotaTipo ? ` · ${o.cuotaTipo}` : "";
    return kind + pl + tp + ": " + fmtCuota(o.cuota);
  }

  // Galicia también ofrece UVA: se informa aparte, aclarando que se ajusta.
  function uvaCaption(o) {
    if (!o || !o.cuotaUva || o.cuotaUva.valor == null) return null;
    const u = o.cuotaUva;
    return `En UVA: ${u.neto != null ? "hasta " + fmtNeto(u.neto) + " · " : ""}1ª cuota ${fmtCuota(u.valor)}`
      + `${u.plazo ? " a " + u.plazo + " meses" : ""} (se ajusta todos los meses por inflación)`;
  }

  function porMillonCaption(o) {
    if (!o || o.porMillon == null) return null;
    return "≈ " + fmtNeto(Math.round(o.porMillon)) + " de cuota por cada $ 1.000.000";
  }

  function clientName(caso) {
    if (caso && caso.nombre) return String(caso.nombre);
    if (typeof ZharoCasos !== "undefined" && ZharoCasos.clientLabel) {
      return String(ZharoCasos.clientLabel(caso || {})).replace(/\s*·\s*DNI.*$/, "").replace(/^Cliente\s+….*$/, "Cliente");
    }
    return "Cliente";
  }

  function vehicle(caso) {
    return (caso && (caso.vehiculo || caso.auto || (caso._raw && (caso._raw.vehiculo || caso._raw.auto)))) || "—";
  }

  function offerLines(o) {
    const lines = [`${o.nombre} · ${o.stateLabel}`];
    if (o.neto != null) lines.push("Neto " + fmtNeto(o.neto));
    const cap = cuotaCaption(o);
    if (cap) lines.push(cap);
    if (o.pdf_url && !/^drive:/.test(o.pdf_url)) lines.push("PDF: " + o.pdf_url);
    return lines;
  }

  function shareSummary(caso, opts) {
    const opt = opts || {};
    const lines = ["ZHARO — cotización", ""];
    lines.push("Agencia: " + ((caso && caso.agencia) || "—"));
    lines.push("Cliente: " + clientName(caso));
    lines.push("Vehículo: " + vehicle(caso));
    const plazo = requestedPlazo(caso);
    if (plazo) lines.push("Plazo pedido: " + plazo + " meses");
    lines.push("");
    const best = bestOption(caso);
    if (opt.channelId) {
      const o = best.offers.find((x) => x.id === opt.channelId);
      if (!o) return lines.concat("Sin oferta en este canal.").join("\n");
      lines.push("Oferta:");
      lines.push(...offerLines(o));
      return lines.join("\n");
    }
    if (!best.offers.length) {
      lines.push("Todavía no hay una oferta de los bancos.");
      return lines.join("\n");
    }
    if (best.same && best.mayorNeto) {
      lines.push("Mejor opción: " + best.mayorNeto.nombre + " — mayor capital y menor costo.");
      lines.push(...offerLines(best.mayorNeto));
    } else {
      if (best.mayorNeto) {
        lines.push("Mayor capital: " + best.mayorNeto.nombre);
        lines.push(...offerLines(best.mayorNeto));
      }
      if (best.menorCuota) {
        if (best.mayorNeto) lines.push("");
        lines.push("Menor costo: " + best.menorCuota.nombre);
        lines.push(...offerLines(best.menorCuota));
      }
    }
    return lines.join("\n");
  }

  function waUrl(text) {
    return "https://wa.me/?text=" + encodeURIComponent(text);
  }

  function pdfNombre(caso, o) {
    const ap = String(clientName(caso) || "").trim().split(/\s+/)[0] || "";
    const limpio = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
    return ["Propuesta_ZHARO", limpio(o.nombre), limpio(ap)].filter(Boolean).join("_") + ".pdf";
  }

  // Qué PDFs se comparten: el banco elegido, o la mejor opción (más plata y, si es otro banco, más barata).
  function shareTargets(caso, channelId) {
    const best = bestOption(caso);
    if (channelId) {
      const o = best.offers.find((x) => x.id === channelId);
      return o && o.pdf_url ? [o] : [];
    }
    const out = [];
    for (const o of [best.mayorNeto, best.menorCuota]) {
      if (o && o.pdf_url && !out.some((x) => x.id === o.id)) out.push(o);
    }
    return out;
  }

  // Precarga los PDFs para que al tocar "Compartir" salga al instante.
  function prefetch(caso) {
    if (typeof ZharoPdf === "undefined" || !ZharoPdf.archivo) return;
    const best = bestOption(caso);
    for (const o of best.offers) {
      if (o.pdf_url && /^drive:/.test(o.pdf_url)) ZharoPdf.archivo(o.pdf_url, pdfNombre(caso, o)).catch(() => {});
    }
  }

  async function share(caso, opts) {
    const opt = opts || {};
    const targets = shareTargets(caso, opt.channelId);
    // Se comparte el PDF (no el texto con todos los datos).
    if (targets.length && typeof ZharoPdf !== "undefined" && ZharoPdf.archivo) {
      let files = null;
      try {
        files = await Promise.all(targets.map((o) => ZharoPdf.archivo(o.pdf_url, pdfNombre(caso, o))));
      } catch (e) {
        alert(/unauthorized/.test(String(e && e.message)) ? "Tu sesión venció. Volvé a entrar." : "No se pudo traer el PDF. Probá de nuevo en un momento.");
        return "error";
      }
      if (typeof navigator !== "undefined" && navigator.canShare && navigator.canShare({ files })) {
        try {
          await navigator.share({ files, title: "Propuesta ZHARO" });
          return "share";
        } catch (err) {
          if (err && err.name === "AbortError") return "abort";
        }
      }
      // Sin "compartir archivos" (p. ej. compu): se descarga el PDF para adjuntarlo a mano.
      for (const f of files) {
        const u = URL.createObjectURL(f);
        const a = document.createElement("a");
        a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 60000);
      }
      alert("Se descargó el PDF. Adjuntalo en WhatsApp.");
      return "download";
    }
    alert(opt.channelId ? "Este banco todavía no tiene PDF." : "Todavía no hay un PDF para compartir.");
    return "none";
  }

  function wire(root, casoOrFn) {
    if (!root || root._zharoShareWired) return;
    root._zharoShareWired = true;
    root.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-share]");
      if (!btn || !root.contains(btn)) return;
      ev.preventDefault();
      ev.stopPropagation();
      const caso = typeof casoOrFn === "function" ? casoOrFn() : casoOrFn;
      if (!caso) return;
      const ch = btn.getAttribute("data-share");
      share(caso, { channelId: !ch || ch === "all" ? null : ch });
    });
  }

  function shareBtn(channelId, extraClass) {
    const id = channelId || "all";
    const lab = id === "all" ? "Compartir por WhatsApp" : "Compartir";
    return `<button type="button" class="share-btn ${extraClass || ""}" data-share="${esc(id)}">${lab}</button>`;
  }

  function cardHtml(caso, theme, opts) {
    opts = opts || {};
    const best = bestOption(caso);
    if (!best.offers.length) return "";
    const dotCls = (o) => (o.state === "pre_aprobado" ? "st-ok" : "st-review");
    const block = (title, o) => {
      if (!o) return "";
      const cap = cuotaCaption(o);
      const pm = porMillonCaption(o);
      const uv = uvaCaption(o);
      const pdf = o.pdf_url ? `<a class="best-link" href="${esc(o.pdf_url)}" target="_blank" rel="noopener">Ver PDF</a>` : "";
      return `<div class="best-block">
        <div class="best-block-h">${esc(title)}</div>
        <div class="best-bank"><span class="best-logo"><img src="img/canales/${esc(o.id)}.png?v=1" alt="${esc(o.nombre)}" onerror="this.parentNode.replaceWith(document.createTextNode(this.alt))"></span> <span class="q-st ${dotCls(o)}"><i></i>${esc(o.stateLabel)}</span></div>
        ${o.neto != null ? `<div class="best-neto">${esc(fmtNeto(o.neto))} <span>neto</span></div>` : ""}
        ${cap ? `<div class="best-cuota">${esc(cap)}</div>` : ""}
        ${pm ? `<div class="best-cuota best-pm">${esc(pm)}</div>` : ""}
        ${uv ? `<div class="best-cuota best-pm">${esc(uv)}</div>` : ""}
        ${pdf ? `<div class="best-actions">${pdf}</div>` : ""}
      </div>`;
    };
    let body;
    if (best.same && best.mayorNeto) {
      body = block("Mayor capital y menor costo", best.menorCuota);
    } else if (!best.menorCuota) {
      body = block("Mayor capital", best.mayorNeto);
    } else {
      body = block("Mayor capital", best.mayorNeto) + block("Menor costo", best.menorCuota);
    }
    const mostrados = new Set([best.mayorNeto && best.mayorNeto.id, best.menorCuota && best.menorCuota.id]);
    const techo = Math.max(0, ...best.offers.map((o) => o.neto || 0));
    const uvaExtra = best.offers.filter((o) => !mostrados.has(o.id) && o.cuotaUva && o.cuotaUva.neto > techo)
      .map((o) => `<div class="best-tip">${esc(o.nombre)} ${esc(uvaCaption(o).replace(/^En UVA: /, "en UVA: "))}</div>`).join("");
    const tip = sugerencia(caso, best);
    try { prefetch(caso); } catch (_) {}
    return `<div class="best-card ${theme || ""}">
      <div class="best-kicker">Mejor opción</div>
      ${body}
      ${uvaExtra}
      ${tip ? `<div class="best-tip">Sugerencia: ${esc(tip)}</div>` : ""}
      <div class="best-share">${shareBtn("all")}${(typeof ZharoPrefill !== "undefined" && !opts.hideOtroMonto) ? ` <a class="share-btn share-btn-mini" href="cargar.html" data-prefill="otro_monto">¿Otro monto?</a>` : ""}</div>
    </div>`;
  }


  function plazosOf(ch) {
    const out = [];
    const seen = new Set();
    const add = (plazo, cuota, tipo, neto) => {
      const p = num(plazo);
      const c = num(cuota);
      if (p == null || c == null) return;
      const key = String(p) + ":" + String(tipo || "");
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ plazo: p, primera_cuota: c, tipo: tipo || null, neto: num(neto) });
    };
    if (Array.isArray(ch && ch.options)) {
      for (const o of ch.options) {
        if (!o) continue;
        if (Array.isArray(o.plazos) && o.plazos.length) {
          for (const x of o.plazos) add(x && x.plazo, x && x.primera_cuota, o.tipo, (x && x.neto) ?? o.neto);
        } else {
          add(o.plazo, o.primera_cuota, o.tipo, o.neto);
        }
      }
    }
    return out.sort((a, b) => a.plazo - b.plazo || String(a.tipo||"").localeCompare(String(b.tipo||"")));
  }

  function plazosHtml(ch, chId) {
    const rows = plazosOf(ch);
    if (rows.length < 2) return "";
    const tipos = [...new Set(rows.map((r) => r.tipo || ""))];
    const blocks = (tipos.length > 1 ? tipos : [tipos[0] || ""]).map((tipo) => {
      const list = tipo ? rows.filter((r) => (r.tipo || "") === tipo) : rows;
      if (list.length < 2 && tipos.length > 1) return "";
      const opt = (ch.options || []).find((o) => o && (o.tipo || "") === tipo);
      // Galicia: a menos plazo, menos capital → cada plazo lleva su neto y se muestra al elegirlo.
      const netoVaria = new Set(list.map((r) => r.neto).filter((n) => n != null)).size > 1;
      let selIdx = list.findIndex((r) => opt && r.plazo === num(opt.plazo));
      if (selIdx < 0) selIdx = 0;
      const chips = list.map((r, i) =>
        `<button type="button" class="plazo-chip${i === selIdx ? " is-sel" : ""}" data-plazo-pick data-plazo="${r.plazo}" data-cuota="${r.primera_cuota}"${netoVaria && r.neto != null ? ` data-neto="${r.neto}"` : ""}>${r.plazo} m · ${esc(fmtCuota(r.primera_cuota))}</button>`
      ).join("");
      const netoOpt = opt && /l[ií]nea/i.test(tipo) ? num(opt.neto) : null;
      const lab = tipo ? `<div class="plazo-tipo">${esc(tipo)}${netoOpt != null ? " · neto " + esc(fmtNeto(netoOpt)) : ""}</div>` : "";
      const first = list[selIdx];
      const line = first
        ? `<div class="ch-opt-line" data-plazo-line>${lineaPlazo(first.plazo, first.primera_cuota, netoVaria ? first.neto : null)}</div>`
        : "";
      return `<div class="plazo-box" data-plazo-box>${lab}<div class="ch-opt-plazos plazo-chips">${chips}</div>${line}</div>`;
    }).join("");
    return blocks ? `<div class="plazo-switch" data-ch="${esc(chId || "")}">${blocks}</div>` : "";
  }

  function lineaPlazo(plazo, cuota, neto) {
    return `<b>${esc(plazo)} meses</b>` + (neto != null ? ` · neto <b>${esc(fmtNeto(neto))}</b>` : "")
      + ` · 1ª cuota (sin seguro) <b>${esc(fmtCuota(cuota))}</b>`;
  }

  // El "NETO AGENCIA" grande de la tarjeta acompaña al plazo elegido (Galicia: a menos plazo, menos capital).
  function actualizarNetoGrande(box, neto) {
    const card = box.closest(".ch, .cx-row, [data-ch-card]") || box.parentElement;
    if (!card) return;
    const lab = box.querySelector(".plazo-tipo");
    const tipo = lab ? lab.textContent.split("·")[0].trim().toLowerCase() : "";
    let target = null;
    const opts = [...card.querySelectorAll(".ch-opt")];
    if (opts.length && tipo) {
      const o = opts.find((x) => {
        const t = (x.querySelector(".ch-opt-tipo") || {}).textContent || "";
        return t.trim().toLowerCase().startsWith(tipo) || tipo.startsWith(t.trim().toLowerCase());
      });
      target = o ? o.querySelector(".ch-neto") : null;
    }
    if (!target && !opts.length) target = card.querySelector(".ch-neto");
    if (!target) return;
    const small = target.querySelector("small");
    target.innerHTML = (small ? small.outerHTML : "") + esc(fmtNeto(neto));
  }

  function wirePlazos(root) {
    if (!root || root._zharoPlazoWired) return;
    root._zharoPlazoWired = true;
    root.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-plazo-pick]");
      if (!b || !root.contains(b)) return;
      ev.preventDefault();
      const wrap = b.closest("[data-plazo-box]");
      if (!wrap) return;
      wrap.querySelectorAll("[data-plazo-pick]").forEach((x) => { if (x === b) x.classList.add("is-sel"); else x.classList.remove("is-sel"); });
      const line = wrap.querySelector("[data-plazo-line]");
      const plazo = b.getAttribute("data-plazo");
      const cuota = num(b.getAttribute("data-cuota"));
      const netoSel = num(b.getAttribute("data-neto"));
      if (line) line.innerHTML = lineaPlazo(plazo, cuota, netoSel);
      if (netoSel != null) actualizarNetoGrande(wrap, netoSel);
    });
  }

  // Tabla de plazos por producto (igual que en Mis consultas): un recuadro por Tasa fija / UVA / Línea.
  function tablasPlazos(ch, pedido, boton) {
    const filas = [];
    for (const op of ((ch && ch.options) || []).filter(Boolean)) {
      const tipo = esUva(op) ? "UVA" : (/l[ií]nea/i.test(op.tipo || "") ? String(op.tipo) : "Tasa fija");
      const lista = Array.isArray(op.plazos) && op.plazos.length ? op.plazos : [{ plazo: op.plazo, primera_cuota: op.primera_cuota }];
      for (const p of lista) {
        if (!p || !p.plazo) continue;
        filas.push({ plazo: Number(p.plazo), tipo, neto: num(p.neto) ?? num(op.neto) ?? num(ch.neto),
          cuota: num(p.primera_cuota), aprox: !!p.aprox });
      }
    }
    if (!filas.length) return "";
    filas.sort((a, b) => a.plazo - b.plazo);
    const tipos = [...new Set(filas.map((f) => f.tipo))].sort((a, b) => (/uva|plus/i.test(a) ? 1 : 0) - (/uva|plus/i.test(b) ? 1 : 0));
    const cab = `<tr><th>Plazo</th><th>Neto</th><th>1ª cuota</th><th></th></tr>`;
    const fila = (f) => {
      const es = pedido && f.plazo === Number(pedido);
      return `<tr${es ? ' class="is-pedido"' : ""}><td>${f.plazo} m${es ? ' <span class="cx-pl-chip">Pedido</span>' : ""}</td>
        <td>${f.neto != null ? esc(fmtNeto(f.neto)) : "—"}</td>
        <td>${f.cuota != null ? (f.aprox ? "≈ " : "") + esc(fmtCuota(f.cuota)) : "—"}</td>
        <td class="cx-pl-btn">${boton ? boton(f) : ""}</td></tr>`;
    };
    return `<div class="cx-pl-boxes">${tipos.map((t) => `<div class="cx-pl-box">
        <div class="cx-pl-box-h">${esc(t)}</div>
        <table class="cx-pl">${cab}${filas.filter((f) => f.tipo === t).map(fila).join("")}</table>
        ${/uva/i.test(t) ? `<p class="cx-pl-note">La cuota UVA se ajusta todos los meses por inflación.</p>` : ""}
      </div>`).join("")}</div>`;
  }

  return {
    tablasPlazos,
    offerList, bestOption, plazosOf, plazosHtml, wirePlazos, shareSummary, share, waUrl, wire, cardHtml, shareBtn,
    fmtNeto, fmtCuota, cuotaCaption, requestedPlazo, num, clientName, sugerencia, prefetch,
  };
})();
