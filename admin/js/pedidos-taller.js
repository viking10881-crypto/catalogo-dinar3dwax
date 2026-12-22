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
// Todas las filas del rango cargado; el filtro de medio solo cambia cuáles
// se muestran en la tabla (las tarjetas siempre suman el rango completo).
let pagosTallerCargados = [];
let medioFiltroTaller = "todos";

/** "efectivo", "transferencia" u "otros" (consignación, tarjeta, sin dato). */
function grupoMedio(medio) {
  return medio === "efectivo" || medio === "transferencia" ? medio : "otros";
}

function formatOT(id) {
  return `OT-${String(id).padStart(4, "0")}`;
}

function renderTarjetasMediosTaller(pagos) {
  const suma = { efectivo: { monto: 0, cantidad: 0 }, transferencia: { monto: 0, cantidad: 0 }, otros: { monto: 0, cantidad: 0 } };
  for (const p of pagos) {
    const g = suma[grupoMedio(p.medioPago)];
    g.monto += Number(p.monto) || 0;
    g.cantidad += 1;
  }
  const textoPagos = (n) => `${n.toLocaleString("es-CO")} pago${n === 1 ? "" : "s"}`;
  const tarjetas = [
    { icono: "💵", valor: formatearPrecioAdmin(suma.efectivo.monto), etiqueta: "Efectivo", detalle: textoPagos(suma.efectivo.cantidad) },
    { icono: "🏦", valor: formatearPrecioAdmin(suma.transferencia.monto), etiqueta: "Transferencias", detalle: textoPagos(suma.transferencia.cantidad) },
  ];
  // Solo si hay: consignación, tarjeta o pagos viejos sin medio registrado.
  if (suma.otros.cantidad > 0) {
    tarjetas.push({ icono: "❔", valor: formatearPrecioAdmin(suma.otros.monto), etiqueta: "Otros medios", detalle: `${textoPagos(suma.otros.cantidad)} · consignación, tarjeta o sin dato` });
  }
  tarjetasFinanzas(document.getElementById("grid-pedidos-taller-medios"), tarjetas);
}

/** Pinta la tabla con el filtro de medio actual sobre lo ya cargado. */
function aplicarFiltroMedioTaller() {
  const filas = medioFiltroTaller === "todos" ? pagosTallerCargados : pagosTallerCargados.filter((p) => grupoMedio(p.medioPago) === medioFiltroTaller);
  const total = filas.reduce((s, p) => s + (Number(p.monto) || 0), 0);
  document.getElementById("pedidos-taller-conteo").textContent =
    pagosTallerCargados.length === 0 ? "" : `${filas.length.toLocaleString("es-CO")} pago${filas.length === 1 ? "" : "s"} · ${formatearPrecioAdmin(total)}`;
  document.getElementById("pedidos-taller-vacio").textContent =
    medioFiltroTaller === "todos" || pagosTallerCargados.length === 0
      ? "No hay pagos del taller en este rango."
      : "No hay pagos con este medio en el rango elegido.";
  renderPedidosTaller(filas);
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
    pagosTallerCargados = datos.pedidos || [];
    renderTarjetasMediosTaller(pagosTallerCargados);
    aplicarFiltroMedioTaller();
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

  document.getElementById("filtro-medio-pedidos-taller").addEventListener("click", (e) => {
    const boton = e.target.closest("button[data-medio]");
    if (!boton) return;
    e.currentTarget.querySelectorAll("button").forEach((b) => b.classList.toggle("activo", b === boton));
    medioFiltroTaller = boton.getAttribute("data-medio");
    aplicarFiltroMedioTaller();
  });

  const { desde, hasta } = rangoDePeriodo("mes");
  cargarPedidosTaller(desde, hasta);
}
