/**
 * Sección "Pedidos del taller" del Inicio del admin: un renglón por pago
 * registrado en el taller (dinar-3dwax), con cliente, OT, valor, fecha y
 * medio de pago — para ver con qué medio pagó cada pedido. Mismo filtro de
 * período que Finanzas (ver rangoDePeriodo en /admin/js/finanzas.js).
 *
 * Depende de admin.js (formatearPrecioAdmin, escaparHtml, etiquetaMedioPago)
 * y finanzas.js (rangoDePeriodo, formatearFechaFinanzas).
 */
let solicitudPedidosTaller = 0;

function formatOT(id) {
  return `OT-${String(id).padStart(4, "0")}`;
}

function renderPedidosTaller(pedidos) {
  const cuerpo = document.getElementById("cuerpo-pedidos-taller");
  const vacio = document.getElementById("pedidos-taller-vacio");
  if (pedidos.length === 0) {
    cuerpo.innerHTML = "";
    vacio.classList.remove("oculto");
    return;
  }
  vacio.classList.add("oculto");
  cuerpo.innerHTML = pedidos
    .map(
      (p) => `
      <tr>
        <td>${escaparHtml(p.clienteNombre)}${p.origenCatalogo ? ' <span style="color:var(--gris); font-size:0.82em;">(catálogo)</span>' : ""}</td>
        <td>${formatOT(p.pedidoId)}</td>
        <td>${formatearPrecioAdmin(p.monto)}</td>
        <td>${new Date(p.fecha).toLocaleDateString("es-CO", { timeZone: "America/Bogota" })}</td>
        <td>${etiquetaMedioPago(p.medioPago)}</td>
      </tr>`
    )
    .join("");
}

async function cargarPedidosTaller(desde, hasta) {
  const mensaje = document.getElementById("pedidos-taller-mensaje");
  const idSolicitud = ++solicitudPedidosTaller;
  mensaje.textContent = "Cargando…";
  mensaje.className = "mensaje-admin";
  try {
    const r = await fetch(`/api/admin/pedidos-taller?desde=${desde}&hasta=${hasta}`);
    if (r.status === 401) {
      window.location.href = "/admin/login.html";
      return;
    }
    const datos = await r.json();
    if (idSolicitud !== solicitudPedidosTaller) return; // llegó tarde: ya se pidió otro rango
    if (!r.ok) throw new Error(datos.error || "No se pudo cargar");
    if (datos.error) {
      mensaje.textContent = datos.error;
      mensaje.className = "mensaje-admin error";
    } else {
      mensaje.textContent = "";
    }
    renderPedidosTaller(datos.pedidos || []);
  } catch (err) {
    if (idSolicitud !== solicitudPedidosTaller) return;
    mensaje.textContent = `No se pudieron cargar los pedidos del taller: ${err.message}`;
    mensaje.className = "mensaje-admin error";
  }
}

function iniciarPedidosTaller() {
  const filtro = document.getElementById("filtro-periodo-pedidos-taller");
  const cajaRango = document.getElementById("rango-pedidos-taller");
  const inputDesde = document.getElementById("pedidos-taller-desde");
  const inputHasta = document.getElementById("pedidos-taller-hasta");

  filtro.addEventListener("click", (e) => {
    const boton = e.target.closest("button[data-periodo]");
    if (!boton) return;
    filtro.querySelectorAll("button").forEach((b) => b.classList.toggle("activo", b === boton));
    const periodo = boton.getAttribute("data-periodo");
    if (periodo === "rango") {
      cajaRango.classList.remove("oculto");
      return;
    }
    cajaRango.classList.add("oculto");
    const { desde, hasta } = rangoDePeriodo(periodo);
    cargarPedidosTaller(desde, hasta);
  });

  document.getElementById("btn-aplicar-rango-pedidos-taller").addEventListener("click", () => {
    const mensaje = document.getElementById("pedidos-taller-mensaje");
    if (!inputDesde.value || !inputHasta.value || inputDesde.value > inputHasta.value) {
      mensaje.textContent = "Elige una fecha inicial y una final (la inicial antes que la final).";
      mensaje.className = "mensaje-admin error";
      return;
    }
    cargarPedidosTaller(inputDesde.value, inputHasta.value);
  });

  const { desde, hasta } = rangoDePeriodo("mes");
  cargarPedidosTaller(desde, hasta);
}
