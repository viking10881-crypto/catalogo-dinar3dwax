/**
 * Registros diseñadores (/admin/registros-disenos.html). Cada fila es un
 * diseño encargado a un diseñador; al hacer clic se despliega con los pagos
 * al diseñador (abonos / pago total), el formulario para registrar otro y
 * las acciones (editar, marcar entregado, enviar al taller, eliminar).
 * Datos: /api/admin/registros-diseno (ver api/admin/[seccion].js).
 */

const ETIQUETA_ESTADO = { en_diseno: "En diseño", entregado: "Entregado por el diseñador", en_taller: "En el taller" };
const ETIQUETA_TIPO_PAGO = { abono: "Abono", pago_total: "Pago total" };
const ETIQUETA_TIPO_PAGO_CLIENTE = { adelanto: "Adelanto", abono: "Abono", pago_completo: "Pago total" };
const ETIQUETA_MEDIO = { efectivo: "Efectivo", transferencia: "Transferencia", consignacion: "Consignación", tarjeta: "Tarjeta", sin_dato: "Sin dato" };
let errorTaller = null;
// id de registro → días que faltan para la entrega (solo los que tienen aviso).
let diasEntrega = new Map();

let registros = [];
let colaboradores = [];
let opcionesTaller = null; // { servicios, metales } del taller, se piden al primer "Enviar al taller"
const abiertos = new Set(); // ids desplegados (se conservan al recargar)
let stlSubido = { url: "", nombre: "" };
let fotoSubida = "";

const hoy = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const pesos = (n) => formatearPrecioAdmin(Number(n) || 0);
const numeroOT = (id) => `OT-${String(id).padStart(4, "0")}`;

function fechaCorta(f) {
  if (!f) return "Sin fecha";
  return new Date(String(f).slice(0, 10) + "T00:00:00").toLocaleDateString("es-CO", { dateStyle: "medium" });
}

async function pedirJSON(url, opciones = {}) {
  const r = await fetch(url, {
    ...opciones,
    headers: opciones.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (r.status === 401) {
    window.location.href = "/admin/login.html";
    throw new Error("Sesión vencida");
  }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos.error || "No se pudo completar la operación");
  return datos;
}

/* ===================== Carga y resumen ===================== */

async function cargarTodo() {
  const mensaje = document.getElementById("mensaje-registros");
  try {
    const [lista, trabajadores] = await Promise.all([
      pedirJSON("/api/admin/registros-diseno"),
      pedirJSON("/api/admin/trabajadores"),
    ]);
    registros = lista.registros;
    errorTaller = lista.errorTaller;
    diasEntrega = new Map(lista.entregas.map((e) => [e.id, e.dias]));
    document.getElementById("aviso-entregas").innerHTML = avisoEntregasHTML({ entregas: lista.entregas, conTaller: !errorTaller });
    colaboradores = trabajadores;
    mensaje.textContent = errorTaller
      ? `⚠ No se pudo consultar el taller (${errorTaller}): los pagos del cliente de los diseños que ya están allá no se muestran ahora.`
      : "";
    mensaje.className = errorTaller ? "mensaje-admin error" : "mensaje-admin";
    renderFiltroDisenador();
    renderResumen();
    renderTabla();
  } catch (err) {
    mensaje.textContent = `No se pudieron cargar los registros: ${err.message}`;
    mensaje.className = "mensaje-admin error";
  }
}

/**
 * Cobro al cliente de un registro. Antes de ir al taller: contra el precio
 * al cliente, con los pagos guardados aquí. Ya en el taller: el pedido
 * de allá (precio al cliente, todo incluido) con todos sus pagos. null = está en
 * el taller pero el taller no respondió.
 */
function cobroCliente(r) {
  if (r.otId) {
    const c = r.cobroTaller;
    if (!c) return null;
    return {
      enTaller: true,
      precio: c.precioTotal,
      precioCera: c.precioCera,
      precioDiseno: c.precioDiseno,
      pagado: c.pagado,
      saldo: c.saldo,
      pagos: c.pagos.map((p) => ({ id: p.id, fecha: p.fecha, monto: p.monto, tipo: p.tipo, medioPago: p.medioPago, local: false })),
    };
  }
  const pagado = r.pagadoCliente;
  return {
    enTaller: false,
    precio: r.precioCliente,
    pagado,
    saldo: Math.max(r.precioCliente - pagado, 0),
    pagos: r.pagosCliente.map((p) => ({ ...p, local: true })),
  };
}

function renderResumen() {
  const valor = registros.reduce((s, r) => s + r.valorDiseno, 0);
  const pagado = registros.reduce((s, r) => s + r.pagado, 0);
  const saldo = registros.reduce((s, r) => s + r.saldo, 0);
  const conSaldo = registros.filter((r) => r.saldo > 0).length;
  const cobros = registros.map(cobroCliente).filter(Boolean);
  const cobradoClientes = cobros.reduce((s, c) => s + c.pagado, 0);
  const porCobrarClientes = cobros.reduce((s, c) => s + c.saldo, 0);
  const cuenta = (estado) => registros.filter((r) => r.estado === estado).length;
  const n = (x, singular, plural) => `${x} ${x === 1 ? singular : plural}`;
  tarjetasFinanzas(document.getElementById("grid-resumen-registros"), [
    { icono: "🎨", valor: pesos(valor), etiqueta: "Valor de los diseños", detalle: n(registros.length, "registro", "registros") },
    { icono: "💵", valor: pesos(pagado), etiqueta: "Pagado a diseñadores", detalle: "Abonos y pagos totales" },
    { icono: "⏳", valor: pesos(saldo), etiqueta: "Saldo por pagar", detalle: `${n(conSaldo, "diseño", "diseños")} con saldo`, color: saldo > 0 ? "#b00020" : "" },
    { icono: "🧾", valor: pesos(cobradoClientes), etiqueta: "Cobrado a clientes", detalle: "Adelantos, abonos y pagos" },
    { icono: "📥", valor: pesos(porCobrarClientes), etiqueta: "Por cobrar a clientes", detalle: "Precio al cliente, todo incluido", color: porCobrarClientes > 0 ? "#b00020" : "" },
    { icono: "✏️", valor: String(cuenta("en_diseno")), etiqueta: "En diseño" },
    { icono: "📦", valor: String(cuenta("entregado")), etiqueta: "Entregados, por enviar al taller" },
    { icono: "🏭", valor: String(cuenta("en_taller")), etiqueta: "En el taller" },
  ]);
}

/* ===================== Filtros y tabla ===================== */

function renderFiltroDisenador() {
  const select = document.getElementById("filtro-disenador-registros");
  const actual = select.value;
  const ids = [...new Set(registros.map((r) => r.trabajadorId).filter(Boolean))];
  const nombres = ids
    .map((id) => ({ id, nombre: registros.find((r) => r.trabajadorId === id).trabajadorNombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  select.innerHTML =
    `<option value="">Todos los diseñadores</option>` +
    (registros.some((r) => !r.trabajadorId) ? `<option value="sin">Sin asignar</option>` : "") +
    nombres.map((d) => `<option value="${d.id}">${escaparHtml(d.nombre)}</option>`).join("");
  select.value = [...select.options].some((o) => o.value === actual) ? actual : "";
}

function registrosFiltrados() {
  const q = document.getElementById("buscar-registros").value.trim().toLowerCase();
  const disenador = document.getElementById("filtro-disenador-registros").value;
  const estado = document.getElementById("filtro-estado-registros").value;
  const saldo = document.getElementById("filtro-saldo-registros").value;
  return registros.filter((r) => {
    if (q && ![r.cliente, r.diseno, r.descripcion, r.trabajadorNombre || ""].some((t) => t.toLowerCase().includes(q))) return false;
    if (disenador === "sin" && r.trabajadorId) return false;
    if (disenador && disenador !== "sin" && r.trabajadorId !== Number(disenador)) return false;
    if (estado && r.estado !== estado) return false;
    if (saldo === "con-saldo" && !(r.saldo > 0)) return false;
    if (saldo === "pagado" && !(r.saldo === 0 && r.valorDiseno > 0)) return false;
    return true;
  });
}

function filaRegistroHTML(r) {
  const abierto = abiertos.has(r.id);
  const estado = r.otBorradaEnTaller
    ? `${numeroOT(r.otId)} borrado en el taller`
    : r.estado === "en_taller" && r.otId
      ? `En el taller · ${numeroOT(r.otId)}`
      : ETIQUETA_ESTADO[r.estado];
  return `
    <tr class="fila-registro ${abierto ? "abierta" : ""}" data-id="${r.id}" title="Clic para ${abierto ? "ocultar" : "ver"} los pagos">
      <td><span class="flecha-registro">▸</span></td>
      <td>${fechaCorta(r.fecha)}</td>
      <td>${celdaEntrega(r)}</td>
      <td>${escaparHtml(r.cliente)}</td>
      <td>${r.trabajadorNombre ? escaparHtml(r.trabajadorNombre) : '<span style="color:var(--gris);">Sin asignar</span>'}</td>
      <td><strong>${escaparHtml(r.diseno)}</strong></td>
      <td style="max-width:260px; white-space:normal; font-size:0.85rem;">${escaparHtml(r.descripcion)}</td>
      <td>${pesos(r.valorDiseno)}</td>
      <td>${pesos(r.pagado)}<div style="font-size:0.75rem; color:var(--gris);">${r.pagos.length} pago${r.pagos.length === 1 ? "" : "s"}</div></td>
      <td class="${r.saldo > 0 ? "saldo-pendiente" : "saldo-cero"}">${pesos(r.saldo)}</td>
      <td>${celdaCobroCliente(r)}</td>
      <td><span class="estado-registro estado-${r.otBorradaEnTaller ? "ot_borrada" : r.estado}">${escaparHtml(estado)}</span></td>
    </tr>
    ${abierto ? `<tr class="detalle-registro" data-id="${r.id}"><td colspan="12">${detalleRegistroHTML(r)}</td></tr>` : ""}
  `;
}

function celdaEntrega(r) {
  const fecha = r.fechaEntregaVigente;
  if (!fecha) return '<span style="color:var(--gris);">—</span>';
  if (r.cobroTaller && r.cobroTaller.estado === "entregado") {
    return `${fechaCorta(fecha)}<div class="celda-entrega-nota">✔ Entregado</div>`;
  }
  if (!diasEntrega.has(r.id)) return fechaCorta(fecha);
  const dias = diasEntrega.get(r.id);
  return `<span class="celda-entrega ${claseDiasEntrega(dias)}">${fechaCorta(fecha)}</span><div class="celda-entrega-nota">${textoDiasEntrega(dias)}</div>`;
}

function celdaCobroCliente(r) {
  if (r.otBorradaEnTaller) return '<span style="color:var(--gris);">—</span>';
  const c = cobroCliente(r);
  if (!c) return '<span style="color:var(--gris);">—</span>';
  if (!c.precio && !c.pagado) return '<span style="color:var(--gris);">Sin precio</span>';
  return `${pesos(c.pagado)}<div style="font-size:0.75rem;" class="${c.saldo > 0 ? "saldo-pendiente" : "saldo-cero"}">${c.saldo > 0 ? `debe ${pesos(c.saldo)}` : "al día"}</div>`;
}

function pagosClienteHTML(r) {
  if (r.otBorradaEnTaller) {
    return `<h3>Pagos del cliente</h3><p class="mensaje-admin error">El pedido ${numeroOT(r.otId)} ya no existe en el taller (lo borraron en Ventas diseños), y con él sus pagos. Si era una prueba, puedes eliminar este registro con el botón de abajo.</p>`;
  }
  const c = cobroCliente(r);
  if (!c) {
    return `<h3>Pagos del cliente</h3><p class="mensaje-admin error">No se pudo consultar el taller. Recarga la página en un momento.</p>`;
  }
  const filas = c.pagos.length
    ? c.pagos
        .map(
          (p) => `
        <tr>
          <td>${fechaCorta(p.local ? p.fecha : new Date(p.fecha).toLocaleDateString("sv-SE", { timeZone: "America/Bogota" }))}</td>
          <td>${ETIQUETA_TIPO_PAGO_CLIENTE[p.tipo] || escaparHtml(p.tipo)}</td>
          <td>${ETIQUETA_MEDIO[p.medioPago] || escaparHtml(p.medioPago)}</td>
          <td>${pesos(p.monto)}</td>
          <td style="text-align:right;">${
            p.local
              ? `<button type="button" class="btn-eliminar-pago-cliente" data-pago="${p.id}" style="background:none; border:0; color:#b00020; cursor:pointer; font-size:0.8rem;">Eliminar</button>`
              : ""
          }</td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="5" style="color:var(--gris);">El cliente todavía no ha hecho pagos.</td></tr>`;
  const explicacion = c.enTaller
    ? `Pedido ${numeroOT(r.otId)} en el taller: total ${pesos(c.precio)} todo incluido${c.precioCera != null ? ` (cera ${pesos(c.precioCera)} + diseño ${pesos(c.precioDiseno)})` : ""}. Los pagos se guardan en ese pedido y salen en su cuenta de cobro; para corregir uno, hazlo en el taller.`
    : `Antes de enviarlo al taller. Precio al cliente, todo incluido: ${pesos(c.precio)}. Al enviarlo, estos pagos pasan al pedido del taller y a su cuenta de cobro.`;
  return `
    <h3>Pagos del cliente · ${escaparHtml(r.cliente)}</h3>
    <p style="font-size:0.8rem; color:var(--gris); margin:0 0 8px;">${explicacion}</p>
    <div class="bloques">
      <div>
        <table class="tabla-pagos-registro">
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Medio</th><th>Monto</th><th></th></tr></thead>
          <tbody>${filas}</tbody>
          <tfoot><tr><td colspan="3" style="text-align:right;"><strong>Pagado / total</strong></td><td colspan="2"><strong>${pesos(c.pagado)}</strong> de ${pesos(c.precio)} · <span class="${c.saldo > 0 ? "saldo-pendiente" : "saldo-cero"}">${c.saldo > 0 ? `debe ${pesos(c.saldo)}` : "al día"}</span></td></tr></tfoot>
        </table>
      </div>
      <div>
        ${c.enTaller && c.saldo <= 0 ? `<p class="mensaje-admin" style="color:#1e7a3a;">✔ El cliente pagó completo el pedido del taller.</p>` : `
        <form class="form-pago-cliente form-en-linea" data-id="${r.id}">
          <div>
            <label>Tipo</label>
            <select name="tipo">
              <option value="adelanto">Adelanto</option>
              <option value="abono">Abono</option>
              ${c.saldo > 0 ? `<option value="pago_completo">Pago total (${pesos(c.saldo)})</option>` : ""}
            </select>
          </div>
          <div>
            <label>Medio de pago</label>
            <select name="medioPago">
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="consignacion">Consignación</option>
              <option value="tarjeta">Tarjeta</option>
            </select>
          </div>
          <div>
            <label>Monto</label>
            <input type="number" name="monto" min="1" step="1" required>
          </div>
          <div>
            <label>Fecha</label>
            <input type="date" name="fecha" value="${hoy()}" required>
          </div>
          <div style="grid-column:1 / -1; display:flex; gap:10px; align-items:center;">
            <button type="submit" class="btn btn-dorado">Registrar pago del cliente</button>
            <span class="mensaje-admin mensaje-pago-cliente"></span>
          </div>
        </form>`}
      </div>
    </div>`;
}

function detalleRegistroHTML(r) {
  const filasPagos = r.pagos.length
    ? r.pagos
        .map(
          (p) => `
        <tr>
          <td>${fechaCorta(p.fecha)}</td>
          <td>${ETIQUETA_TIPO_PAGO[p.tipoPago] || "—"}</td>
          <td>${escaparHtml(p.metodoPago)}</td>
          <td>${pesos(p.monto)}</td>
          <td style="text-align:right;">
            <a href="/admin/comprobante-pago.html?id=${p.id}" target="_blank" rel="noopener" style="font-size:0.8rem;">Comprobante</a>
            <button type="button" class="btn-eliminar-pago-registro" data-pago="${p.id}" style="background:none; border:0; color:#b00020; cursor:pointer; font-size:0.8rem;">Eliminar</button>
          </td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="5" style="color:var(--gris);">Todavía no se le ha pagado nada al diseñador por este diseño.</td></tr>`;

  const puedePagar = r.trabajadorId && r.saldo > 0;
  const formPago = !r.trabajadorId
    ? `<p class="mensaje-admin">Asigna el diseñador (botón Editar) para poder registrarle pagos.</p>`
    : r.saldo <= 0
      ? `<p class="mensaje-admin" style="color:#1e7a3a;">✔ Diseño pagado completo al diseñador.</p>`
      : `
      <form class="form-pago-registro form-en-linea" data-id="${r.id}">
        <div>
          <label>Pago</label>
          <select name="tipoPago">
            <option value="abono">Abono</option>
            <option value="pago_total">Pago total (${pesos(r.saldo)})</option>
          </select>
        </div>
        <div>
          <label>Método de pago</label>
          <select name="metodoPago">
            <option value="Transferencia">Transferencia</option>
            <option value="Efectivo">Efectivo</option>
          </select>
        </div>
        <div>
          <label>Monto</label>
          <input type="number" name="monto" min="1" max="${r.saldo}" step="1" required>
        </div>
        <div>
          <label>Fecha</label>
          <input type="date" name="fecha" value="${hoy()}" required>
        </div>
        <div style="grid-column:1 / -1; display:flex; gap:10px; align-items:center;">
          <button type="submit" class="btn btn-dorado">Registrar pago</button>
          <span class="mensaje-admin mensaje-pago-registro"></span>
        </div>
      </form>`;

  const acciones = [];
  acciones.push(`<button type="button" class="btn btn-borde" data-accion="editar" data-id="${r.id}">✎ Editar</button>`);
  if (r.estado === "en_diseno") acciones.push(`<button type="button" class="btn btn-borde" data-accion="entregado" data-id="${r.id}">📦 Marcar entregado por el diseñador</button>`);
  if (r.estado === "entregado") acciones.push(`<button type="button" class="btn btn-borde" data-accion="en_diseno" data-id="${r.id}">↩ Volver a "En diseño"</button>`);
  if (r.estado !== "en_taller") acciones.push(`<button type="button" class="btn btn-dorado" data-accion="mostrar-envio" data-id="${r.id}">🏭 Enviar al taller</button>`);
  const sePuedeBorrar = r.otBorradaEnTaller ? r.pagosCliente.every((p) => p.tallerPagoId) : !r.otId && r.pagosCliente.length === 0;
  if (sePuedeBorrar && r.pagos.length === 0) acciones.push(`<button type="button" class="btn btn-borde" data-accion="eliminar" data-id="${r.id}" style="color:#b00020; border-color:#b00020;">Eliminar registro</button>`);

  const archivos = [
    r.archivoStlUrl ? `<a href="${escaparHtml(r.archivoStlUrl)}" target="_blank" rel="noopener">📐 ${escaparHtml(r.archivoStlNombre || "Archivo STL")}</a>` : "📐 Sin archivo STL",
    r.imagenUrl ? `<a href="${escaparHtml(r.imagenUrl)}" target="_blank" rel="noopener">🖼 Foto de la prenda</a>` : "",
  ].filter(Boolean).join(" · ");

  return `
    <div class="bloques">
      <div>
        <h3>Pagos al diseñador${r.trabajadorNombre ? ` · ${escaparHtml(r.trabajadorNombre)}` : ""}</h3>
        <table class="tabla-pagos-registro">
          <thead><tr><th>Fecha</th><th>Pago</th><th>Método</th><th>Monto</th><th></th></tr></thead>
          <tbody>${filasPagos}</tbody>
          <tfoot><tr><td colspan="3" style="text-align:right;"><strong>Pagado / valor</strong></td><td colspan="2"><strong>${pesos(r.pagado)}</strong> de ${pesos(r.valorDiseno)}</td></tr></tfoot>
        </table>
      </div>
      <div>
        <h3>Registrar pago al diseñador</h3>
        ${puedePagar || !r.trabajadorId || r.saldo <= 0 ? formPago : ""}
      </div>
    </div>
    <div style="margin-top:18px; padding-top:14px; border-top:1px dashed #e0d3b0;">${pagosClienteHTML(r)}</div>
    <div style="margin-top:12px; font-size:0.85rem; color:var(--gris);">
      ${archivos} · Precio al cliente: <strong>${pesos(r.precioCliente)}</strong>${r.clienteTelefono ? ` · Tel. ${escaparHtml(r.clienteTelefono)}` : ""}${r.notas ? `<br>📝 ${escaparHtml(r.notas)}` : ""}
      ${r.otId ? `<br>🏭 Enviado al taller como <strong>${numeroOT(r.otId)}</strong> (pestaña Ventas diseños)${r.enviadoTallerEn ? ` el ${fechaCorta(r.enviadoTallerEn)}` : ""}.` : ""}
    </div>
    <div class="acciones-registro">${acciones.join("")}</div>
    <div class="contenedor-envio" data-id="${r.id}"></div>
    <p class="mensaje-admin mensaje-acciones-registro"></p>
  `;
}

function renderTabla() {
  const filas = registrosFiltrados();
  const cuerpo = document.getElementById("cuerpo-registros");
  const total = filas.reduce((s, r) => s + r.valorDiseno, 0);
  document.getElementById("conteo-registros").textContent = registros.length
    ? `${filas.length} registro${filas.length === 1 ? "" : "s"} · ${pesos(total)}`
    : "";
  cuerpo.innerHTML = filas.length
    ? filas.map(filaRegistroHTML).join("")
    : `<tr><td colspan="12" class="tabla-vacia">${registros.length ? "Ningún registro coincide con el filtro." : "Todavía no hay registros. Usa “+ Nuevo registro”."}</td></tr>`;
}

/* ===================== Formulario de registro ===================== */

function renderSelectDisenador(seleccionado) {
  // Solo colaboradores activos con rol Diseñador; si el registro tiene uno
  // que ya no lo es (oculto o con otro rol), se mantiene en la lista.
  const lista = colaboradores.filter((c) => (c.rol === "Diseñador" && c.activo) || c.id === seleccionado);
  document.getElementById("registro-disenador").innerHTML =
    `<option value="">Sin asignar</option>` +
    lista
      .sort((a, b) => a.nombre.localeCompare(b.nombre))
      .map((c) => `<option value="${c.id}">${escaparHtml(c.nombre)}${c.activo ? "" : " (oculto)"}</option>`)
      .join("");
  document.getElementById("registro-disenador").value = seleccionado ? String(seleccionado) : "";
}

function mostrarFormulario(r) {
  const form = document.getElementById("form-registro");
  form.classList.remove("oculto");
  document.getElementById("titulo-form-registro").textContent = r ? `Editar registro · ${r.diseno}` : "Nuevo registro";
  document.getElementById("mensaje-form-registro").textContent = "";
  document.getElementById("registro-id").value = r ? r.id : "";
  document.getElementById("registro-fecha").value = r ? r.fecha : hoy();
  document.getElementById("registro-fecha-entrega").value = r && r.fechaEntrega ? r.fechaEntrega : "";
  // Ya en el taller, la fecha que vale es la del OT (se cambia allá).
  document.getElementById("info-fecha-entrega").textContent =
    r && r.estado === "en_taller" ? "Ya está en el taller: cámbiala también en el OT." : "";
  renderSelectDisenador(r ? r.trabajadorId : null);
  // Con pagos ya hechos no se cambia de diseñador (quedarían a nombre de otro).
  document.getElementById("registro-disenador").disabled = !!(r && r.pagos.length);
  document.getElementById("registro-cliente").value = r ? r.cliente : "";
  document.getElementById("registro-telefono").value = r ? r.clienteTelefono : "";
  document.getElementById("registro-diseno").value = r ? r.diseno : "";
  document.getElementById("registro-descripcion").value = r ? r.descripcion : "";
  document.getElementById("registro-valor").value = r ? r.valorDiseno : "";
  document.getElementById("registro-precio-cliente").value = r && r.precioCliente ? r.precioCliente : "";
  document.getElementById("registro-notas").value = r ? r.notas : "";
  stlSubido = { url: r ? r.archivoStlUrl : "", nombre: r ? r.archivoStlNombre : "" };
  fotoSubida = r ? r.imagenUrl : "";
  document.getElementById("registro-stl").value = "";
  document.getElementById("registro-foto").value = "";
  document.getElementById("info-stl").textContent = stlSubido.url ? `Actual: ${stlSubido.nombre || "archivo STL"}` : "";
  document.getElementById("info-foto").textContent = fotoSubida ? "Ya tiene foto (elige otra para reemplazarla)" : "";
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function ocultarFormulario() {
  document.getElementById("form-registro").classList.add("oculto");
}

async function subirDirectoABlob(pathname, archivo, contexto) {
  const { upload } = await import("https://esm.sh/@vercel/blob@2.8.0/client");
  const blob = await upload(pathname, archivo, {
    access: "public",
    handleUploadUrl: "/api/admin/upload-token",
    clientPayload: JSON.stringify({ contexto }),
  });
  return blob.url;
}

const sufijo = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

document.getElementById("registro-stl").addEventListener("change", async (e) => {
  const archivo = e.target.files?.[0];
  const info = document.getElementById("info-stl");
  info.className = "mensaje-admin";
  if (!archivo) return;
  if (!/\.stl$/i.test(archivo.name)) {
    info.textContent = "El archivo debe tener extensión .stl";
    info.className = "mensaje-admin error";
    return;
  }
  if (archivo.size > 200 * 1024 * 1024) {
    info.textContent = "El archivo supera 200 MB.";
    info.className = "mensaje-admin error";
    return;
  }
  info.textContent = "Subiendo STL…";
  try {
    const url = await subirDirectoABlob(`disenos/stl/${sufijo()}.stl`, archivo, "stl");
    stlSubido = { url, nombre: archivo.name };
    info.textContent = `Listo: ${archivo.name}`;
  } catch (err) {
    info.textContent = "No se pudo subir el STL.";
    info.className = "mensaje-admin error";
  }
});

document.getElementById("registro-foto").addEventListener("change", async (e) => {
  const archivo = e.target.files?.[0];
  const info = document.getElementById("info-foto");
  info.className = "mensaje-admin";
  if (!archivo) return;
  const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[archivo.type];
  if (!extension) {
    info.textContent = "La foto debe ser JPG, PNG o WEBP.";
    info.className = "mensaje-admin error";
    return;
  }
  if (archivo.size > 20 * 1024 * 1024) {
    info.textContent = "La foto supera 20 MB.";
    info.className = "mensaje-admin error";
    return;
  }
  info.textContent = "Subiendo foto…";
  try {
    fotoSubida = await subirDirectoABlob(`disenos/fotos/${sufijo()}.${extension}`, archivo, "imagen");
    info.textContent = "Foto lista.";
  } catch (err) {
    info.textContent = "No se pudo subir la foto.";
    info.className = "mensaje-admin error";
  }
});

document.getElementById("btn-nuevo-registro").addEventListener("click", () => mostrarFormulario(null));
document.getElementById("btn-cancelar-registro").addEventListener("click", ocultarFormulario);

document.getElementById("form-registro").addEventListener("submit", async (e) => {
  e.preventDefault();
  const mensaje = document.getElementById("mensaje-form-registro");
  const id = document.getElementById("registro-id").value;
  const datos = {
    fecha: document.getElementById("registro-fecha").value,
    fechaEntrega: document.getElementById("registro-fecha-entrega").value,
    trabajadorId: document.getElementById("registro-disenador").value || null,
    cliente: document.getElementById("registro-cliente").value.trim(),
    clienteTelefono: document.getElementById("registro-telefono").value.trim(),
    diseno: document.getElementById("registro-diseno").value.trim(),
    descripcion: document.getElementById("registro-descripcion").value.trim(),
    valorDiseno: document.getElementById("registro-valor").value,
    precioCliente: document.getElementById("registro-precio-cliente").value,
    archivoStlUrl: stlSubido.url,
    archivoStlNombre: stlSubido.nombre,
    imagenUrl: fotoSubida,
    notas: document.getElementById("registro-notas").value.trim(),
  };
  try {
    const r = await pedirJSON(id ? `/api/admin/registros-diseno?id=${id}` : "/api/admin/registros-diseno", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(datos),
    });
    ocultarFormulario();
    abiertos.add(id ? Number(id) : r.id);
    await cargarTodo();
  } catch (err) {
    mensaje.textContent = err.message;
    mensaje.className = "mensaje-admin error";
  }
});

/* ===================== Envío al taller ===================== */

function precioServicioEstimado(servicio, peso) {
  // Misma fórmula que calcularPrecioPedido del taller, sin el descuento del
  // cliente (lo aplica el taller): es solo una referencia.
  if (!servicio || !(peso > 0)) return null;
  const tarifa = Number(servicio.tarifaPorGramo) || 0;
  const minimo = servicio.montoMinimo == null ? null : Number(servicio.montoMinimo);
  const umbral = servicio.pesoMinimo == null ? null : Number(servicio.pesoMinimo);
  if (umbral != null && minimo != null && peso <= umbral) return Math.round(minimo);
  return Math.round(Math.max(peso * tarifa, minimo ?? 0));
}

async function mostrarFormularioEnvio(r, contenedor) {
  contenedor.innerHTML = `<p class="mensaje-admin">Cargando servicios y metales del taller…</p>`;
  try {
    if (!opcionesTaller) opcionesTaller = await pedirJSON("/api/admin/registros-diseno?opciones=taller");
  } catch (err) {
    contenedor.innerHTML = `<p class="mensaje-admin error">${escaparHtml(err.message)}</p>`;
    return;
  }
  // Por defecto, uno que sí tenga tarifa por gramo (en el taller algunos
  // servicios están en $0 y su precio se pone a mano allá).
  const conTarifa = opcionesTaller.servicios.filter((s) => Number(s.tarifaPorGramo) > 0);
  const servicioPorDefecto = conTarifa.find((s) => /impresi/i.test(s.nombre)) || conTarifa[0] || opcionesTaller.servicios[0];
  const metalPorDefecto = opcionesTaller.metales.find((m) => /18k/i.test(m.nombre) && /amarill/i.test(m.nombre)) || opcionesTaller.metales[0];
  contenedor.innerHTML = `
    <form class="form-envio-taller formulario-datos" data-id="${r.id}" style="margin-top:14px; max-width:620px; padding:14px; border:1px solid #e8dcc0; border-radius:10px;">
      <h3 style="margin-top:0;">Enviar al taller · ${escaparHtml(r.diseno)}</h3>
      <p style="font-size:0.8rem; color:var(--gris); margin:0 0 10px;">
        Se crea un pedido para <strong>${escaparHtml(r.cliente)}</strong> en la pestaña <strong>Ventas diseños</strong> del taller, con su cuenta de cobro.
        El pedido queda por <strong>${pesos(r.precioCliente)}</strong>, el precio al cliente con todo incluido: de ahí sale la cera (servicio × peso, con el descuento del cliente) y lo demás queda como diseño.
        ${r.archivoStlUrl ? "Se envía el archivo STL." : "⚠ Este registro no tiene archivo STL: el taller lo tendrá que subir."}
        ${r.fechaEntrega ? `La entrega al cliente (${fechaCorta(r.fechaEntrega)}) queda como fecha de entrega del pedido y sale en su cuenta de cobro.` : "Sin fecha de entrega al cliente (si la pones antes de enviar, sale en la cuenta de cobro)."}
        ${r.pagadoCliente > 0 ? `Los ${pesos(r.pagadoCliente)} que ya pagó el cliente pasan al pedido como pagos.` : ""}
      </p>
      <div class="form-en-linea">
        <div>
          <label>Servicio</label>
          <select name="servicioId">${opcionesTaller.servicios.map((s) => `<option value="${s.id}" ${s.id === servicioPorDefecto?.id ? "selected" : ""}>${escaparHtml(s.nombre)}</option>`).join("")}</select>
        </div>
        <div>
          <label>Metal</label>
          <select name="metalId">${opcionesTaller.metales.map((m) => `<option value="${m.id}" ${m.id === metalPorDefecto?.id ? "selected" : ""}>${escaparHtml(m.nombre)}</option>`).join("")}</select>
        </div>
        <div>
          <label>Peso de cera (g)</label>
          <input type="number" name="pesoCera" min="0.01" step="0.01" required>
        </div>
        <div>
          <label>Notas para el taller</label>
          <input type="text" name="notas" placeholder="Opcional">
        </div>
      </div>
      <p class="estimado-envio" style="font-size:0.85rem; margin:10px 0 0;"></p>
      <div style="display:flex; gap:10px; margin-top:12px;">
        <button type="submit" class="btn btn-dorado">Crear pedido en el taller</button>
        <button type="button" class="btn btn-borde" data-accion="cancelar-envio">Cancelar</button>
      </div>
      <p class="mensaje-admin mensaje-envio"></p>
    </form>`;
  const form = contenedor.querySelector("form");
  const actualizarEstimado = () => {
    const servicio = opcionesTaller.servicios.find((s) => s.id === Number(form.servicioId.value));
    const estimado = precioServicioEstimado(servicio, Number(form.pesoCera.value));
    const sinTarifa = servicio && !(Number(servicio.tarifaPorGramo) > 0) && !(Number(servicio.montoMinimo) > 0);
    const total = r.precioCliente;
    const ceraPasaElTotal = !sinTarifa && estimado != null && estimado > total;
    form.querySelector('button[type="submit"]').disabled = ceraPasaElTotal;
    form.querySelector(".estimado-envio").innerHTML = sinTarifa
      ? `⚠ <strong>${escaparHtml(servicio.nombre)}</strong> no tiene tarifa en el taller: la cera queda en $0 y todo el total (${pesos(total)}) queda como diseño. Se puede ajustar después en el taller.`
      : estimado == null
        ? "Escribe el peso de cera para ver cómo se reparte el total."
        : ceraPasaElTotal
          ? `<span style="color:#b00020;">⚠ La cera (${pesos(estimado)}) cuesta más que el precio al cliente (${pesos(total)}). Corrige el precio al cliente o el peso.</span>`
          : `Total <strong>${pesos(total)}</strong> = cera ${pesos(estimado)} + diseño ${pesos(total - estimado)} <span style="color:var(--gris);">(aproximado: si el cliente tiene descuento, la cera baja y el diseño sube)</span>`;
  };
  form.addEventListener("input", actualizarEstimado);
  actualizarEstimado();
  form.pesoCera.focus();
}

/* ===================== Clics y envíos en la tabla ===================== */

document.getElementById("cuerpo-registros").addEventListener("click", async (e) => {
  const fila = e.target.closest("tr.fila-registro");
  if (fila) {
    const id = Number(fila.dataset.id);
    if (abiertos.has(id)) abiertos.delete(id);
    else abiertos.add(id);
    renderTabla();
    return;
  }

  const detalle = e.target.closest("tr.detalle-registro");
  if (!detalle) return;
  const r = registros.find((x) => x.id === Number(detalle.dataset.id));
  if (!r) return;
  const mensaje = detalle.querySelector(".mensaje-acciones-registro");
  const mostrarError = (err) => {
    mensaje.textContent = err.message;
    mensaje.className = "mensaje-admin mensaje-acciones-registro error";
  };

  const eliminarPago = e.target.closest(".btn-eliminar-pago-registro");
  if (eliminarPago) {
    if (!confirm("¿Eliminar este pago al diseñador? También se quita de Pagos y de Finanzas.")) return;
    try {
      await pedirJSON(`/api/admin/pagos?id=${eliminarPago.dataset.pago}`, { method: "DELETE" });
      await cargarTodo();
    } catch (err) {
      mostrarError(err);
    }
    return;
  }

  const eliminarPagoCliente = e.target.closest(".btn-eliminar-pago-cliente");
  if (eliminarPagoCliente) {
    if (!confirm("¿Eliminar este pago del cliente? También se quita de Finanzas.")) return;
    try {
      await pedirJSON(`/api/admin/registros-diseno?id=${r.id}&accion=eliminar-pago-cliente`, {
        method: "POST",
        body: JSON.stringify({ pagoId: Number(eliminarPagoCliente.dataset.pago) }),
      });
      await cargarTodo();
    } catch (err) {
      mostrarError(err);
    }
    return;
  }

  const boton = e.target.closest("[data-accion]");
  if (!boton) return;
  const accion = boton.dataset.accion;
  try {
    if (accion === "editar") mostrarFormulario(r);
    else if (accion === "entregado" || accion === "en_diseno") {
      await pedirJSON(`/api/admin/registros-diseno?id=${r.id}&accion=estado`, { method: "POST", body: JSON.stringify({ estado: accion }) });
      await cargarTodo();
    } else if (accion === "mostrar-envio") {
      await mostrarFormularioEnvio(r, detalle.querySelector(".contenedor-envio"));
    } else if (accion === "cancelar-envio") {
      detalle.querySelector(".contenedor-envio").innerHTML = "";
    } else if (accion === "eliminar") {
      if (!confirm(`¿Eliminar el registro "${r.diseno}" de ${r.cliente}?${r.otBorradaEnTaller ? ` (su pedido ${numeroOT(r.otId)} ya no existe en el taller)` : ""} Esta acción no se puede deshacer.`)) return;
      await pedirJSON(`/api/admin/registros-diseno?id=${r.id}`, { method: "DELETE" });
      abiertos.delete(r.id);
      await cargarTodo();
    }
  } catch (err) {
    mostrarError(err);
  }
});

document.getElementById("cuerpo-registros").addEventListener("change", (e) => {
  // Pago total del cliente: el monto es el saldo.
  const formCliente = e.target.closest("form.form-pago-cliente");
  if (formCliente && e.target.name === "tipo") {
    const c = cobroCliente(registros.find((x) => x.id === Number(formCliente.dataset.id)));
    formCliente.monto.value = e.target.value === "pago_completo" ? c.saldo : "";
    formCliente.monto.readOnly = e.target.value === "pago_completo";
    return;
  }
  // "Pago total" llena el monto con el saldo; "Abono" lo deja libre.
  const form = e.target.closest("form.form-pago-registro");
  if (!form || e.target.name !== "tipoPago") return;
  const r = registros.find((x) => x.id === Number(form.dataset.id));
  form.monto.value = e.target.value === "pago_total" ? r.saldo : "";
  form.monto.readOnly = e.target.value === "pago_total";
});

document.getElementById("cuerpo-registros").addEventListener("submit", async (e) => {
  const form = e.target;
  e.preventDefault();
  const id = Number(form.dataset.id);
  const boton = form.querySelector('button[type="submit"]');
  boton.disabled = true;

  if (form.classList.contains("form-pago-registro")) {
    const mensaje = form.querySelector(".mensaje-pago-registro");
    try {
      await pedirJSON(`/api/admin/registros-diseno?id=${id}&accion=pago`, {
        method: "POST",
        body: JSON.stringify({
          tipoPago: form.tipoPago.value,
          metodoPago: form.metodoPago.value,
          monto: Number(form.monto.value),
          fecha: form.fecha.value,
        }),
      });
      await cargarTodo();
    } catch (err) {
      mensaje.textContent = err.message;
      mensaje.className = "mensaje-admin mensaje-pago-registro error";
      boton.disabled = false;
    }
    return;
  }

  if (form.classList.contains("form-pago-cliente")) {
    const mensaje = form.querySelector(".mensaje-pago-cliente");
    try {
      await pedirJSON(`/api/admin/registros-diseno?id=${id}&accion=pago-cliente`, {
        method: "POST",
        body: JSON.stringify({
          tipo: form.tipo.value,
          medioPago: form.medioPago.value,
          monto: Number(form.monto.value),
          fecha: form.fecha.value,
        }),
      });
      await cargarTodo();
    } catch (err) {
      mensaje.textContent = err.message;
      mensaje.className = "mensaje-admin mensaje-pago-cliente error";
      boton.disabled = false;
    }
    return;
  }

  if (form.classList.contains("form-envio-taller")) {
    const mensaje = form.querySelector(".mensaje-envio");
    const r = registros.find((x) => x.id === id);
    if (!confirm(`¿Crear el pedido de "${r.diseno}" para ${r.cliente} en el taller?`)) {
      boton.disabled = false;
      return;
    }
    try {
      const res = await pedirJSON(`/api/admin/registros-diseno?id=${id}&accion=enviar-taller`, {
        method: "POST",
        body: JSON.stringify({
          servicioId: Number(form.servicioId.value),
          metalId: Number(form.metalId.value),
          pesoCera: Number(form.pesoCera.value),
          notas: form.notas.value.trim(),
        }),
      });
      await cargarTodo();
      alert(`Listo: se creó ${numeroOT(res.otId)} en la pestaña Ventas diseños del taller${res.precioTotal != null ? ` por ${pesos(res.precioTotal)}` : ""}.`);
    } catch (err) {
      mensaje.textContent = err.message;
      mensaje.className = "mensaje-admin mensaje-envio error";
      boton.disabled = false;
    }
  }
});

for (const id of ["buscar-registros", "filtro-disenador-registros", "filtro-estado-registros", "filtro-saldo-registros"]) {
  document.getElementById(id).addEventListener("input", renderTabla);
}

renderAdminSidebar("registros-disenos");
cargarTodo();
