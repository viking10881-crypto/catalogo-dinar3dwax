/**
 * Menú lateral compartido por las páginas del panel (excepto login.html).
 * Para agregar una sección nueva del panel más adelante, solo hay que sumar
 * una entrada aquí y crear su página — el resto del layout no cambia.
 */
const SECCIONES_ADMIN = [
  { id: "inicio", etiqueta: "🏠 Inicio", href: "/admin/index.html" },
  { id: "productos", etiqueta: "💍 Productos", href: "/admin/productos.html" },
  { id: "pedidos", etiqueta: "🧾 Pedidos", href: "/admin/pedidos.html" },
  { id: "pedidos-taller", etiqueta: "📋 Pedidos del taller", href: "/admin/pedidos-taller.html" },
  { id: "solicitudes", etiqueta: "✏️ Solicitudes", href: "/admin/solicitudes.html" },
  // "Taller" no es un link fijo: cada clic pide un acceso firmado de un
  // solo uso (ver api/admin/[seccion].js → acceso-taller) para entrar
  // directo a dinar-3dwax sin volver a escribir su contraseña.
  { id: "taller", etiqueta: "🏭 Taller", href: "#", accesoDinamico: "acceso-taller" },
  { id: "colaboradores", etiqueta: "🧑‍🤝‍🧑 Colaboradores", href: "/admin/colaboradores.html" },
  { id: "registros-disenos", etiqueta: "🎨 Registros diseñadores", href: "/admin/registros-disenos.html" },
  { id: "materiales", etiqueta: "🧱 Materiales", href: "/admin/materiales.html" },
  { id: "pagos", etiqueta: "💵 Pagos", href: "/admin/pagos.html" },
  { id: "gastos", etiqueta: "💸 Gastos", href: "/admin/gastos.html" },
  { id: "ventas-vitrina", etiqueta: "🛍️ Ventas vitrina", href: "/admin/ventas-vitrina.html" },
  { id: "configuracion", etiqueta: "⚙️ Configuración", href: "/admin/configuracion.html" },
];

function renderAdminSidebar(seccionActiva) {
  const nav = document.getElementById("admin-sidebar-nav");
  if (!nav) return;
  nav.innerHTML = SECCIONES_ADMIN.map(
    (s) =>
      `<a href="${s.href}" class="${s.id === seccionActiva ? "activo" : ""}"${
        s.accesoDinamico ? ` data-acceso-dinamico="${s.accesoDinamico}"` : ""
      }>${s.etiqueta}</a>`
  ).join("");

  marcarSolicitudesNuevas(nav);
  marcarEntregasPendientes(nav);

  nav.querySelectorAll("[data-acceso-dinamico]").forEach((enlace) => {
    enlace.addEventListener("click", async (e) => {
      e.preventDefault();
      const textoOriginal = enlace.textContent;
      enlace.textContent = "Abriendo...";
      try {
        const r = await fetch(`/api/admin/${enlace.getAttribute("data-acceso-dinamico")}`);
        if (r.status === 401) {
          window.location.href = "/admin/login.html";
          return;
        }
        const datos = await r.json();
        if (!r.ok) throw new Error(datos.error || "No se pudo abrir");
        window.location.href = datos.url;
      } catch (err) {
        alert("No se pudo abrir el taller. Intenta de nuevo.");
        enlace.textContent = textoOriginal;
      }
    });
  });
}

/**
 * Contador de solicitudes de diseño en estado "nueva" junto a su entrada del
 * menú, para que se noten desde cualquier sección del panel. Si falla (sin
 * sesión, sin red) simplemente no se muestra.
 */
async function marcarSolicitudesNuevas(nav) {
  const enlace = nav.querySelector('a[href="/admin/solicitudes.html"]');
  if (!enlace) return;
  try {
    // Solo el conteo (COUNT en la base), no la lista completa de solicitudes.
    const r = await fetch("/api/admin/solicitudes?resumen=nuevas");
    if (!r.ok) return;
    const { nuevas } = await r.json();
    if (nuevas > 0) {
      enlace.insertAdjacentHTML("beforeend", ` <span class="contador-sidebar" title="Solicitudes nuevas">${nuevas}</span>`);
    }
  } catch (err) {
    // No es crítico: el menú funciona igual sin el contador.
  }
}

/* ===== Avisos de entrega al cliente (Registros diseñadores) ===== */

let _entregasPromesa = null;

/**
 * Registros con entrega al cliente vencida, de hoy o de los próximos días
 * (ver entregasPendientes en lib/registrosDiseno.js). Una sola petición por
 * página aunque la usen el menú y la página. null si falla.
 */
function obtenerEntregasPendientes() {
  if (!_entregasPromesa) {
    _entregasPromesa = fetch("/api/admin/registros-diseno?entregas=1")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return _entregasPromesa;
}

/** Contador junto a "Registros diseñadores": rojo si hay vencidas o de hoy. */
async function marcarEntregasPendientes(nav) {
  const enlace = nav.querySelector('a[href="/admin/registros-disenos.html"]');
  if (!enlace) return;
  const datos = await obtenerEntregasPendientes();
  if (!datos || !datos.entregas.length) return;
  const urgentes = datos.entregas.filter((e) => e.dias <= 0).length;
  enlace.insertAdjacentHTML(
    "beforeend",
    ` <span class="contador-sidebar${urgentes ? "" : " contador-sidebar-aviso"}" title="Entregas al cliente vencidas, de hoy o próximas">${datos.entregas.length}</span>`
  );
}

function textoDiasEntrega(dias) {
  if (dias < -1) return `Vencida hace ${-dias} días`;
  if (dias === -1) return "Vencida ayer";
  if (dias === 0) return "Hoy";
  if (dias === 1) return "Mañana";
  return `En ${dias} días`;
}

function claseDiasEntrega(dias) {
  return dias < 0 ? "entrega-vencida" : dias === 0 ? "entrega-hoy" : "entrega-proxima";
}

/** Recuadro de avisos; vacío si no hay entregas pendientes cerca. */
function avisoEntregasHTML(datos) {
  if (!datos || !datos.entregas.length) return "";
  const fecha = (f) => new Date(f + "T00:00:00").toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" });
  const filas = datos.entregas
    .map((e) => {
      const donde = e.otId
        ? `OT-${String(e.otId).padStart(4, "0")}${e.estadoOt === "empacado" ? " · empacado" : ""}`
        : "aún no se envía al taller";
      return `<li class="${claseDiasEntrega(e.dias)}">
        <span class="entrega-cuando">${textoDiasEntrega(e.dias)}</span>
        <span class="entrega-fecha">${fecha(e.fechaEntrega)}</span>
        <span><strong>${escaparHtml(e.cliente)}</strong> · ${escaparHtml(e.diseno)} <span class="entrega-donde">(${donde})</span></span>
      </li>`;
    })
    .join("");
  const vencidas = datos.entregas.filter((e) => e.dias < 0).length;
  const deHoy = datos.entregas.filter((e) => e.dias === 0).length;
  const partes = [];
  if (vencidas) partes.push(`${vencidas} vencida${vencidas === 1 ? "" : "s"}`);
  if (deHoy) partes.push(`${deHoy} para hoy`);
  const proximas = datos.entregas.length - vencidas - deHoy;
  if (proximas) partes.push(`${proximas} próxima${proximas === 1 ? "" : "s"}`);
  return `<div class="aviso-entregas${vencidas || deHoy ? " aviso-entregas-urgente" : ""}">
    <p class="aviso-entregas-titulo">⏰ Entregas al cliente: ${partes.join(", ")}
      <a href="/admin/registros-disenos.html">ver registros</a></p>
    <ul>${filas}</ul>
    <p class="aviso-entregas-pie">Deja de avisar cuando el OT se marca <strong>Entregado</strong> en el tablero del taller.${
      datos.conTaller ? "" : " ⚠ El taller no respondió: puede haber alguna que ya se entregó."
    }</p>
  </div>`;
}

/** Pinta el recuadro en el elemento con ese id (Inicio). */
async function renderAvisoEntregas(idContenedor) {
  const contenedor = document.getElementById(idContenedor);
  if (!contenedor) return;
  contenedor.innerHTML = avisoEntregasHTML(await obtenerEntregasPendientes());
}
