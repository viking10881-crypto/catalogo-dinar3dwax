import { getSql } from "./db.js";

// "retiro_dueno": plata que el dueño saca para uso personal. Cuenta en el
// flujo de caja pero no en la rentabilidad (ver lib/finanzas.js).
export const TIPOS_GASTO = ["fijo", "caja_menor", "otro", "retiro_dueno"];
export const CATEGORIA_RETIRO = "Retiro del dueño";
export const ESTADOS_GASTO = ["pagado", "por_pagar", "pendiente"];
export const MEDIOS_PAGO = ["efectivo", "transferencia", "consignacion", "tarjeta", "sin_dato"];
export const CATEGORIAS_GASTO = [
  "Arriendo",
  "Servicios",
  "Alimentación",
  "Aseo y cafetería",
  "Transporte y domicilios",
  "Mantenimiento y equipos",
  "Empaque",
  "Dotación",
  "Otros",
];

// DATE llega como Date a medianoche UTC: se manda solo "YYYY-MM-DD".
function soloFecha(valor) {
  if (!valor) return null;
  return valor instanceof Date ? valor.toISOString().slice(0, 10) : String(valor).slice(0, 10);
}

function filaAGasto(fila) {
  return {
    id: fila.id,
    fecha: soloFecha(fila.fecha),
    descripcion: fila.descripcion,
    monto: Number(fila.monto),
    tipo: fila.tipo,
    categoria: fila.categoria,
    estado: fila.estado,
    fechaPago: soloFecha(fila.fecha_pago),
    medioPago: fila.medio_pago,
    establecimiento: fila.establecimiento,
    notas: fila.notas,
    origenRef: fila.origen_ref,
    creadoEn: fila.creado_en,
  };
}

export async function listarGastos() {
  const sql = getSql();
  // Los pendientes sin fecha primero: son los que hay que completar.
  const filas = await sql`SELECT * FROM gastos ORDER BY fecha DESC NULLS FIRST, id DESC`;
  return filas.map(filaAGasto);
}

export async function obtenerGasto(id) {
  const sql = getSql();
  const filas = await sql`SELECT * FROM gastos WHERE id = ${id}`;
  return filas[0] ? filaAGasto(filas[0]) : null;
}

export async function crearGasto(datos) {
  const sql = getSql();
  const filas = await sql`
    INSERT INTO gastos (fecha, descripcion, monto, tipo, categoria, estado, fecha_pago, medio_pago, establecimiento, notas)
    VALUES (${datos.fecha}, ${datos.descripcion}, ${datos.monto}, ${datos.tipo}, ${datos.categoria}, ${datos.estado},
            ${datos.fechaPago}, ${datos.medioPago}, ${datos.establecimiento}, ${datos.notas})
    RETURNING id
  `;
  return filas[0].id;
}

export async function actualizarGasto(id, datos) {
  const sql = getSql();
  await sql`
    UPDATE gastos SET
      fecha = ${datos.fecha}, descripcion = ${datos.descripcion}, monto = ${datos.monto},
      tipo = ${datos.tipo}, categoria = ${datos.categoria}, estado = ${datos.estado},
      fecha_pago = ${datos.fechaPago}, medio_pago = ${datos.medioPago},
      establecimiento = ${datos.establecimiento}, notas = ${datos.notas}, actualizado_en = now()
    WHERE id = ${id}
  `;
}

export async function eliminarGasto(id) {
  const sql = getSql();
  await sql`DELETE FROM gastos WHERE id = ${id}`;
}

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Reglas de estado (las mismas que los CHECK de la tabla, con mensajes
 * claros): pagado necesita fecha y fecha de pago (si falta, se usa la del
 * gasto); por pagar necesita fecha y no lleva fecha de pago; pendiente
 * puede no tener fecha (es lo que falta completar).
 */
export function validarGasto(body) {
  const errores = [];
  const datos = {};

  datos.descripcion = String(body.descripcion || "").trim();
  if (!datos.descripcion) errores.push("La descripción es obligatoria");

  datos.monto = Number(body.monto);
  if (!Number.isFinite(datos.monto) || datos.monto <= 0) errores.push("El monto debe ser mayor a 0");

  datos.tipo = String(body.tipo || "");
  if (!TIPOS_GASTO.includes(datos.tipo)) errores.push("Elige el tipo de gasto");

  datos.categoria = String(body.categoria || "");
  // Un retiro del dueño siempre lleva su propia categoría (no es un gasto
  // del negocio, así que no se mezcla con Alimentación, Servicios...).
  if (datos.tipo === "retiro_dueno") datos.categoria = CATEGORIA_RETIRO;
  else if (!CATEGORIAS_GASTO.includes(datos.categoria)) errores.push("Elige una categoría");

  datos.estado = String(body.estado || "pagado");
  if (!ESTADOS_GASTO.includes(datos.estado)) errores.push("Estado inválido");

  datos.medioPago = String(body.medioPago || "sin_dato");
  if (!MEDIOS_PAGO.includes(datos.medioPago)) errores.push("Medio de pago inválido");

  datos.fecha = String(body.fecha || "").trim() || null;
  datos.fechaPago = String(body.fechaPago || "").trim() || null;
  for (const [campo, nombre] of [["fecha", "La fecha"], ["fechaPago", "La fecha de pago"]]) {
    if (datos[campo] && !FORMATO_FECHA.test(datos[campo])) errores.push(`${nombre} no es válida`);
  }

  if (datos.estado !== "pendiente" && !datos.fecha) errores.push("La fecha es obligatoria si el gasto no está pendiente");
  if (datos.estado === "pagado" && !datos.fechaPago) datos.fechaPago = datos.fecha;
  if (datos.estado === "por_pagar") datos.fechaPago = null;

  datos.establecimiento = String(body.establecimiento || "").trim();
  datos.notas = String(body.notas || "").trim();

  return { datos, errores };
}
