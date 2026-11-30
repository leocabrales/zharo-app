/* Agencias del comercial: las mismas del admin de ZARO ("Ingresar operación"), con su código.
   Si el comercial tiene lista, el campo Agencia pasa a ser una lista con buscador (no se escribe a mano).
   Si todavía no tiene lista, el campo queda como texto libre. */
const ZharoAgencias = (() => {
  let lista = [];          // [[codigo, nombre], ...]
  let elegido = null;      // [codigo, nombre]

  function token() {
    try {
      const u = (typeof ZharoAuth !== "undefined" && ZharoAuth.currentUser) ? ZharoAuth.currentUser() : null;
      if (!u || !u.id_token) return "";
      if (u.exp && (Number(u.exp) * 1000) < Date.now() + 15000) return "";
      return u.id_token;
    } catch { return ""; }
  }

  async function cargar() {
    const t = token();
    if (!t || typeof ZharoConfig === "undefined" || !ZharoConfig.gasExecUrl) return [];
    try {
      const exec = await ZharoConfig.gasExecUrl(false);
      if (!exec) return [];
      const u = new URL(exec);
      u.searchParams.set("action", "agencias");
      u.searchParams.set("id_token", t);
      u.searchParams.set("t", String(Date.now()));
      const r = await fetch(u.toString(), { cache: "no-store", mode: "cors", credentials: "omit", redirect: "follow" });
      if (!r.ok) return [];
      const d = await r.json();
      return (d && d.ok && Array.isArray(d.agencias)) ? d.agencias : [];
    } catch { return []; }
  }

  const fold = (s) => String(s || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  function buscar(nombre) {
    const f = fold(nombre).trim();
    return lista.find((a) => fold(a[1]).trim() === f) || null;
  }

  function montar(input, msg) {
    const box = document.createElement("div");
    box.className = "combo";
    input.parentNode.insertBefore(box, input);
    box.appendChild(input);
    input.classList.add("combo-in");
    input.placeholder = "Elegí o buscá la agencia";
    const ul = document.createElement("ul");
    ul.className = "combo-list hidden";
    ul.setAttribute("role", "listbox");
    box.appendChild(ul);

    const pintar = () => {
      const words = fold(input.value).split(/\s+/).filter(Boolean);
      const vis = (elegido && input.value === elegido[1]) ? lista
        : lista.filter((a) => words.every((w) => fold(a[1]).includes(w)));
      ul.innerHTML = vis.length
        ? vis.slice(0, 200).map((a) => `<li role="option" data-c="${a[0]}"${elegido && elegido[0] === a[0] ? ' class="active"' : ""}>${a[1].replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]))}</li>`).join("")
        : `<li class="combo-empty">No está en tus agencias</li>`;
      ul.classList.remove("hidden");
    };
    input.addEventListener("focus", pintar);
    input.addEventListener("input", () => { elegido = buscar(input.value); pintar(); });
    ul.addEventListener("mousedown", (e) => {
      const li = e.target.closest("li[data-c]");
      if (!li) return;
      e.preventDefault();
      elegido = lista.find((a) => a[0] === li.dataset.c) || null;
      if (elegido) input.value = elegido[1];
      input.classList.remove("err");
      if (msg) msg.textContent = "";
      ul.classList.add("hidden");
      input.blur();
    });
    input.addEventListener("blur", () => setTimeout(() => ul.classList.add("hidden"), 150));
  }

  async function init(inputId, msgId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    lista = await cargar();
    if (!lista.length) return;
    montar(input, document.getElementById(msgId));
    if (input.value) elegido = buscar(input.value);   // recotizar / prellenado
  }

  // null = campo libre (sin lista). {ok:false} = hay lista y no eligió una de ella.
  function valor() {
    if (!lista.length) return null;
    const input = document.getElementById("agencia");
    const hit = elegido && input && input.value === elegido[1] ? elegido : buscar(input && input.value);
    return hit ? { ok: true, codigo: hit[0], nombre: hit[1] } : { ok: false };
  }

  return { init, valor };
})();
