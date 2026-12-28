import { getSql } from "./db.js";

export const MEDIOS_PAGO = ["efectivo", "transferencia", "consignacion", "tarjeta", "sin_dato"];

function filaAVentaVitrina(fila) {
  return {
    id: fila.id,
    fecha: fila.fecha instanceof Date ? fila.fecha.toISOString().slice(0, 10) : String(fila.fecha).slice(0, 10),
    cliente: fila.cliente,
    descripcion: fila.descripcion,
    categoria: fila.categoria,
    servicios: fila.servicios,
    medioPago: fila.medio_pago,
    monto: Number(fila.monto),
    notas: fila.notas,
    creadoEn: fila.creado_en,
  };
}

export async function listarVentasVitrina() {
  const sql = getSql();
  const filas = await sql`SELECT * FROM ventas_vitrina ORDER BY fecha DESC, id DESC`;
  return filas.map(filaAVentaVitrina);
}

export async function obtenerVentaVitrina(id) {
  const sql = getSql();
  const filas = await sql`SELECT * FROM ventas_vitrina WHERE id = ${id}`;
  return filas[0] ? filaAVentaVitrina(filas[0]) : null;
}

export async function crearVentaVitrina(datos) {
  const sql = getSql();
  const filas = await sql`
    INSERT INTO ventas_vitrina (fecha, cliente, descripcion, categoria, servicios, medio_pago, monto, notas)
    VALUES (${datos.fecha}, ${datos.cliente}, ${datos.descripcion}, ${datos.categoria}, ${datos.servicios ?? ""}, ${datos.medioPago}, ${datos.monto}, ${datos.notas})
    RETURNING id
  `;
  return filas[0].id;
}

export async function actualizarVentaVitrina(id, datos) {
  const sql = getSql();
  await sql`
    UPDATE ventas_vitrina SET
      fecha = ${datos.fecha}, cliente = ${datos.cliente}, descripcion = ${datos.descripcion},
      categoria = ${datos.categoria}, servicios = COALESCE(${datos.servicios}, servicios), medio_pago = ${datos.medioPago}, monto = ${datos.monto},
      notas = ${datos.notas}, actualizado_en = now()
    WHERE id = ${id}
  `;
}

export async function eliminarVentaVitrina(id) {
  const sql = getSql();
  await sql`DELETE FROM ventas_vitrina WHERE id = ${id}`;
}

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function validarVentaVitrina(body) {
  const errores = [];
  const datos = {};

  datos.fecha = String(body.fecha || "").trim();
  if (!FORMATO_FECHA.test(datos.fecha)) errores.push("La fecha es obligatoria y debe ser válida");

  datos.cliente = String(body.cliente || "").trim();
  if (!datos.cliente) errores.push("El cliente es obligatorio");

  datos.descripcion = String(body.descripcion || "").trim();
  if (!datos.descripcion) errores.push("La descripción es obligatoria");

  // Libre: hay demasiados tipos de pieza/servicio para una lista fija
  // (el formulario solo ofrece TIPOS_PRODUCTO y lo ya usado como sugerencia).
  datos.categoria = String(body.categoria || "").trim();
  if (!datos.categoria) errores.push("La categoría es obligatoria");

  // Servicios ya no se pide en el formulario: lo anotado antes se conserva
  // (null = no tocarlo al editar).
  datos.servicios = body.servicios === undefined ? null : String(body.servicios || "").trim();

  datos.medioPago = String(body.medioPago || "sin_dato");
  if (!MEDIOS_PAGO.includes(datos.medioPago)) errores.push("Medio de pago inválido");

  datos.monto = Number(body.monto);
  if (!Number.isFinite(datos.monto) || datos.monto <= 0) errores.push("El monto debe ser mayor a 0");

  datos.notas = String(body.notas || "").trim();

  return { datos, errores };
}
