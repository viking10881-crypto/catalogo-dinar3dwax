import { obtenerProducto } from "./productos.js";
import { obtenerConfiguracion } from "./configuracion.js";

/**
 * Envía un pedido aprobado al taller (dinar-3dwax) como uno o más OT — un
 * OT por cada línea del carrito (referencia + talla), no por unidad: si
 * el cliente pidió la misma pieza × 2, es un solo OT con cantidad=2 (un
 * lote de producción), para que en el tablero y en la cuenta de cobro se
 * vea como una sola tarjeta/línea del pedido. Usa un secreto compartido
 * (no hay login entre apps) y es idempotente del lado del taller (mismo
 * origenCatalogoId no duplica), así que reintentar aquí es seguro.
 */

function truncarPesoCera(pesoOro18k, configuracion) {
  return Math.trunc((pesoOro18k / configuracion.divisorPesoOro18k) * 100) / 100;
}

async function construirPiezas(pedido) {
  const configuracion = await obtenerConfiguracion();
  const piezas = [];
  const omitidos = [];

  for (let i = 0; i < pedido.items.length; i++) {
    const item = pedido.items[i];
    let descripcion, pesoCera, metalNombre, archivoStlUrl, archivoStlNombre, imagenUrl;

    if (item.referencia === "PERSONALIZADO") {
      descripcion = `Pieza personalizada${item.talla ? ` (talla ${item.talla})` : ""}`;
      pesoCera = item.peso ? truncarPesoCera(Number(item.peso), configuracion) : 0;
      metalNombre = "Oro 18k";
      archivoStlUrl = null;
      archivoStlNombre = null;
      imagenUrl = null;
    } else {
      const producto = await obtenerProducto(item.referencia);
      if (!producto) {
        omitidos.push(`${item.referencia} (ya no existe en el catálogo)`);
        continue;
      }
      descripcion = `${producto.referencia} · ${producto.nombre}${item.talla ? ` (talla ${item.talla})` : ""}`;
      pesoCera = producto.pesoCera;
      metalNombre = producto.materialTipo;
      archivoStlUrl = producto.modeloStl || null;
      archivoStlNombre = archivoStlUrl ? `${producto.referencia}.stl` : null;
      // Foto de portada (la primera imagen del producto), para que el taller
      // la muestre de referencia en la cuenta de cobro del cliente final.
      imagenUrl = (producto.imagenes && producto.imagenes[0]) || null;
    }

    if (!(pesoCera > 0)) {
      omitidos.push(`${descripcion} (sin peso de cera configurado)`);
      continue;
    }

    const cantidad = Math.max(1, Number(item.cantidad) || 1);
    piezas.push({
      origenCatalogoId: `${pedido.id}#${i}`,
      descripcionPieza: descripcion,
      cantidad,
      // pesoCera es el peso de UNA pieza (no se multiplica); precioTotal
      // sí es el valor del lote completo (precioUnitario × cantidad).
      pesoCera,
      metalNombre,
      precioTotal: (Number(item.precioUnitario) || 0) * cantidad,
      imagenUrl,
      archivoStlUrl,
      archivoStlNombre,
    });
  }

  return { piezas, omitidos };
}

export async function enviarAProduccion(pedido) {
  if (!process.env.DINAR3DWAX_API_URL || !process.env.CATALOGO_INTEGRACION_SECRET) {
    return { estado: "error", info: { error: "La integración con el taller no está configurada" } };
  }

  const { piezas, omitidos } = await construirPiezas(pedido);
  if (piezas.length === 0) {
    return {
      estado: "error",
      info: { error: "Ningún ítem del pedido tiene datos suficientes para crear un OT", omitidos },
    };
  }

  try {
    const respuesta = await fetch(`${process.env.DINAR3DWAX_API_URL}/api/pedidos-externos`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-integracion-secret": process.env.CATALOGO_INTEGRACION_SECRET,
      },
      body: JSON.stringify({
        cliente: {
          nombre: pedido.cliente.nombre,
          ciudad: pedido.cliente.ciudad,
          telefono: pedido.cliente.whatsapp,
        },
        piezas,
      }),
    });

    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      return { estado: "error", info: { error: datos.error || "El taller respondió con un error" } };
    }

    return {
      estado: "enviado",
      info: { ots: datos.resultados, omitidos, enviadoEn: new Date().toISOString() },
    };
  } catch (err) {
    console.error("Error enviando pedido a producción:", err);
    return { estado: "error", info: { error: "No se pudo contactar al taller (dinar-3dwax)" } };
  }
}

/* ===== Registros diseñadores → pestaña "Ventas diseños" del taller ===== */

function configuracionTaller() {
  if (!process.env.DINAR3DWAX_API_URL || !process.env.CATALOGO_INTEGRACION_SECRET) return null;
  return {
    url: `${process.env.DINAR3DWAX_API_URL}/api/pedidos-externos`,
    headers: { "Content-Type": "application/json", "x-integracion-secret": process.env.CATALOGO_INTEGRACION_SECRET },
  };
}

/** Servicios y metales activos del taller, para el formulario "Enviar al taller". */
export async function obtenerOpcionesTaller() {
  const conf = configuracionTaller();
  if (!conf) throw new Error("La integración con el taller no está configurada");
  const respuesta = await fetch(conf.url, { headers: conf.headers });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(datos.error || "El taller respondió con un error");
  return datos;
}

/**
 * Crea en el taller el OT de un registro de diseño (idempotente por
 * origenDisenoId = "DIS-<id>": reintentar devuelve el mismo OT). El taller
 * calcula el precio: servicio × peso con el descuento del cliente + el
 * precio del diseño al cliente. Devuelve { otId, yaExistia, precioTotal }.
 */
export async function enviarDisenoAlTaller(registro, envio) {
  const conf = configuracionTaller();
  if (!conf) throw new Error("La integración con el taller no está configurada");
  let respuesta;
  try {
    respuesta = await fetch(conf.url, {
      method: "POST",
      headers: conf.headers,
      body: JSON.stringify({
        cliente: { nombre: registro.cliente, telefono: registro.clienteTelefono || null },
        diseno: {
          origenDisenoId: `DIS-${registro.id}`,
          descripcionPieza: registro.descripcion ? `${registro.diseno} · ${registro.descripcion}` : registro.diseno,
          pesoCera: envio.pesoCera,
          servicioId: envio.servicioId,
          metalId: envio.metalId,
          precioCliente: registro.precioCliente, // total todo incluido: el taller saca de aquí la cera
          archivoStlUrl: registro.archivoStlUrl || null,
          archivoStlNombre: registro.archivoStlNombre || null,
          imagenUrl: registro.imagenUrl || null,
          notas: envio.notas || null,
          fechaEntrega: registro.fechaEntrega || null, // fecha de entrega al cliente: va al OT y a su cuenta de cobro
          // Adelantos/abonos del cliente que todavía no están en el taller.
          pagos: registro.pagosCliente
            .filter((p) => !p.tallerPagoId)
            .map((p) => ({ ref: refPagoCliente(registro.id, p.id), fecha: p.fecha, monto: p.monto, tipo: p.tipo, medioPago: p.medioPago })),
        },
      }),
    });
  } catch (err) {
    console.error("Error contactando al taller:", err);
    throw new Error("No se pudo contactar al taller (dinar-3dwax)");
  }
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(datos.error || "El taller respondió con un error");
  // { ref, pagoId } -> { pagoClienteId, pagoId } para marcarlos aquí.
  datos.pagosTaller = (datos.pagos || [])
    .map((p) => ({ pagoClienteId: Number(String(p.ref).split("/PC-")[1]), pagoId: p.pagoId }))
    .filter((p) => p.pagoClienteId > 0 && p.pagoId > 0);
  return datos;
}

/** "DIS-12/PC-5": marca del pago 5 del registro 12 en las notas del pago del taller. */
export function refPagoCliente(registroId, pagoClienteId) {
  return `DIS-${registroId}/PC-${pagoClienteId}`;
}

/**
 * Estado de cobro en el taller de los registros ya enviados: { "DIS-12":
 * { otId, estado, precioTotal, pagado, saldo, pagos[] } }. Si el taller no
 * responde lanza error (el admin muestra los registros igual, sin ese dato).
 */
export async function obtenerCobrosTaller(registroIds) {
  if (registroIds.length === 0) return {};
  const conf = configuracionTaller();
  if (!conf) throw new Error("La integración con el taller no está configurada");
  const respuesta = await fetch(`${conf.url}?disenos=${registroIds.map((id) => `DIS-${id}`).join(",")}`, { headers: conf.headers });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(datos.error || "El taller respondió con un error");
  return datos.disenos || {};
}

/** Pago del cliente sobre un diseño que ya está en el taller: se guarda allá. */
export async function registrarPagoClienteEnTaller(registroId, pago) {
  const conf = configuracionTaller();
  if (!conf) throw new Error("La integración con el taller no está configurada");
  let respuesta;
  try {
    respuesta = await fetch(conf.url, {
      method: "POST",
      headers: conf.headers,
      body: JSON.stringify({ accion: "pago-diseno", origenDisenoId: `DIS-${registroId}`, pago }),
    });
  } catch (err) {
    throw new Error("No se pudo contactar al taller (dinar-3dwax)");
  }
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(datos.error || "El taller respondió con un error");
  return datos;
}
