import { getSql } from "./db.js";

// "Registros diseñadores": cada diseño a la medida que se le encarga a un
// diseñador para un cliente. Ver el comentario de registros_diseno en
// scripts/schema.sql. Los pagos al diseñador son filas de
// pagos_trabajadores (registro_diseno_id), así Finanzas y Colaboradores
// los cuentan sin hacer nada aparte.

export const ESTADOS_REGISTRO = ["en_diseno", "entregado", "en_taller"];
export const TIPOS_PAGO_REGISTRO = ["abono", "pago_total"];
export const METODOS_PAGO_REGISTRO = ["Transferencia", "Efectivo"];
// Pagos del cliente: los mismos tipos y medios del taller (dinar-3dwax).
export const TIPOS_PAGO_CLIENTE = ["adelanto", "abono", "pago_completo"];
export const MEDIOS_PAGO_CLIENTE = ["efectivo", "transferencia", "consignacion", "tarjeta"];

function fechaTexto(valor) {
  if (!valor) return null;
  return valor instanceof Date ? valor.toISOString().slice(0, 10) : String(valor).slice(0, 10);
}

function filaARegistro(f) {
  const pagos = (f.pagos || []).map((p) => ({
    id: p.id,
    fecha: p.fecha ? String(p.fecha).slice(0, 10) : null,
    monto: Number(p.monto),
    tipoPago: p.tipo_pago,
    metodoPago: p.metodo_pago,
    concepto: p.concepto,
  }));
  const pagado = pagos.reduce((s, p) => s + p.monto, 0);
  const valor = Number(f.valor_diseno);
  const pagosCliente = (f.pagos_cliente || []).map((p) => ({
    id: p.id,
    fecha: String(p.fecha).slice(0, 10),
    monto: Number(p.monto),
    tipo: p.tipo,
    medioPago: p.medio_pago,
    tallerPagoId: p.taller_pago_id,
  }));
  return {
    id: f.id,
    fecha: fechaTexto(f.fecha),
    fechaEntrega: fechaTexto(f.fecha_entrega),
    cliente: f.cliente,
    clienteTelefono: f.cliente_telefono,
    trabajadorId: f.trabajador_id,
    trabajadorNombre: f.trabajador_nombre,
    diseno: f.diseno,
    descripcion: f.descripcion,
    valorDiseno: valor,
    precioCliente: Number(f.precio_cliente),
    estado: f.estado,
    archivoStlUrl: f.archivo_stl_url,
    archivoStlNombre: f.archivo_stl_nombre,
    imagenUrl: f.imagen_url,
    otId: f.ot_id,
    enviadoTallerEn: f.enviado_taller_en,
    notas: f.notas,
    creadoEn: f.creado_en,
    pagos,
    pagado,
    saldo: Math.max(valor - pagado, 0),
    // Antes de ir al taller: los pagos del cliente guardados aquí. Ya en el
    // taller los muestra el admin desde allá (ver api → cobroTaller).
    pagosCliente,
    pagadoCliente: pagosCliente.reduce((s, p) => s + p.monto, 0),
  };
}

// Los pagos van agregados como JSON (del más antiguo al más reciente) para
// desplegarlos al hacer clic en la fila sin otra consulta por registro.
const SELECT_REGISTRO = `
  SELECT r.*, t.nombre AS trabajador_nombre,
    COALESCE((
      SELECT json_agg(json_build_object(
        'id', p.id, 'fecha', p.fecha, 'monto', p.monto, 'tipo_pago', p.tipo_pago,
        'metodo_pago', p.metodo_pago, 'concepto', p.concepto
      ) ORDER BY p.fecha NULLS LAST, p.id)
      FROM pagos_trabajadores p WHERE p.registro_diseno_id = r.id
    ), '[]'::json) AS pagos,
    COALESCE((
      SELECT json_agg(json_build_object(
        'id', c.id, 'fecha', c.fecha, 'monto', c.monto, 'tipo', c.tipo,
        'medio_pago', c.medio_pago, 'taller_pago_id', c.taller_pago_id
      ) ORDER BY c.fecha, c.id)
      FROM pagos_cliente_diseno c WHERE c.registro_diseno_id = r.id
    ), '[]'::json) AS pagos_cliente
  FROM registros_diseno r
  LEFT JOIN trabajadores t ON t.id = r.trabajador_id
`;

export async function listarRegistrosDiseno() {
  const sql = getSql();
  const filas = await sql.query(`${SELECT_REGISTRO} ORDER BY r.fecha DESC, r.id DESC`);
  return filas.map(filaARegistro);
}

export async function obtenerRegistroDiseno(id) {
  const sql = getSql();
  const filas = await sql.query(`${SELECT_REGISTRO} WHERE r.id = $1`, [id]);
  return filas[0] ? filaARegistro(filas[0]) : null;
}

export async function crearRegistroDiseno(d) {
  const sql = getSql();
  const filas = await sql`
    INSERT INTO registros_diseno (fecha, fecha_entrega, cliente, cliente_telefono, trabajador_id, diseno, descripcion,
      valor_diseno, precio_cliente, archivo_stl_url, archivo_stl_nombre, imagen_url, notas)
    VALUES (${d.fecha}, ${d.fechaEntrega}, ${d.cliente}, ${d.clienteTelefono}, ${d.trabajadorId}, ${d.diseno}, ${d.descripcion},
      ${d.valorDiseno}, ${d.precioCliente}, ${d.archivoStlUrl}, ${d.archivoStlNombre}, ${d.imagenUrl}, ${d.notas})
    RETURNING id
  `;
  return filas[0].id;
}

/**
 * Las reglas que protegen los pagos van en la misma sentencia (sin
 * transacciones en el driver HTTP): no se cambia el diseñador si ya tiene
 * pagos (quedarían a nombre de otro) ni se baja el valor por debajo de lo
 * ya pagado. Devuelve { ok, motivo }.
 */
export async function actualizarRegistroDiseno(id, d) {
  const sql = getSql();
  const filas = await sql`
    WITH actual AS (
      SELECT r.id, r.trabajador_id,
        (SELECT COALESCE(SUM(monto), 0) FROM pagos_trabajadores WHERE registro_diseno_id = r.id) AS pagado,
        (SELECT COUNT(*) FROM pagos_trabajadores WHERE registro_diseno_id = r.id) AS n_pagos
      FROM registros_diseno r WHERE r.id = ${id}
    ),
    cambio AS (
      UPDATE registros_diseno r SET
        fecha = ${d.fecha}, fecha_entrega = ${d.fechaEntrega}, cliente = ${d.cliente}, cliente_telefono = ${d.clienteTelefono},
        trabajador_id = ${d.trabajadorId}, diseno = ${d.diseno}, descripcion = ${d.descripcion},
        valor_diseno = ${d.valorDiseno}, precio_cliente = ${d.precioCliente},
        archivo_stl_url = ${d.archivoStlUrl}, archivo_stl_nombre = ${d.archivoStlNombre},
        imagen_url = ${d.imagenUrl}, notas = ${d.notas}
      FROM actual a
      WHERE r.id = a.id
        AND (a.n_pagos = 0 OR a.trabajador_id IS NOT DISTINCT FROM ${d.trabajadorId}::int)
        AND ${d.valorDiseno}::numeric >= a.pagado
      RETURNING r.id
    )
    SELECT (SELECT COUNT(*) FROM actual)::int AS existe, (SELECT COUNT(*) FROM cambio)::int AS cambiado,
      (SELECT n_pagos FROM actual)::int AS n_pagos, (SELECT pagado FROM actual) AS pagado,
      (SELECT trabajador_id FROM actual) AS trabajador_id
  `;
  const f = filas[0];
  if (!f.existe) return { ok: false, motivo: "no_existe" };
  if (f.cambiado) return { ok: true };
  if (f.n_pagos > 0 && f.trabajador_id !== d.trabajadorId) return { ok: false, motivo: "disenador_con_pagos" };
  return { ok: false, motivo: "valor_menor_pagado", pagado: Number(f.pagado) };
}

export async function cambiarEstadoRegistro(id, estado) {
  const sql = getSql();
  // en_taller solo lo pone marcarEnviadoAlTaller (con su OT); y uno que ya
  // está en el taller no vuelve atrás desde aquí.
  const filas = await sql`
    UPDATE registros_diseno SET estado = ${estado}
    WHERE id = ${id} AND estado <> 'en_taller' AND ${estado} IN ('en_diseno', 'entregado')
    RETURNING id
  `;
  return filas.length > 0;
}

/**
 * Marca el registro como enviado y, en la misma sentencia, cada pago del
 * cliente con el id que le dio el taller (pagosTaller: [{ pagoClienteId,
 * pagoId }]). Así nunca queda un pago contado por los dos lados.
 */
export async function marcarEnviadoAlTaller(id, otId, pagosTaller = []) {
  const sql = getSql();
  await sql`
    WITH registro AS (
      UPDATE registros_diseno SET estado = 'en_taller', ot_id = ${otId}, enviado_taller_en = COALESCE(enviado_taller_en, now())
      WHERE id = ${id}
      RETURNING id
    )
    UPDATE pagos_cliente_diseno c SET taller_pago_id = m.pago_id
    FROM jsonb_to_recordset(${JSON.stringify(pagosTaller.map((p) => ({ pago_cliente_id: p.pagoClienteId, pago_id: p.pagoId })))}::jsonb)
      AS m(pago_cliente_id int, pago_id int), registro
    WHERE c.id = m.pago_cliente_id AND c.registro_diseno_id = registro.id
  `;
}

/** Pago del cliente antes de enviar al taller. Si ya se envió, no entra (va directo al taller). */
export async function registrarPagoClienteLocal(id, p) {
  const sql = getSql();
  const filas = await sql`
    INSERT INTO pagos_cliente_diseno (registro_diseno_id, fecha, monto, tipo, medio_pago)
    SELECT r.id, ${p.fecha}::date, ${p.monto}, ${p.tipo}, ${p.medioPago}
    FROM registros_diseno r WHERE r.id = ${id} AND r.ot_id IS NULL
    RETURNING id
  `;
  return filas[0]?.id ?? null;
}

/** Solo los que todavía no pasaron al taller (allá se manejan en su pedido). */
export async function eliminarPagoClienteLocal(id, pagoId) {
  const sql = getSql();
  const filas = await sql`
    DELETE FROM pagos_cliente_diseno c
    USING registros_diseno r
    WHERE c.id = ${pagoId} AND c.registro_diseno_id = ${id} AND r.id = c.registro_diseno_id
      AND c.taller_pago_id IS NULL AND r.ot_id IS NULL
    RETURNING c.id
  `;
  return filas.length > 0;
}

/** Solo sin pagos y sin OT: un registro con historial no se borra. */
export async function eliminarRegistroDiseno(id, { otBorradaEnTaller = false } = {}) {
  const sql = getSql();
  if (otBorradaEnTaller) {
    // El OT ya no existe en el taller (lo borraron allá, y con él sus pagos):
    // los pagos del cliente que se habían pasado a ese OT quedaron sin
    // nada a qué apuntar (Finanzas ya no los cuenta). Se quitan para poder
    // borrar el registro, solo si no hay pagos al diseñador ni pagos que no
    // hayan pasado al taller.
    await sql`
      DELETE FROM pagos_cliente_diseno c
      USING registros_diseno r
      WHERE c.registro_diseno_id = r.id AND r.id = ${id} AND r.ot_id IS NOT NULL
        AND c.taller_pago_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM pagos_trabajadores WHERE registro_diseno_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM pagos_cliente_diseno x WHERE x.registro_diseno_id = r.id AND x.taller_pago_id IS NULL)
    `;
  }
  const filas = await sql`
    WITH borrado AS (
      DELETE FROM registros_diseno r
      WHERE r.id = ${id} AND (r.ot_id IS NULL OR ${otBorradaEnTaller})
        AND NOT EXISTS (SELECT 1 FROM pagos_trabajadores WHERE registro_diseno_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM pagos_cliente_diseno WHERE registro_diseno_id = r.id)
      RETURNING r.id
    )
    SELECT (SELECT COUNT(*) FROM borrado)::int AS eliminado
  `;
  return filas[0].eliminado > 0;
}

/**
 * Pago al diseñador del registro. Una sola sentencia: el pago se inserta
 * solo si el registro tiene diseñador y el monto no pasa el saldo, así dos
 * clics seguidos no pueden pagar de más. Devuelve { id } o { motivo }.
 */
export async function registrarPagoDeRegistro(id, p) {
  const sql = getSql();
  const filas = await sql`
    WITH r AS (
      SELECT r.id, r.trabajador_id, r.diseno, r.cliente, r.valor_diseno,
        (SELECT COALESCE(SUM(monto), 0) FROM pagos_trabajadores WHERE registro_diseno_id = r.id) AS pagado
      FROM registros_diseno r WHERE r.id = ${id}
    ),
    nuevo AS (
      INSERT INTO pagos_trabajadores (trabajador_id, concepto, monto, fecha, metodo_pago, notas, registro_diseno_id, tipo_pago)
      SELECT r.trabajador_id,
        ${p.tipoPago === "pago_total" ? "Pago total" : "Abono"}::text || ' diseño: ' || r.diseno || ' (' || r.cliente || ')',
        ${p.monto}, ${p.fecha}::date, ${p.metodoPago}, ${p.notas}, r.id, ${p.tipoPago}
      FROM r
      WHERE r.trabajador_id IS NOT NULL AND ${p.monto}::numeric <= r.valor_diseno - r.pagado
      RETURNING id
    )
    SELECT (SELECT id FROM nuevo) AS id, (SELECT COUNT(*) FROM r)::int AS existe,
      (SELECT trabajador_id FROM r) AS trabajador_id, (SELECT valor_diseno - pagado FROM r) AS saldo
  `;
  const f = filas[0];
  if (f.id) return { id: f.id };
  if (!f.existe) return { motivo: "no_existe" };
  if (!f.trabajador_id) return { motivo: "sin_disenador" };
  return { motivo: "pasa_saldo", saldo: Number(f.saldo) };
}

/**
 * Resumen de Registros diseñadores para Inicio (mismo periodo de Finanzas).
 * Es informativo: estos valores ya están dentro de Entradas (cobros),
 * Ventas (el OT del taller) y Gastos operativos (pagos a diseñadores).
 *
 *   registrados: los registros con fecha en el periodo y su valor al cliente
 *   cobrado:     pagos del cliente con fecha en el periodo. Los que siguen
 *                aquí (sin pasar al taller) + los del OT en el taller, que ya
 *                incluyen los que se pasaron al enviar. Si el taller no
 *                respondió, se usan los que hay aquí (conTaller = false).
 *   pagadoDisenadores: pagos al diseñador con fecha en el periodo
 *   ganancia:    de los registrados en el periodo, precio al cliente − cera
 *                (la del OT; los no enviados aún no tienen) − valor del diseñador
 *   pendientes:  a hoy, de todos los registros (no dependen del periodo)
 *
 * lista viene de listarRegistrosDiseno() con cobroTaller ya puesto en los
 * enviados (o null). fechaBogota convierte la fecha ISO de un pago del taller.
 */
export function resumenRegistrosDiseno(lista, desde, hasta, { conTaller = true } = {}) {
  const enRango = (f) => Boolean(f) && f >= desde && f <= hasta;
  const fechaBogota = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  const sumarMedio = (mapa, medio, monto) => {
    mapa[medio] ??= { n: 0, total: 0 };
    mapa[medio].n += 1;
    mapa[medio].total += monto;
  };

  const registrados = lista.filter((r) => enRango(r.fecha));
  const cobrado = { total: 0, n: 0, porMedio: {} };
  const pagado = { total: 0, n: 0, porDisenador: {} };
  let porCobrar = 0;
  let saldoDisenadores = 0;

  for (const r of lista) {
    const c = r.cobroTaller;
    const pagosCliente = c && conTaller
      ? c.pagos.map((p) => ({ fecha: fechaBogota(p.fecha), monto: p.monto, medioPago: p.medioPago }))
      : r.pagosCliente.filter((p) => conTaller ? !p.tallerPagoId : true);
    for (const p of pagosCliente) {
      if (!enRango(p.fecha)) continue;
      cobrado.total += p.monto;
      cobrado.n += 1;
      sumarMedio(cobrado.porMedio, p.medioPago, p.monto);
    }
    for (const p of r.pagos) {
      if (!enRango(p.fecha)) continue;
      pagado.total += p.monto;
      pagado.n += 1;
      const nombre = r.trabajadorNombre || "Sin diseñador";
      pagado.porDisenador[nombre] = (pagado.porDisenador[nombre] || 0) + p.monto;
    }
    if (!r.otBorradaEnTaller) {
      // Ya en el taller y el taller no respondió: su saldo no se sabe (no se cuenta).
      if (c) porCobrar += c.saldo;
      else if (!r.otId) porCobrar += Math.max(r.precioCliente - r.pagadoCliente, 0);
      saldoDisenadores += r.saldo;
    }
  }

  let ganancia = 0;
  let sinCera = 0;
  for (const r of registrados) {
    const cera = r.cobroTaller?.precioCera ?? 0;
    if (!r.cobroTaller) sinCera += 1;
    ganancia += r.precioCliente - cera - r.valorDiseno;
  }

  return {
    desde,
    hasta,
    conTaller,
    registrados: {
      n: registrados.length,
      valorCliente: registrados.reduce((s, r) => s + r.precioCliente, 0),
      valorDisenadores: registrados.reduce((s, r) => s + r.valorDiseno, 0),
    },
    cobrado,
    pagadoDisenadores: {
      total: pagado.total,
      n: pagado.n,
      porDisenador: Object.entries(pagado.porDisenador).map(([nombre, monto]) => ({ nombre, monto })).sort((a, b) => b.monto - a.monto),
    },
    ganancia: { total: ganancia, sinCera },
    pendientes: {
      porCobrarClientes: porCobrar,
      saldoDisenadores,
      enDiseno: lista.filter((r) => r.estado === "en_diseno").length,
      entregadosPorEnviar: lista.filter((r) => r.estado === "entregado").length,
    },
  };
}

/**
 * Fecha de entrega al cliente que vale para un registro: ya en el taller,
 * la del OT (allá se puede cambiar); si el OT no tiene, la de aquí.
 * Necesita r.cobroTaller (ver api → registros-diseno).
 */
export function fechaEntregaVigente(r) {
  return (r.cobroTaller && r.cobroTaller.fechaEntrega) || r.fechaEntrega || null;
}

export const DIAS_AVISO_ENTREGA = 3;

/**
 * Avisos de entrega: registros con fecha de entrega vencida, de hoy o de los
 * próximos DIAS_AVISO_ENTREGA días que todavía no se le entregan al
 * cliente. "Entregado" = el OT está en Entregado en el tablero del taller.
 * hoy = "AAAA-MM-DD" de Bogotá. Devuelve la lista ordenada (la más
 * atrasada primero) con dias = días que faltan (negativo = vencida).
 */
export function entregasPendientes(lista, hoy) {
  const base = Date.parse(`${hoy}T00:00:00Z`);
  const entregas = [];
  for (const r of lista) {
    if (r.otBorradaEnTaller) continue;
    if (r.cobroTaller && r.cobroTaller.estado === "entregado") continue;
    const fecha = fechaEntregaVigente(r);
    if (!fecha) continue;
    const dias = Math.round((Date.parse(`${fecha}T00:00:00Z`) - base) / 86400000);
    if (dias > DIAS_AVISO_ENTREGA) continue;
    entregas.push({
      id: r.id,
      cliente: r.cliente,
      diseno: r.diseno,
      otId: r.otId,
      estado: r.estado,
      estadoOt: r.cobroTaller ? r.cobroTaller.estado : null,
      fechaEntrega: fecha,
      dias,
    });
  }
  return entregas.sort((a, b) => a.dias - b.dias || a.id - b.id);
}
