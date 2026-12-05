/* PDFs privados: los links "drive:<caso>/<canal>" se piden al Apps Script con el login del comercial.
   El PDF nunca está en una dirección pública. */
(() => {
  // Devuelve el PDF como archivo (para compartirlo). Cache por caso/canal mientras la página está abierta.
  const cache = new Map();
  function obtenerArchivo(ref, nombre) {
    const key = String(ref);
    if (!cache.has(key)) {
      const p = (async () => {
        const m = key.match(/^drive:([A-Za-z0-9_.-]+)\/([a-z]+)$/);
        if (!m) throw new Error("ref");
        if (!ZharoConfig.token()) throw new Error("unauthorized");
        const j = await ZharoConfig.gasCall("pdf", { id: m[1], canal: m[2] });
        if (!j || !j.ok || !j.b64) throw new Error(j && j.error || "sin PDF");
        const bin = atob(j.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes;
      })();
      p.catch(() => cache.delete(key));      // si falla, se reintenta la próxima vez
      cache.set(key, p);
    }
    return cache.get(key).then((bytes) => new File([bytes], nombre || "Propuesta_ZHARO.pdf", { type: "application/pdf" }));
  }

  async function abrirPdf(ref, win) {
    const m = String(ref).match(/^drive:([A-Za-z0-9_.-]+)\/([a-z]+)$/);
    if (!m) return;
    if (!ZharoConfig.token()) { if (win) win.close(); alert("Tu sesión venció. Volvé a entrar."); return; }
    try {
      const j = await ZharoConfig.gasCall("pdf", { id: m[1], canal: m[2] });
      if (j && j.error === "rate_limited") throw new Error("rate_limited");
      if (!j || !j.ok || !j.b64) throw new Error(j && j.error || "sin PDF");
      const bin = atob(j.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], j.name || "Propuesta_ZHARO.pdf", { type: "application/pdf" });
      const blobUrl = URL.createObjectURL(file);
      if (win) win.location.href = blobUrl; else window.open(blobUrl, "_blank");
      setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);
    } catch (e) {
      if (win) win.close();
      const em = String(e && e.message);
      alert(/unauthorized/.test(em) ? "Tu sesión venció. Volvé a entrar."
        : /rate_limited/.test(em) ? "Abriste muchos PDF en poco tiempo. Esperá unos minutos." : "No se pudo abrir el PDF.");
    }
  }
  document.addEventListener("click", (ev) => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href^="drive:"]') : null;
    if (!a) return;
    ev.preventDefault();
    const win = window.open("", "_blank");          // se abre ya (si no, el navegador lo bloquea)
    abrirPdf(a.getAttribute("href"), win);
  });
  window.ZharoPdf = { abrir: abrirPdf, archivo: obtenerArchivo };
})();
