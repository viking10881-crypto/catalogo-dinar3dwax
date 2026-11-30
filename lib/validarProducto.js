// Categorías originales: se guardan con esta clave en minúscula y se
// muestran con su nombre. Las que se creen desde el admin se guardan tal
// como se escribieron (ver normalizarCategoria en lib/productos.js).
export const CATEGORIAS_FIJAS = {
  anillos: "Anillos",
  dijes: "Dijes",
  aretes: "Aretes",
  cadenas: "Cadenas",
  pulseras: "Pulseras",
};

// Comillas y < > romperían el HTML del catálogo, que pinta estos textos sin escapar.
const CARACTERES_PROHIBIDOS = /[<>"'`&]/;

// Va sin codificar en los enlaces del catálogo (producto.html?ref=...):
// espacios, &, # o ? los romperían.
const FORMATO_REFERENCIA = /^[A-Z0-9Ñ][A-Z0-9Ñ._-]*$/;

/**
 * `referenciaActual` (al editar): el formato solo se exige si la referencia
 * cambia, para que un producto viejo con espacios en la referencia se pueda
 * seguir editando sin obligar a renombrarlo.
 */
export function validarProducto(body, { exigirReferencia = true, referenciaActual = null } = {}) {
  const errores = [];
  const datos = {};

  if (exigirReferencia) {
    datos.referencia = String(body.referencia || "").trim().toUpperCase();
    if (!datos.referencia) errores.push("La referencia es obligatoria");
    else if (datos.referencia !== referenciaActual) {
      if (datos.referencia.length > 30) errores.push("La referencia puede tener máximo 30 caracteres");
      else if (!FORMATO_REFERENCIA.test(datos.referencia)) {
        errores.push("La referencia solo puede llevar letras, números, guion (-), punto o guion bajo, sin espacios");
      }
    }
  }

  datos.tipo = String(body.tipo || "").trim().replace(/\s+/g, " ");
  if (!datos.tipo) errores.push("La categoría es obligatoria");
  else if (datos.tipo.length > 40) errores.push("La categoría puede tener máximo 40 caracteres");
  else if (CARACTERES_PROHIBIDOS.test(datos.tipo)) errores.push("La categoría no puede llevar comillas, < > ni &");

  datos.nombre = String(body.nombre || "").trim();
  if (!datos.nombre) errores.push("El nombre es obligatorio");

  datos.subcategoria = String(body.subcategoria || "").trim().replace(/\s+/g, " ");
  if (datos.subcategoria.length > 60) errores.push("La subcategoría puede tener máximo 60 caracteres");
  else if (CARACTERES_PROHIBIDOS.test(datos.subcategoria)) {
    errores.push("La subcategoría no puede llevar comillas, < > ni &");
  }
  datos.descripcion = String(body.descripcion || "").trim();
  datos.material = String(body.material || "").trim();
  datos.materialTipo = String(body.materialTipo || "").trim() || "Oro 18k";
  datos.imagenes = Array.isArray(body.imagenes)
    ? body.imagenes.map((u) => String(u || "").trim()).filter(Boolean)
    : [];
  datos.modeloStl = String(body.modeloStl || "").trim();

  datos.peso = Number(body.peso);
  if (!Number.isFinite(datos.peso) || datos.peso < 0) errores.push("Peso inválido");

  datos.pesoCera = Number(body.pesoCera);
  if (!Number.isFinite(datos.pesoCera) || datos.pesoCera < 0) errores.push("Peso de la cera inválido");

  datos.precioBase = Number(body.precioBase);
  if (!Number.isFinite(datos.precioBase) || datos.precioBase <= 0) {
    errores.push("El precio base debe ser mayor a 0");
  }

  datos.tallas = Array.isArray(body.tallas) ? body.tallas.filter((t) => t !== "" && t !== null) : [];

  datos.medidas =
    body.medidas && typeof body.medidas === "object" && !Array.isArray(body.medidas)
      ? body.medidas
      : {};

  return { datos, errores };
}
