/**
 * Sección "Finanzas" del Inicio del admin: flujo de caja y rentabilidad de
 * un período, tal como los calcula el servidor (/api/admin/finanzas, ver
 * lib/finanzas.js). Aquí solo se elige el rango, se pintan las tarjetas y
 * las dos gráficas; no se recalcula nada en el navegador.
 *
 * Depende de admin.js (formatearPrecioAdmin, escaparHtml) y graficas.js
 * (obtenerInstancia, tooltipBase, EJE_TEXTO, LINEA_GRILLA, colores,
 * formatearDinero, echartsListo).
 */
let datosFinanzas = null;
let solicitudFinanzas = 0;

function hoyBogota() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
}

function sumarDias(iso, dias) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function rangoDePeriodo(periodo) {
  const hoy = hoyBogota();
  if (periodo === "hoy") return { desde: hoy, hasta: hoy };
  if (periodo === "semana") {
    const diaSemana = new Date(`${hoy}T00:00:00Z`).getUTCDay(); // 0 = domingo
    return { desde: sumarDias(hoy, -((diaSemana + 6) % 7)), hasta: hoy };
  }
  const inicioMes = `${hoy.slice(0, 7)}-01`;
  if (periodo === "mes") return { desde: inicioMes, hasta: hoy };
  if (periodo === "mes-anterior") {
    const finAnterior = sumarDias(inicioMes, -1);
    return { desde: `${finAnterior.slice(0, 7)}-01`, hasta: finAnterior };
  }
  return null;
}

function formatearFechaFinanzas(iso) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
}

function tarjetasFinanzas(elemento, tarjetas) {
  elemento.innerHTML = tarjetas
    .map(
      (t) => `
      <div class="tarjeta-stat ${t.alerta ? "icono-alerta" : ""}" ${t.titulo ? `title="${escaparHtml(t.titulo)}"` : ""}>
        <div class="tarjeta-stat-cabecera"><span class="icono-stat">${t.icono}</span></div>
        <div class="valor" ${t.color ? `style="color:${t.color};"` : ""}>${t.valor}</div>
        <div class="etiqueta">${t.etiqueta}</div>
        ${t.detalle ? `<div class="delta-stat" style="white-space:normal;">${t.detalle}</div>` : ""}
      </div>`
    )
    .join("");
}

function colorSigno(valor) {
  return valor < 0 ? COLOR_ROJO_GRAFICA : valor > 0 ? COLOR_VERDE_GRAFICA : "";
}

function renderAvisosFinanzas(d) {
  const avisos = [];
  if (d.errorTaller) {
    avisos.push(`⚠ ${escaparHtml(d.errorTaller)}: las ventas, la cera usada y los cobros del taller aparecen en $0. Lo del admin (materiales, colaboradores, gastos y pedidos del catálogo) sí está.`);
  }
  if (d.gastosPendientes?.cantidad) {
    avisos.push(`⚠ <a href="/admin/gastos.html">${d.gastosPendientes.cantidad} gasto${d.gastosPendientes.cantidad === 1 ? "" : "s"} pendiente${d.gastosPendientes.cantidad === 1 ? "" : "s"} de confirmar</a> (${formatearPrecioAdmin(d.gastosPendientes.monto)}): no cuentan en ningún indicador hasta completarlos.`);
  }
  if (d.gastosPendientes?.medioPorVerificar) {
    avisos.push(`⚠ <a href="/admin/gastos.html">${d.gastosPendientes.medioPorVerificar} gasto${d.gastosPendientes.medioPorVerificar === 1 ? "" : "s"} con medio de pago por verificar</a>.`);
  }
  if (d.pagosExcluidos?.length) {
    const total = d.pagosExcluidos.reduce((s, p) => s + p.monto, 0);
    avisos.push(`ℹ ${d.pagosExcluidos.length} pago${d.pagosExcluidos.length === 1 ? "" : "s"} registrado${d.pagosExcluidos.length === 1 ? "" : "s"} en el taller sobre órdenes del catálogo (${formatearPrecioAdmin(total)}) no se suma${d.pagosExcluidos.length === 1 ? "" : "n"}: ese dinero ya entró cuando se aprobó el pedido en el catálogo.`);
  }
  document.getElementById("finanzas-avisos").innerHTML = avisos
    .map((a) => `<p class="mensaje-admin" style="margin:0; color:var(--gris);">${a}</p>`)
    .join("");
}

function renderTarjetasFinanzas(d) {
  const f = d.flujo;
  const r = d.rentabilidad;
  // Sin el taller no hay ventas, cera usada ni cobros del taller: mostrar
  // "—" en lo que depende de eso, para no confundir "falta el dato" con
  // "se vendió $0".
  const conTaller = d.tallerDisponible;
  const SIN_TALLER = "Falta el taller: sin ventas ni cobros";
  const dinero = (v) => (conTaller ? formatearPrecioAdmin(v) : "—");
  tarjetasFinanzas(document.getElementById("grid-finanzas-flujo"), [
    { icono: "⬇️", valor: conTaller ? formatearPrecioAdmin(f.entradas) : "—", etiqueta: "Entradas", detalle: `Taller ${dinero(f.cobradoTaller)} · Catálogo ${formatearPrecioAdmin(f.cobradoCatalogo)} · Vitrina ${formatearPrecioAdmin(f.cobradoVitrina || 0)}${f.cobradoDisenos ? ` · Abonos de diseños ${formatearPrecioAdmin(f.cobradoDisenos)}` : ""}` },
    { icono: "⬆️", valor: formatearPrecioAdmin(f.salidas), etiqueta: "Salidas" },
    { icono: "🕯️", valor: formatearPrecioAdmin(f.comprasCera + f.comprasOtrosMateriales), etiqueta: "Compras de materiales", detalle: `Cera ${formatearPrecioAdmin(f.comprasCera)} · Otros ${formatearPrecioAdmin(f.comprasOtrosMateriales)}` },
    { icono: "👥", valor: formatearPrecioAdmin(f.pagosColaboradores), etiqueta: "Pagos a colaboradores" },
    { icono: "💸", valor: formatearPrecioAdmin(f.gastosPagados), etiqueta: "Gastos pagados" },
    { icono: "👤", valor: formatearPrecioAdmin(f.retirosDueno || 0), etiqueta: "Retiros del dueño", detalle: "Salen de caja; no son gasto del negocio" },
    conTaller
      ? { icono: "💰", valor: formatearDinero(f.neto), etiqueta: "Flujo neto", color: colorSigno(f.neto), alerta: f.neto < 0 }
      : { icono: "💰", valor: "—", etiqueta: "Flujo neto", detalle: SIN_TALLER },
  ]);
  // Entradas por medio de pago. Efectivo y transferencia siempre (son los
  // que pidió el dueño); los demás solo si hubo alguno en el rango.
  const pm = f.entradasPorMedio || {};
  const MEDIOS = [
    ["efectivo", "💵", "Efectivo", true],
    ["transferencia", "🏦", "Transferencia", true],
    ["consignacion", "🧾", "Consignación", false],
    ["tarjeta", "💳", "Tarjeta", false],
    ["sin_dato", "❔", "Sin medio registrado", false],
  ];
  const textoPagos = (n) => `${n.toLocaleString("es-CO")} pago${n === 1 ? "" : "s"}`;
  tarjetasFinanzas(
    document.getElementById("grid-finanzas-medios"),
    MEDIOS.filter(([clave, , , siempre]) => siempre || (pm[clave] && (pm[clave].monto || pm[clave].cantidad))).map(([clave, icono, etiqueta]) => {
      const m = pm[clave] || { cantidad: 0, monto: 0 };
      const detalle =
        clave === "sin_dato"
          ? "Cobros registrados antes de pedir el medio de pago"
          : clave === "transferencia" && f.cobradoCatalogo
            ? `${textoPagos(m.cantidad)} · incluye pedidos del catálogo`
            : textoPagos(m.cantidad);
      // Sin el taller solo se conocen los del catálogo (transferencias).
      const valor = !conTaller && clave !== "transferencia" ? "—" : formatearPrecioAdmin(m.monto);
      const detalleFinal = conTaller ? detalle : clave === "transferencia" ? `Solo catálogo (${textoPagos(m.cantidad)}): falta el taller` : SIN_TALLER;
      return { icono, valor, etiqueta, detalle: detalleFinal };
    }),
  );
  tarjetasFinanzas(document.getElementById("grid-finanzas-rentabilidad"), [
    { icono: "🧾", valor: dinero(r.ventas), etiqueta: "Ventas", detalle: conTaller ? "Órdenes impresas en el período (taller + catálogo)" : SIN_TALLER },
    { icono: "🏭", valor: conTaller ? formatearPrecioAdmin(r.costoProduccion) : formatearPrecioAdmin(r.otrosMateriales) + " + cera", etiqueta: "Costo de producción", detalle: `Cera usada ${dinero(r.costoCera)}${conTaller ? ` (${Math.round(r.ceraGramos).toLocaleString("es-CO")} g)` : ""} · Otros materiales ${formatearPrecioAdmin(r.otrosMateriales)}` },
    { icono: "📋", valor: formatearPrecioAdmin(r.gastosOperativos), etiqueta: "Gastos operativos", detalle: `Colaboradores ${formatearPrecioAdmin(r.pagosColaboradores)} · Gastos ${formatearPrecioAdmin(r.gastos)}` },
    conTaller
      ? { icono: "📈", valor: formatearDinero(r.utilidad), etiqueta: "Utilidad", color: colorSigno(r.utilidad), alerta: r.utilidad < 0 }
      : { icono: "📈", valor: "—", etiqueta: "Utilidad", detalle: SIN_TALLER },
    { icono: "％", valor: !conTaller || r.margen === null ? "—" : `${(r.margen * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })} %`, etiqueta: "Margen", detalle: !conTaller ? SIN_TALLER : r.margen === null ? "Sin ventas en el período" : "Utilidad ÷ ventas" },
  ]);
  // Vitrina aparte: para que el dueño vea cuánto vendió por este canal sin
  // tener que restar Taller y Catálogo de las Entradas.
  const porCategoriaVitrina = r.ventasVitrinaPorCategoria || [];
  const detalleVitrina = porCategoriaVitrina.length
    ? porCategoriaVitrina.map((c) => `${etiquetaCategoriaAdmin(c.categoria)} ${formatearPrecioAdmin(c.monto)}`).join(" · ")
    : "Sin ventas de vitrina en el período";
  tarjetasFinanzas(document.getElementById("grid-finanzas-vitrina"), [
    { icono: "🛍️", valor: formatearPrecioAdmin(r.ventasVitrina || 0), etiqueta: "Ventas de vitrina", detalle: detalleVitrina },
  ]);
}

/** Por día si el rango es corto; por mes si pasa de 62 días. */
function cubosFinanzas(dias) {
  if (dias.length <= 62) {
    return dias.map((d) => ({ ...d, etiqueta: new Date(`${d.fecha}T00:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short" }) }));
  }
  const porMes = new Map();
  for (const d of dias) {
    const clave = d.fecha.slice(0, 7);
    const c = porMes.get(clave) || { etiqueta: new Date(`${clave}-01T00:00:00`).toLocaleDateString("es-CO", { month: "short", year: "2-digit" }), entradas: 0, salidas: 0, flujoNeto: 0, ventas: 0, costoProduccion: 0, gastosOperativos: 0, utilidad: 0, ventasVitrina: 0 };
    for (const k of ["entradas", "salidas", "flujoNeto", "ventas", "costoProduccion", "gastosOperativos", "utilidad", "ventasVitrina"]) c[k] += d[k];
    porMes.set(clave, c);
  }
  return [...porMes.values()];
}

function opcionesGraficaFinanzas(cubos, barras, linea) {
  return {
    animationDuration: 400,
    grid: { left: 70, right: 16, top: 36, bottom: 28 },
    legend: { top: 0, textStyle: EJE_TEXTO, itemWidth: 12, itemHeight: 8 },
    tooltip: {
      ...tooltipBase(),
      trigger: "axis",
      valueFormatter: (v) => formatearDinero(v),
    },
    xAxis: { type: "category", data: cubos.map((c) => c.etiqueta), axisLabel: EJE_TEXTO, axisLine: LINEA_GRILLA, axisTick: { show: false } },
    yAxis: { type: "value", axisLabel: { ...EJE_TEXTO, formatter: (v) => formatearDinero(v) }, splitLine: LINEA_GRILLA },
    series: [
      ...barras.map((b) => ({ name: b.nombre, type: "bar", data: cubos.map((c) => c[b.campo]), itemStyle: { color: b.color, borderRadius: [3, 3, 0, 0] }, barMaxWidth: 18 })),
      ...(linea ? [{ name: linea.nombre, type: "line", data: cubos.map((c) => c[linea.campo]), itemStyle: { color: "#14120f" }, lineStyle: { width: 2 }, symbolSize: 5 }] : []),
    ],
  };
}

function dibujarGraficasFinanzas(d) {
  if (typeof echarts === "undefined") return;
  const cubos = cubosFinanzas(d.dias);
  const porMes = d.dias.length > 62;
  document.getElementById("subtitulo-finanzas-flujo").textContent = porMes ? "Entradas, salidas y neto por mes" : "Entradas, salidas y neto por día";
  document.getElementById("subtitulo-finanzas-utilidad").textContent = porMes ? "Ventas, costos y utilidad por mes" : "Ventas, costos y utilidad por día";
  document.getElementById("subtitulo-finanzas-vitrina").textContent = porMes ? "Ventas de vitrina por mes" : "Ventas de vitrina por día";

  obtenerInstancia("grafica-finanzas-flujo")?.setOption(
    opcionesGraficaFinanzas(
      cubos,
      [
        { nombre: "Entradas", campo: "entradas", color: COLOR_VERDE_GRAFICA },
        { nombre: "Salidas", campo: "salidas", color: COLOR_ROJO_GRAFICA },
      ],
      { nombre: "Flujo neto", campo: "flujoNeto" }
    ),
    true
  );
  obtenerInstancia("grafica-finanzas-utilidad")?.setOption(
    opcionesGraficaFinanzas(
      cubos,
      [
        { nombre: "Ventas", campo: "ventas", color: COLOR_ORO_GRAFICA },
        { nombre: "Costo de producción", campo: "costoProduccion", color: COLOR_GASTO_MATERIALES },
        { nombre: "Gastos operativos", campo: "gastosOperativos", color: COLOR_GASTO_COLABORADORES },
      ],
      { nombre: "Utilidad", campo: "utilidad" }
    ),
    true
  );
  obtenerInstancia("grafica-finanzas-vitrina")?.setOption(
    opcionesGraficaFinanzas(cubos, [{ nombre: "Ventas vitrina", campo: "ventasVitrina", color: COLOR_VITRINA_GRAFICA }]),
    true
  );
}

/** Barras horizontales (mayor arriba) para un desglose { etiqueta, monto }. */
function dibujarDesglose(idElemento, filas, color, vacio) {
  const chart = obtenerInstancia(idElemento);
  if (!chart) return;
  if (!filas.length) {
    chart.clear();
    chart.setOption({ title: { text: vacio, left: "center", top: "middle", textStyle: { ...EJE_TEXTO, fontSize: 13, fontWeight: "normal" } } }, true);
    return;
  }
  const orden = [...filas].reverse();
  chart.setOption(
    {
      animationDuration: 400,
      grid: { left: 10, right: 90, top: 10, bottom: 10, containLabel: true },
      tooltip: { ...tooltipBase(), trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => formatearPrecioAdmin(v) },
      xAxis: { type: "value", show: false },
      yAxis: { type: "category", data: orden.map((f) => f.etiqueta), axisLabel: { ...EJE_TEXTO, width: 150, overflow: "truncate" }, axisLine: LINEA_GRILLA, axisTick: { show: false } },
      series: [
        {
          type: "bar",
          data: orden.map((f) => f.monto),
          itemStyle: { color, borderRadius: [0, 4, 4, 0] },
          barMaxWidth: 18,
          label: { show: true, position: "right", ...EJE_TEXTO, formatter: (p) => formatearPrecioAdmin(p.value) },
        },
      ],
    },
    true
  );
}

function dibujarDesglosesFinanzas(d) {
  if (typeof echarts === "undefined") return;
  const r = d.rentabilidad;
  const t = r.gastosPorTipo || {};
  document.getElementById("subtitulo-finanzas-categorias").textContent =
    `Fijos ${formatearPrecioAdmin(t.fijo || 0)} · Caja menor ${formatearPrecioAdmin(t.caja_menor || 0)} · Otros ${formatearPrecioAdmin(t.otro || 0)}`;
  dibujarDesglose(
    "grafica-finanzas-categorias",
    (r.gastosPorCategoria || []).map((c) => ({ etiqueta: c.categoria, monto: c.monto })),
    COLOR_GASTO_MATERIALES,
    "Sin gastos en el período"
  );
  dibujarDesglose(
    "grafica-finanzas-colaboradores",
    (r.pagosPorColaborador || []).map((c) => ({ etiqueta: c.nombre, monto: c.monto })),
    COLOR_GASTO_COLABORADORES,
    "Sin pagos a colaboradores en el período"
  );
}

/**
 * Sección "Registros diseñadores" de Inicio (solo si la página la tiene),
 * con el mismo periodo de Finanzas. Si falla, no tumba el resto de Finanzas.
 */
async function cargarResumenDisenos(desde, hasta, idSolicitud) {
  const grid = document.getElementById("grid-finanzas-disenos");
  if (!grid) return;
  const mensaje = document.getElementById("finanzas-disenos-mensaje");
  try {
    const r = await fetch(`/api/admin/registros-diseno?resumen=1&desde=${desde}&hasta=${hasta}`);
    const d = await r.json();
    if (idSolicitud !== solicitudFinanzas) return;
    if (!r.ok) throw new Error(d.error || "No se pudo calcular");
    mensaje.textContent = d.conTaller ? "" : "⚠ No se pudo consultar el taller: los cobros de los diseños que ya están allá salen solo con lo registrado aquí, y su saldo no entra en «Por cobrar».";
    mensaje.className = d.conTaller ? "mensaje-admin" : "mensaje-admin error";
    mensaje.style.display = d.conTaller ? "none" : "";
    const n = (x, uno, varios) => `${x} ${x === 1 ? uno : varios}`;
    const medios = Object.entries(d.cobrado.porMedio)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([m, v]) => `${escaparHtml(etiquetaMedioPago(m))} ${formatearPrecioAdmin(v.total)}`)
      .join(" · ");
    const disenadores = d.pagadoDisenadores.porDisenador.map((x) => `${escaparHtml(x.nombre)} ${formatearPrecioAdmin(x.monto)}`).join(" · ");
    const p = d.pendientes;
    tarjetasFinanzas(grid, [
      { icono: "🎨", valor: String(d.registrados.n), etiqueta: "Diseños registrados", detalle: d.registrados.n ? `Valor al cliente ${formatearPrecioAdmin(d.registrados.valorCliente)} · a diseñadores ${formatearPrecioAdmin(d.registrados.valorDisenadores)}` : "Ninguno en el período" },
      { icono: "💵", valor: formatearPrecioAdmin(d.cobrado.total), etiqueta: "Cobrado a clientes", detalle: d.cobrado.n ? `${n(d.cobrado.n, "pago", "pagos")} · ${medios}` : "Sin pagos de clientes en el período" },
      { icono: "✏️", valor: formatearPrecioAdmin(d.pagadoDisenadores.total), etiqueta: "Pagado a diseñadores", detalle: d.pagadoDisenadores.n ? disenadores : "Sin pagos a diseñadores en el período" },
      { icono: "📈", valor: formatearDinero(d.ganancia.total), etiqueta: "Ganancia estimada", color: colorSigno(d.ganancia.total), detalle: d.registrados.n ? `De los diseños registrados: precio al cliente − cera − diseñador${d.ganancia.sinCera ? ` (${n(d.ganancia.sinCera, "aún sin enviar, sin cera", "aún sin enviar, sin cera")})` : ""}` : "Ninguno en el período" },
      { icono: "⏳", valor: formatearPrecioAdmin(p.porCobrarClientes), etiqueta: "Por cobrar a clientes (hoy)", color: p.porCobrarClientes > 0 ? "#b00020" : "", detalle: `Debe a diseñadores ${formatearPrecioAdmin(p.saldoDisenadores)} · ${n(p.enDiseno, "en diseño", "en diseño")} · ${n(p.entregadosPorEnviar, "entregado por enviar", "entregados por enviar")}` },
    ]);
  } catch (err) {
    if (idSolicitud !== solicitudFinanzas) return;
    grid.innerHTML = "";
    mensaje.style.display = "";
    mensaje.textContent = `No se pudo calcular el resumen de diseños: ${err.message}`;
    mensaje.className = "mensaje-admin error";
  }
}

async function cargarFinanzas(desde, hasta) {
  const mensaje = document.getElementById("finanzas-mensaje");
  const idSolicitud = ++solicitudFinanzas;
  mensaje.textContent = "Calculando…";
  mensaje.className = "mensaje-admin";
  document.getElementById("finanzas-rango-texto").textContent =
    desde === hasta ? `· ${formatearFechaFinanzas(desde)}` : `· ${formatearFechaFinanzas(desde)} a ${formatearFechaFinanzas(hasta)}`;
  try {
    const r = await fetch(`/api/admin/finanzas?desde=${desde}&hasta=${hasta}`);
    if (r.status === 401) {
      window.location.href = "/admin/login.html";
      return;
    }
    const datos = await r.json();
    if (idSolicitud !== solicitudFinanzas) return; // llegó tarde: ya se pidió otro rango
    if (!r.ok) throw new Error(datos.error || "No se pudo calcular");
    datosFinanzas = datos;
    mensaje.textContent = "";
    renderAvisosFinanzas(datos);
    renderTarjetasFinanzas(datos);
    cargarResumenDisenos(desde, hasta, idSolicitud);
    document.getElementById("contenedor-graficas-finanzas").style.display = "";
    echartsListo.then(() => {
      dibujarGraficasFinanzas(datos);
      dibujarDesglosesFinanzas(datos);
    });
  } catch (err) {
    if (idSolicitud !== solicitudFinanzas) return;
    mensaje.textContent = `No se pudieron calcular las finanzas: ${err.message}`;
    mensaje.className = "mensaje-admin error";
  }
}

function iniciarFinanzas() {
  const filtro = document.getElementById("filtro-periodo-finanzas");
  const cajaRango = document.getElementById("rango-finanzas");
  const inputDesde = document.getElementById("finanzas-desde");
  const inputHasta = document.getElementById("finanzas-hasta");

  filtro.addEventListener("click", (e) => {
    const boton = e.target.closest("button[data-periodo]");
    if (!boton) return;
    filtro.querySelectorAll("button").forEach((b) => b.classList.toggle("activo", b === boton));
    const periodo = boton.getAttribute("data-periodo");
    if (periodo === "rango") {
      cajaRango.classList.remove("oculto");
      if (!inputDesde.value && datosFinanzas) {
        inputDesde.value = datosFinanzas.desde;
        inputHasta.value = datosFinanzas.hasta;
      }
      return;
    }
    cajaRango.classList.add("oculto");
    const { desde, hasta } = rangoDePeriodo(periodo);
    cargarFinanzas(desde, hasta);
  });

  document.getElementById("btn-aplicar-rango").addEventListener("click", () => {
    const mensaje = document.getElementById("finanzas-mensaje");
    if (!inputDesde.value || !inputHasta.value || inputDesde.value > inputHasta.value) {
      mensaje.textContent = "Elige una fecha inicial y una final (la inicial antes que la final).";
      mensaje.className = "mensaje-admin error";
      return;
    }
    cargarFinanzas(inputDesde.value, inputHasta.value);
  });

  // El informe tiene su propio rango de fechas, independiente del período
  // que se esté viendo en pantalla (el contador puede pedir un mes pasado,
  // un día puntual o varios meses, sin tener que cambiar lo que se ve arriba).
  const exportarDesde = document.getElementById("exportar-desde");
  const exportarHasta = document.getElementById("exportar-hasta");
  const exportarMensaje = document.getElementById("exportar-mensaje");
  const inicioMes = rangoDePeriodo("mes");
  exportarDesde.value = inicioMes.desde;
  exportarHasta.value = inicioMes.hasta;

  // Descarga directa: es un GET autenticado por cookie, el navegador la
  // maneja como cualquier descarga de archivo (Content-Disposition).
  document.getElementById("btn-exportar-contador").addEventListener("click", () => {
    if (!exportarDesde.value || !exportarHasta.value || exportarDesde.value > exportarHasta.value) {
      exportarMensaje.textContent = "Elige una fecha inicial y una final (la inicial antes que la final).";
      exportarMensaje.classList.remove("oculto");
      return;
    }
    exportarMensaje.classList.add("oculto");
    window.location.href = `/api/admin/informe-contador?desde=${exportarDesde.value}&hasta=${exportarHasta.value}`;
  });

  const { desde, hasta } = rangoDePeriodo("mes");
  cargarFinanzas(desde, hasta);
}
