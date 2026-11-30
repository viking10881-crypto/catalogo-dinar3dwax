import { getSql } from "./db.js";
import { CATEGORIAS_FIJAS } from "./validarProducto.js";

export const CONFIG = {
  ordenPrefijo: "DINAR",
};

function filaAProductoPublico(fila) {
  return {
    referencia: fila.referencia,
    tipo: fila.tipo,
    subcategoria: fila.subcategoria,
    nombre: fila.nombre,
    descripcion: fila.descripcion,
    peso: Number(fila.peso),
    pesoCera: Number(fila.peso_cera),
    materialTipo: fila.material_tipo,
    precioBase: Number(fila.precio_base),
    material: fila.material,
    medidas: fila.medidas,
    tallas: fila.tallas,
    imagenes: fila.imagenes,
    modeloStl: fila.modelo_stl,
  };
}

export async function listarProductos() {
  const sql = getSql();
  const filas = await sql`SELECT * FROM productos ORDER BY tipo, referencia`;
  return filas.map(filaAProductoPublico);
}

export async function obtenerProducto(referencia) {
  const sql = getSql();
  const filas = await sql`SELECT * FROM productos WHERE referencia = ${referencia}`;
  return filas[0] ? filaAProductoPublico(filas[0]) : null;
}

export async function precioProducto(referencia) {
  const sql = getSql();
  const filas = await sql`SELECT precio_base FROM productos WHERE referencia = ${referencia}`;
  return filas[0] ? Number(filas[0].precio_base) : null;
}

export async function crearProducto(datos) {
  const sql = getSql();
  await sql`
    INSERT INTO productos (referencia, tipo, subcategoria, nombre, descripcion, peso, peso_cera, material_tipo, precio_base, material, medidas, tallas, imagenes, modelo_stl)
    VALUES (${datos.referencia}, ${datos.tipo}, ${datos.subcategoria}, ${datos.nombre}, ${datos.descripcion}, ${datos.peso}, ${datos.pesoCera}, ${datos.materialTipo}, ${datos.precioBase}, ${datos.material}, ${JSON.stringify(datos.medidas)}, ${JSON.stringify(datos.tallas)}, ${JSON.stringify(datos.imagenes)}, ${datos.modeloStl})
  `;
}

export async function actualizarProducto(referencia, datos) {
  const sql = getSql();
  await sql`
    UPDATE productos SET
      referencia = ${datos.referencia},
      tipo = ${datos.tipo}, subcategoria = ${datos.subcategoria}, nombre = ${datos.nombre}, descripcion = ${datos.descripcion},
      peso = ${datos.peso}, peso_cera = ${datos.pesoCera},
      material_tipo = ${datos.materialTipo}, precio_base = ${datos.precioBase},
      material = ${datos.material}, medidas = ${JSON.stringify(datos.medidas)},
      tallas = ${JSON.stringify(datos.tallas)}, imagenes = ${JSON.stringify(datos.imagenes)},
      modelo_stl = ${datos.modeloStl}, actualizado_en = now()
    WHERE referencia = ${referencia}
  `;
}

// "Solitarios", "solitarios " y "Solitários" cuentan como la misma.
function clave(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * La categoría y la subcategoría se escriben a mano en el admin: si lo
 * escrito coincide con una que ya existe (sin importar mayúsculas ni
 * tildes), se usa la existente para no partir el catálogo en dos
 * categorías casi iguales. Una de las fijas se guarda con su clave
 * ("Anillos" -> "anillos"), como siempre.
 */
export async function normalizarCategoria(datos) {
  const fija = Object.entries(CATEGORIAS_FIJAS).find(
    ([valor, nombre]) => clave(valor) === clave(datos.tipo) || clave(nombre) === clave(datos.tipo)
  );
  const sql = getSql();
  const filas = await sql`SELECT DISTINCT tipo, subcategoria FROM productos`;
  const tipo = fija ? fija[0] : filas.find((f) => clave(f.tipo) === clave(datos.tipo))?.tipo || datos.tipo;
  const subcategoria = datos.subcategoria
    ? filas.find((f) => f.tipo === tipo && f.subcategoria && clave(f.subcategoria) === clave(datos.subcategoria))
        ?.subcategoria || datos.subcategoria
    : "";
  return { ...datos, tipo, subcategoria };
}

/**
 * Pedidos que todavía pueden mandarse al taller (no rechazados y sin
 * enviar). enviarAProduccion busca el producto por la referencia guardada
 * en el pedido: si se renombra antes, esa pieza no llegaría al taller.
 */
export async function pedidosPendientesConReferencia(referencia) {
  const sql = getSql();
  const filas = await sql`
    SELECT id FROM pedidos
    WHERE estado <> 'rechazado' AND produccion_estado <> 'enviado'
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(items) AS item WHERE item->>'referencia' = ${referencia})
    ORDER BY creado_en
  `;
  return filas.map((f) => f.id);
}

export async function eliminarProducto(referencia) {
  const sql = getSql();
  await sql`DELETE FROM productos WHERE referencia = ${referencia}`;
}
