import crypto from "node:crypto";
import { del } from "@vercel/blob";
import { handleUpload } from "@vercel/blob/client";
import {
  requiereAdmin,
  crearTokenSesion,
  establecerCookieSesion,
  borrarCookieSesion,
} from "../../lib/adminAuth.js";
import { esUrlDeNuestroBlob } from "../../lib/blob.js";
import { obtenerConfiguracion, actualizarConfiguracion } from "../../lib/configuracion.js";
import {
  listarProductos,
  obtenerProducto,
  crearProducto,
  actualizarProducto,
  eliminarProducto,
  normalizarCategoria,
  pedidosPendientesConReferencia,
} from "../../lib/productos.js";
import { validarProducto } from "../../lib/validarProducto.js";
import {
  listarPedidos,
  obtenerPedidoAdmin,
  actualizarEstadoPedido,
  guardarEstadoProduccion,
} from "../../lib/pedidos.js";
import {
  enviarAProduccion,
  obtenerOpcionesTaller,
  enviarDisenoAlTaller,
  obtenerCobrosTaller,
  registrarPagoClienteEnTaller,
} from "../../lib/produccion.js";
import {
  TIPOS_PAGO_REGISTRO,
  METODOS_PAGO_REGISTRO,
  TIPOS_PAGO_CLIENTE,
  MEDIOS_PAGO_CLIENTE,
  registrarPagoClienteLocal,
  eliminarPagoClienteLocal,
  listarRegistrosDiseno,
  resumenRegistrosDiseno,
  entregasPendientes,
  fechaEntregaVigente,
  obtenerRegistroDiseno,
  crearRegistroDiseno,
  actualizarRegistroDiseno,
  cambiarEstadoRegistro,
  marcarEnviadoAlTaller,
  eliminarRegistroDiseno,
  registrarPagoDeRegistro,
} from "../../lib/registrosDiseno.js";
import { urlAccesoTaller } from "../../lib/accesoTaller.js";
import { enviarComprobantePago } from "../../lib/correo.js";
import {
  listarTrabajadores,
  obtenerTrabajador,
  crearTrabajador,
  actualizarTrabajador,
  eliminarTrabajador,
} from "../../lib/trabajadores.js";
import {
  listarMateriales,
  obtenerMaterial,
  crearMaterial,
  actualizarMaterial,
  eliminarMaterial,
} from "../../lib/materiales.js";
import {
  listarPagos,
  listarPagosDeTrabajador,
  obtenerPago,
  crearPago,
  eliminarPago,
  actualizarFechaPago,
  actualizarPago,
} from "../../lib/pagos.js";
import {
  listarSolicitudesDiseno,
  contarSolicitudesNuevas,
  obtenerSolicitudDiseno,
  actualizarSolicitudDiseno,
  eliminarSolicitudDiseno,
  validarCambioSolicitud,
} from "../../lib/solicitudesDiseno.js";
import {
  listarGastos,
  obtenerGasto,
  crearGasto,
  actualizarGasto,
  eliminarGasto,
  validarGasto,
  MEDIOS_PAGO,
} from "../../lib/gastos.js";
import {
  listarVentasVitrina,
  obtenerVentaVitrina,
  crearVentaVitrina,
  actualizarVentaVitrina,
  eliminarVentaVitrina,
  validarVentaVitrina,
} from "../../lib/ventasVitrina.js";
import { validarRango, cargarMovimientosAdmin, calcularFinanzas } from "../../lib/finanzas.js";
import { generarInformeContador } from "../../lib/informeContador.js";

/**
 * Router único para /api/admin/:seccion. Vercel Hobby limita a 12
 * Serverless Functions por deploy; el catálogo ya tenía 16 endpoints
 * reales, así que los 11 de /admin (que antes eran archivos separados) se
 * consolidaron aquí. El id/referencia de un recurso puntual va por query
 * string (?id=, ?referencia=) en vez de un segmento extra de ruta: el
 * catch-all `[...route].js` de Vercel resultó no soportar de forma
 * confiable rutas de más de un segmento en este tipo de proyecto ("Other"
 * framework, sin Next.js) — se comprobó en producción, no solo en
 * `vercel dev`.
 */

function contraseñaValida(recibida) {
  const esperada = process.env.ADMIN_PASSWORD;
  if (!esperada) throw new Error("ADMIN_PASSWORD no está configurada");
  const a = Buffer.from(String(recibida || ""));
  const b = Buffer.from(esperada);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function manejarLogin(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  try {
    const { password } = req.body || {};
    if (!contraseñaValida(password)) {
      res.status(401).json({ error: "Contraseña incorrecta" });
      return;
    }
    establecerCookieSesion(req, res, crearTokenSesion());
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Error en login de admin:", err);
    res.status(500).json({ error: "No se pudo iniciar sesión" });
  }
}

async function manejarLogout(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  borrarCookieSesion(req, res);
  res.status(200).json({ ok: true });
}

function validarConfiguracionBody(body) {
  const errores = [];
  const datos = {};

  datos.whatsappNumero = String(body.whatsappNumero || "").replace(/[^0-9]/g, "");
  if (datos.whatsappNumero.length < 10) errores.push("El número de WhatsApp no es válido");

  datos.divisorPesoOro18k = Number(body.divisorPesoOro18k);
  if (!Number.isFinite(datos.divisorPesoOro18k) || datos.divisorPesoOro18k <= 0) {
    errores.push("El divisor debe ser un número mayor a 0");
  }

  datos.precioPorGramoCera = Number(body.precioPorGramoCera);
  if (!Number.isFinite(datos.precioPorGramoCera) || datos.precioPorGramoCera <= 0) {
    errores.push("El precio por gramo debe ser un número mayor a 0");
  }

  datos.bancoNombre = String(body.bancoNombre || "").trim();
  if (!datos.bancoNombre) errores.push("El nombre del banco es obligatorio");

  datos.bancoTipoCuenta = String(body.bancoTipoCuenta || "").trim();
  if (!datos.bancoTipoCuenta) errores.push("El tipo de cuenta es obligatorio");

  datos.bancoNumeroCuenta = String(body.bancoNumeroCuenta || "").trim();
  if (!datos.bancoNumeroCuenta) errores.push("El número de cuenta es obligatorio");

  datos.bancoTitular = String(body.bancoTitular || "").trim();
  if (!datos.bancoTitular) errores.push("El titular de la cuenta es obligatorio");

  datos.bancoDocumento = String(body.bancoDocumento || "").trim();
  if (!datos.bancoDocumento) errores.push("El documento del titular es obligatorio");

  datos.bannerImagenes = Array.isArray(body.bannerImagenes)
    ? body.bannerImagenes.map((u) => String(u || "").trim()).filter(Boolean)
    : [];

  return { datos, errores };
}

async function manejarConfiguracion(req, res) {
  if (!requiereAdmin(req, res)) return;

  if (req.method === "GET") {
    try {
      const configuracion = await obtenerConfiguracion();
      res.status(200).json(configuracion);
    } catch (err) {
      console.error("Error obteniendo configuración:", err);
      res.status(500).json({ error: "No se pudo cargar la configuración" });
    }
    return;
  }

  if (req.method === "PUT") {
    try {
      const { datos, errores } = validarConfiguracionBody(req.body || {});
      if (errores.length > 0) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      await actualizarConfiguracion(datos);
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error actualizando configuración:", err);
      res.status(500).json({ error: "No se pudo guardar la configuración" });
    }
    return;
  }

  res.status(405).json({ error: "Método no permitido" });
}

async function manejarBorrarImagen(req, res) {
  if (!requiereAdmin(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  try {
    const { url } = req.body || {};
    if (!esUrlDeNuestroBlob(url)) {
      res.status(400).json({ error: "URL inválida" });
      return;
    }
    await del(url);
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Error borrando imagen:", err);
    res.status(500).json({ error: "No se pudo borrar la imagen" });
  }
}

/**
 * Genera un token de subida para que el navegador suba el archivo
 * directo a Vercel Blob, sin pasar por esta función. Es el reemplazo del
 * viejo flujo JSON+base64 (que llevaba el archivo dentro del body de la
 * petición): Vercel limita el body de una función a 4.5 MB, así que
 * cualquier imagen/STL codificado en base64 arriba de ~3.2 MB fallaba con
 * 413, aunque el mensaje dijera "máx. 8/20 MB". Subiendo directo a Blob
 * ese límite no aplica.
 */
async function manejarUploadToken(req, res) {
  if (!requiereAdmin(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  try {
    const jsonResponse = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayloadJson) => {
        let contexto = "";
        try {
          contexto = clientPayloadJson ? JSON.parse(clientPayloadJson).contexto : "";
        } catch {
          contexto = "";
        }

        if (contexto === "stl") {
          if (!/\.stl$/i.test(pathname)) throw new Error("El archivo debe tener extensión .stl");
          return { maximumSizeInBytes: 200 * 1024 * 1024 };
        }

        // Archivos terminados de una solicitud de diseño (página
        // admin/solicitud.html): STL/3DM no tienen un content-type fijo
        // entre navegadores, así que se valida por extensión.
        if (contexto === "entregable") {
          if (!/^solicitudes-diseno\/entregables\//.test(pathname)) throw new Error("Ruta de destino inválida");
          if (!/\.(stl|3dm|obj|jpe?g|png|webp|pdf|mp4|mov|zip)$/i.test(pathname)) {
            throw new Error("Formato no permitido (usa STL, 3DM, OBJ, JPG, PNG, WEBP, PDF, MP4, MOV o ZIP)");
          }
          return { maximumSizeInBytes: 200 * 1024 * 1024, addRandomSuffix: true };
        }

        return {
          allowedContentTypes: ["image/jpeg", "image/png", "image/webp"],
          maximumSizeInBytes: 20 * 1024 * 1024,
        };
      },
    });
    res.status(200).json(jsonResponse);
  } catch (err) {
    console.error("Error generando token de subida:", err);
    res.status(400).json({ error: err.message || "No se pudo generar el token de subida" });
  }
}

async function manejarProductos(req, res) {
  if (!requiereAdmin(req, res)) return;

  const referenciaQuery = req.query.referencia;

  if (!referenciaQuery) {
    if (req.method === "GET") {
      try {
        const productos = await listarProductos();
        res.status(200).json(productos);
      } catch (err) {
        console.error("Error listando productos (admin):", err);
        res.status(500).json({ error: "No se pudo cargar el catálogo" });
      }
      return;
    }

    if (req.method === "POST") {
      try {
        const { datos, errores } = validarProducto(req.body || {});
        if (errores.length > 0) {
          res.status(400).json({ error: errores.join(". ") });
          return;
        }

        const existente = await obtenerProducto(datos.referencia);
        if (existente) {
          res.status(409).json({ error: `Ya existe un producto con la referencia ${datos.referencia}` });
          return;
        }

        await crearProducto(await normalizarCategoria(datos));
        res.status(201).json({ ok: true, referencia: datos.referencia });
      } catch (err) {
        console.error("Error creando producto:", err);
        res.status(500).json({ error: "No se pudo crear el producto" });
      }
      return;
    }

    res.status(405).json({ error: "Método no permitido" });
    return;
  }

  const referencia = String(referenciaQuery || "").toUpperCase();

  if (req.method === "GET") {
    try {
      const producto = await obtenerProducto(referencia);
      if (!producto) {
        res.status(404).json({ error: "Producto no encontrado" });
        return;
      }
      res.status(200).json(producto);
    } catch (err) {
      console.error("Error obteniendo producto:", err);
      res.status(500).json({ error: "No se pudo cargar el producto" });
    }
    return;
  }

  if (req.method === "PUT") {
    try {
      const existente = await obtenerProducto(referencia);
      if (!existente) {
        res.status(404).json({ error: "Producto no encontrado" });
        return;
      }

      // Sin referencia en el cuerpo (un admin con la página vieja en caché) se conserva la actual.
      const { datos, errores } = validarProducto(
        { referencia, ...(req.body || {}) },
        { referenciaActual: referencia }
      );
      if (errores.length > 0) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }

      if (datos.referencia !== referencia) {
        if (await obtenerProducto(datos.referencia)) {
          res.status(409).json({ error: `Ya existe un producto con la referencia ${datos.referencia}` });
          return;
        }
        const pendientes = await pedidosPendientesConReferencia(referencia);
        if (pendientes.length > 0) {
          res.status(409).json({
            error: `No se puede cambiar la referencia: ${referencia} está en ${pendientes.length === 1 ? "el pedido" : "los pedidos"} ${pendientes.join(", ")}, que aún no se ${pendientes.length === 1 ? "envió" : "enviaron"} al taller. Cámbiala después de aprobar o rechazar ${pendientes.length === 1 ? "ese pedido" : "esos pedidos"}.`,
          });
          return;
        }
      }

      await actualizarProducto(referencia, await normalizarCategoria(datos));
      res.status(200).json({ ok: true, referencia: datos.referencia });
    } catch (err) {
      if (err?.code === "23505") {
        res.status(409).json({ error: "Ya existe un producto con esa referencia" });
        return;
      }
      console.error("Error actualizando producto:", err);
      res.status(500).json({ error: "No se pudo actualizar el producto" });
    }
    return;
  }

  if (req.method === "DELETE") {
    try {
      const producto = await obtenerProducto(referencia);
      await eliminarProducto(referencia);

      // Limpieza del storage: nunca debe bloquear la respuesta si falla.
      if (producto) {
        const archivos = [...(producto.imagenes || []), producto.modeloStl].filter(esUrlDeNuestroBlob);
        await Promise.all(
          archivos.map((url) => del(url).catch((err) => console.error("No se pudo borrar archivo:", url, err)))
        );
      }

      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error eliminando producto:", err);
      res.status(500).json({ error: "No se pudo eliminar el producto" });
    }
    return;
  }

  res.status(405).json({ error: "Método no permitido" });
}

async function manejarPedidos(req, res) {
  if (!requiereAdmin(req, res)) return;

  const idQuery = req.query.id;

  if (!idQuery) {
    if (req.method !== "GET") {
      res.status(405).json({ error: "Método no permitido" });
      return;
    }
    try {
      const pedidos = await listarPedidos();
      res.status(200).json(pedidos);
    } catch (err) {
      console.error("Error listando pedidos:", err);
      res.status(500).json({ error: "No se pudo cargar el listado de pedidos" });
    }
    return;
  }

  const id = String(idQuery || "");

  if (req.method !== "PUT") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }

  const ESTADOS_VALIDOS = ["pendiente", "aprobado", "rechazado"];

  try {
    const estado = String((req.body || {}).estado || "");
    if (!ESTADOS_VALIDOS.includes(estado)) {
      res.status(400).json({ error: `El estado debe ser uno de: ${ESTADOS_VALIDOS.join(", ")}` });
      return;
    }

    const pedido = await obtenerPedidoAdmin(id);
    if (!pedido) {
      res.status(404).json({ error: "Pedido no encontrado" });
      return;
    }

    await actualizarEstadoPedido(id, estado);

    let produccion = null;
    if (estado === "aprobado") {
      produccion = await enviarAProduccion(pedido);
      await guardarEstadoProduccion(id, produccion);
    }

    res.status(200).json({ ok: true, produccion });
  } catch (err) {
    console.error("Error actualizando pedido:", err);
    res.status(500).json({ error: "No se pudo actualizar el pedido" });
  }
}

function validarTrabajadorBody(body) {
  const errores = [];
  const datos = {};

  datos.nombre = String(body.nombre || "").trim();
  if (!datos.nombre) errores.push("El nombre es obligatorio");

  datos.rol = String(body.rol || "Diseñador").trim();
  datos.telefono = String(body.telefono || "").trim();
  datos.tipoDocumento = String(body.tipoDocumento || "CC").trim();
  datos.documento = String(body.documento || "").trim();
  datos.correo = String(body.correo || "").trim();
  datos.direccion = String(body.direccion || "").trim();
  datos.fotoUrl = String(body.fotoUrl || "").trim();
  datos.bancoNombre = String(body.bancoNombre || "").trim();
  datos.bancoNumeroCuenta = String(body.bancoNumeroCuenta || "").trim();
  datos.bancoTipoCuenta = String(body.bancoTipoCuenta || "Ahorros").trim();
  datos.notas = String(body.notas || "").trim();
  datos.activo = body.activo !== false;

  return { datos, errores };
}

async function manejarTrabajadores(req, res) {
  if (!requiereAdmin(req, res)) return;

  const idQuery = req.query.id;

  if (!idQuery) {
    if (req.method === "GET") {
      try {
        res.status(200).json(await listarTrabajadores());
      } catch (err) {
        console.error("Error listando trabajadores:", err);
        res.status(500).json({ error: "No se pudo cargar el listado de trabajadores" });
      }
      return;
    }

    if (req.method === "POST") {
      try {
        const { datos, errores } = validarTrabajadorBody(req.body || {});
        if (errores.length > 0) {
          res.status(400).json({ error: errores.join(". ") });
          return;
        }
        const id = await crearTrabajador(datos);
        res.status(201).json({ ok: true, id });
      } catch (err) {
        console.error("Error creando trabajador:", err);
        res.status(500).json({ error: "No se pudo crear el trabajador" });
      }
      return;
    }

    res.status(405).json({ error: "Método no permitido" });
    return;
  }

  const id = Number(idQuery);

  if (req.method === "GET") {
    try {
      const trabajador = await obtenerTrabajador(id);
      if (!trabajador) {
        res.status(404).json({ error: "Trabajador no encontrado" });
        return;
      }
      res.status(200).json(trabajador);
    } catch (err) {
      console.error("Error obteniendo trabajador:", err);
      res.status(500).json({ error: "No se pudo cargar el colaborador" });
    }
    return;
  }

  if (req.method === "PUT") {
    try {
      const existente = await obtenerTrabajador(id);
      if (!existente) {
        res.status(404).json({ error: "Trabajador no encontrado" });
        return;
      }
      const { datos, errores } = validarTrabajadorBody(req.body || {});
      if (errores.length > 0) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      await actualizarTrabajador(id, datos);

      // Se reemplazó la foto: la anterior queda huérfana en Blob si no se borra.
      if (existente.fotoUrl && existente.fotoUrl !== datos.fotoUrl && esUrlDeNuestroBlob(existente.fotoUrl)) {
        del(existente.fotoUrl).catch((err) => console.error("No se pudo borrar foto anterior:", existente.fotoUrl, err));
      }
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error actualizando trabajador:", err);
      res.status(500).json({ error: "No se pudo actualizar el trabajador" });
    }
    return;
  }

  if (req.method === "DELETE") {
    try {
      const trabajador = await obtenerTrabajador(id);
      if (!trabajador) {
        res.status(404).json({ error: "El colaborador no existe" });
        return;
      }
      const { eliminado, pagos, registros } = await eliminarTrabajador(id);
      if (!eliminado && pagos === 0 && registros > 0) {
        res.status(409).json({
          error: `No se puede eliminar: tiene ${registros} diseño${registros === 1 ? "" : "s"} en Registros diseñadores. Si ya no trabaja con ustedes, usa "Ocultar colaborador".`,
        });
        return;
      }
      if (!eliminado) {
        res.status(409).json({
          error: `No se puede eliminar: tiene ${pagos} pago${pagos === 1 ? "" : "s"} registrado${pagos === 1 ? "" : "s"} y se borrarían de Finanzas. Si ya no trabaja con ustedes, usa "Ocultar colaborador": deja de verse en la lista, sus pagos se conservan y se puede reactivar.`,
        });
        return;
      }

      // Igual que con las imágenes de producto: nunca debe bloquear la
      // respuesta si falla el borrado del archivo en Blob.
      if (trabajador.fotoUrl && esUrlDeNuestroBlob(trabajador.fotoUrl)) {
        del(trabajador.fotoUrl).catch((err) => console.error("No se pudo borrar foto:", trabajador.fotoUrl, err));
      }

      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error eliminando trabajador:", err);
      res.status(500).json({ error: "No se pudo eliminar el trabajador" });
    }
    return;
  }

  res.status(405).json({ error: "Método no permitido" });
}

function validarMaterialBody(body) {
  const errores = [];
  const datos = {};

  datos.nombre = String(body.nombre || "").trim();
  if (!datos.nombre) errores.push("El nombre del material es obligatorio");

  // 0 = cantidad sin dato (compras importadas del Excel que no la traían).
  datos.cantidad = Number(body.cantidad);
  if (!Number.isFinite(datos.cantidad) || datos.cantidad < 0) {
    errores.push("La cantidad debe ser un número mayor o igual a 0");
  }

  datos.unidad = String(body.unidad || "g").trim();

  datos.costoTotal = Number(body.costoTotal);
  if (!Number.isFinite(datos.costoTotal) || datos.costoTotal < 0) {
    errores.push("El costo total debe ser un número mayor o igual a 0");
  }

  datos.proveedor = String(body.proveedor || "").trim();
  datos.fecha = String(body.fecha || "").trim() || new Date().toISOString().slice(0, 10);
  datos.notas = String(body.notas || "").trim();

  // Un admin con la página vieja en caché no manda estos campos: no se los borra.
  datos.esCera = body.esCera === undefined ? null : body.esCera === true;
  datos.medioPago = body.medioPago === undefined ? null : String(body.medioPago);
  if (datos.medioPago !== null && !MEDIOS_PAGO.includes(datos.medioPago)) errores.push("Medio de pago inválido");

  return { datos, errores };
}

async function manejarMateriales(req, res) {
  if (!requiereAdmin(req, res)) return;

  const idQuery = req.query.id;

  if (!idQuery) {
    if (req.method === "GET") {
      try {
        res.status(200).json(await listarMateriales());
      } catch (err) {
        console.error("Error listando materiales:", err);
        res.status(500).json({ error: "No se pudo cargar el registro de materiales" });
      }
      return;
    }

    if (req.method === "POST") {
      try {
        const { datos, errores } = validarMaterialBody(req.body || {});
        if (errores.length > 0) {
          res.status(400).json({ error: errores.join(". ") });
          return;
        }
        const id = await crearMaterial({
          ...datos,
          esCera: datos.esCera ?? false,
          medioPago: datos.medioPago ?? "sin_dato",
        });
        res.status(201).json({ ok: true, id });
      } catch (err) {
        console.error("Error creando registro de material:", err);
        res.status(500).json({ error: "No se pudo registrar el material" });
      }
      return;
    }

    res.status(405).json({ error: "Método no permitido" });
    return;
  }

  const id = Number(idQuery);

  if (req.method === "PUT") {
    try {
      const existente = await obtenerMaterial(id);
      if (!existente) {
        res.status(404).json({ error: "Registro no encontrado" });
        return;
      }
      const { datos, errores } = validarMaterialBody(req.body || {});
      if (errores.length > 0) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      await actualizarMaterial(id, {
        ...datos,
        esCera: datos.esCera ?? existente.esCera,
        medioPago: datos.medioPago ?? existente.medioPago,
      });
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error actualizando registro de material:", err);
      res.status(500).json({ error: "No se pudo actualizar el registro" });
    }
    return;
  }

  if (req.method === "DELETE") {
    try {
      await eliminarMaterial(id);
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error eliminando registro de material:", err);
      res.status(500).json({ error: "No se pudo eliminar el registro" });
    }
    return;
  }

  res.status(405).json({ error: "Método no permitido" });
}

function validarPagoBody(body) {
  const errores = [];
  const datos = {};

  datos.trabajadorId = Number(body.trabajadorId);
  if (!Number.isFinite(datos.trabajadorId) || datos.trabajadorId <= 0) {
    errores.push("Debes seleccionar un trabajador");
  }

  datos.concepto = String(body.concepto || "").trim();
  if (!datos.concepto) errores.push("El concepto del pago es obligatorio");

  datos.monto = Number(body.monto);
  if (!Number.isFinite(datos.monto) || datos.monto <= 0) {
    errores.push("El monto debe ser un número mayor a 0");
  }

  datos.fecha = String(body.fecha || "").trim() || new Date().toISOString().slice(0, 10);
  datos.metodoPago = String(body.metodoPago || "Transferencia").trim();
  datos.notas = String(body.notas || "").trim();

  return { datos, errores };
}

async function manejarPagos(req, res) {
  if (!requiereAdmin(req, res)) return;

  const idQuery = req.query.id;

  if (!idQuery) {
    if (req.method === "GET") {
      try {
        // ?trabajadorId= filtra al historial de un solo colaborador (su
        // perfil); sin el param, es el listado completo de /admin/pagos.
        const trabajadorIdQuery = req.query.trabajadorId;
        if (trabajadorIdQuery && !(Number.isInteger(Number(trabajadorIdQuery)) && Number(trabajadorIdQuery) > 0)) {
          res.status(400).json({ error: "trabajadorId inválido" });
          return;
        }
        const pagos = trabajadorIdQuery
          ? await listarPagosDeTrabajador(Number(trabajadorIdQuery))
          : await listarPagos();
        res.status(200).json(pagos);
      } catch (err) {
        console.error("Error listando pagos:", err);
        res.status(500).json({ error: "No se pudo cargar el listado de pagos" });
      }
      return;
    }

    if (req.method === "POST") {
      try {
        const { datos, errores } = validarPagoBody(req.body || {});
        if (errores.length > 0) {
          res.status(400).json({ error: errores.join(". ") });
          return;
        }
        const existente = await obtenerTrabajador(datos.trabajadorId);
        if (!existente) {
          res.status(400).json({ error: "El trabajador seleccionado no existe" });
          return;
        }
        const id = await crearPago(datos);
        res.status(201).json({ ok: true, id });
      } catch (err) {
        console.error("Error creando pago:", err);
        res.status(500).json({ error: "No se pudo registrar el pago" });
      }
      return;
    }

    res.status(405).json({ error: "Método no permitido" });
    return;
  }

  const id = Number(idQuery);

  if (req.method === "GET") {
    try {
      const pago = await obtenerPago(id);
      if (!pago) {
        res.status(404).json({ error: "Pago no encontrado" });
        return;
      }
      res.status(200).json(pago);
    } catch (err) {
      console.error("Error obteniendo pago:", err);
      res.status(500).json({ error: "No se pudo cargar el pago" });
    }
    return;
  }

  if (req.method === "DELETE") {
    try {
      const existente = await obtenerPago(id);
      if (!existente) {
        res.status(404).json({ error: "Pago no encontrado" });
        return;
      }
      await eliminarPago(id);
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error eliminando pago:", err);
      res.status(500).json({ error: "No se pudo eliminar el pago" });
    }
    return;
  }

  // Editar el pago (desde el perfil del colaborador). El colaborador no se
  // cambia: si quedó a nombre de otro, se elimina y se registra de nuevo.
  if (req.method === "PUT") {
    const body = req.body || {};
    const errores = [];
    const datos = {
      concepto: String(body.concepto || "").trim(),
      monto: Number(body.monto),
      fecha: String(body.fecha || "").trim() || null,
      metodoPago: String(body.metodoPago || "Transferencia").trim(),
      notas: String(body.notas || "").trim(),
    };
    if (!datos.concepto) errores.push("El concepto del pago es obligatorio");
    if (!Number.isFinite(datos.monto) || datos.monto <= 0) errores.push("El monto debe ser un número mayor a 0");
    if (datos.fecha && !(/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha) && !Number.isNaN(Date.parse(datos.fecha)))) errores.push("Fecha inválida");
    if (errores.length) {
      res.status(400).json({ error: errores.join(". ") });
      return;
    }
    try {
      const r = await actualizarPago(id, datos);
      if (!r.ok && r.motivo === "no_existe") {
        res.status(404).json({ error: "Pago no encontrado" });
        return;
      }
      if (!r.ok) {
        res.status(409).json({
          error: `Este pago es de un registro de diseño: con los demás pagos, el monto no puede pasar de ${formatearPesos(r.maximo)} (el valor del diseño).`,
        });
        return;
      }
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error actualizando pago:", err);
      res.status(500).json({ error: "No se pudo guardar el pago" });
    }
    return;
  }

  // Solo la fecha: para ponérsela a un pago que quedó "Sin fecha".
  if (req.method === "PATCH") {
    const fecha = String((req.body || {}).fecha || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) {
      res.status(400).json({ error: "Fecha inválida" });
      return;
    }
    try {
      if (!(await actualizarFechaPago(id, fecha))) {
        res.status(404).json({ error: "Pago no encontrado" });
        return;
      }
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("Error actualizando fecha del pago:", err);
      res.status(500).json({ error: "No se pudo guardar la fecha" });
    }
    return;
  }

  res.status(405).json({ error: "Método no permitido" });
}

async function manejarAccesoTaller(req, res) {
  if (!requiereAdmin(req, res)) return;
  if (req.method !== "GET") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  try {
    res.status(200).json({ url: urlAccesoTaller() });
  } catch (err) {
    console.error("Error generando acceso al taller:", err);
    res.status(500).json({ error: "No se pudo generar el acceso al taller" });
  }
}

/**
 * Trae las estadísticas del taller (dinar-3dwax) para mostrarlas en el
 * dashboard del admin junto a las del catálogo. Mismo secreto compartido
 * que ya usa lib/produccion.js para enviar pedidos→OT, aquí en sentido
 * contrario (lectura).
 */
// Las estadísticas vienen de otro proyecto (dinar-3dwax) y tardan ~1s: se
// guardan 60s en memoria de la instancia (Vercel reusa instancias entre
// peticiones), así volver al Inicio del admin no espera al taller de nuevo.
// Son cifras agregadas del mes, un minuto de atraso no cambia nada.
const CACHE_ESTADISTICAS_MS = 60 * 1000;
let cacheEstadisticasTaller = { datos: null, hasta: 0 };

async function manejarEstadisticasTaller(req, res) {
  if (!requiereAdmin(req, res)) return;
  if (req.method !== "GET") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  if (!process.env.DINAR3DWAX_API_URL || !process.env.CATALOGO_INTEGRACION_SECRET) {
    res.status(500).json({ error: "La integración con el taller no está configurada" });
    return;
  }
  if (cacheEstadisticasTaller.datos && Date.now() < cacheEstadisticasTaller.hasta) {
    res.status(200).json(cacheEstadisticasTaller.datos);
    return;
  }
  try {
    const respuesta = await fetch(`${process.env.DINAR3DWAX_API_URL}/api/estadisticas-externas`, {
      headers: { "x-integracion-secret": process.env.CATALOGO_INTEGRACION_SECRET },
    });
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      res.status(502).json({ error: datos.error || "El taller respondió con un error" });
      return;
    }
    cacheEstadisticasTaller = { datos, hasta: Date.now() + CACHE_ESTADISTICAS_MS };
    res.status(200).json(datos);
  } catch (err) {
    console.error("Error obteniendo estadísticas del taller:", err);
    res.status(502).json({ error: "No se pudo contactar al taller (dinar-3dwax)" });
  }
}

async function manejarGastos(req, res) {
  if (!requiereAdmin(req, res)) return;

  const idQuery = req.query.id;

  try {
    if (!idQuery) {
      if (req.method === "GET") {
        res.status(200).json(await listarGastos());
        return;
      }
      if (req.method === "POST") {
        const { datos, errores } = validarGasto(req.body || {});
        if (errores.length > 0) {
          res.status(400).json({ error: errores.join(". ") });
          return;
        }
        res.status(201).json({ ok: true, id: await crearGasto(datos) });
        return;
      }
      res.status(405).json({ error: "Método no permitido" });
      return;
    }

    const id = Number(idQuery);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Id inválido" });
      return;
    }
    const existente = await obtenerGasto(id);
    if (!existente) {
      res.status(404).json({ error: "Gasto no encontrado" });
      return;
    }

    if (req.method === "GET") {
      res.status(200).json(existente);
      return;
    }
    if (req.method === "PUT") {
      const { datos, errores } = validarGasto(req.body || {});
      if (errores.length > 0) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      await actualizarGasto(id, datos);
      res.status(200).json({ ok: true });
      return;
    }
    if (req.method === "DELETE") {
      await eliminarGasto(id);
      res.status(200).json({ ok: true });
      return;
    }
    res.status(405).json({ error: "Método no permitido" });
  } catch (err) {
    console.error("Error gestionando gastos:", err);
    res.status(500).json({ error: "No se pudo completar la acción sobre el gasto" });
  }
}

async function manejarVentasVitrina(req, res) {
  if (!requiereAdmin(req, res)) return;

  const idQuery = req.query.id;

  try {
    if (!idQuery) {
      if (req.method === "GET") {
        res.status(200).json(await listarVentasVitrina());
        return;
      }
      if (req.method === "POST") {
        const { datos, errores } = validarVentaVitrina(req.body || {});
        if (errores.length > 0) {
          res.status(400).json({ error: errores.join(". ") });
          return;
        }
        res.status(201).json({ ok: true, id: await crearVentaVitrina(datos) });
        return;
      }
      res.status(405).json({ error: "Método no permitido" });
      return;
    }

    const id = Number(idQuery);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Id inválido" });
      return;
    }
    const existente = await obtenerVentaVitrina(id);
    if (!existente) {
      res.status(404).json({ error: "Venta no encontrada" });
      return;
    }

    if (req.method === "GET") {
      res.status(200).json(existente);
      return;
    }
    if (req.method === "PUT") {
      const { datos, errores } = validarVentaVitrina(req.body || {});
      if (errores.length > 0) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      await actualizarVentaVitrina(id, datos);
      res.status(200).json({ ok: true });
      return;
    }
    if (req.method === "DELETE") {
      await eliminarVentaVitrina(id);
      res.status(200).json({ ok: true });
      return;
    }
    res.status(405).json({ error: "Método no permitido" });
  } catch (err) {
    console.error("Error gestionando ventas de vitrina:", err);
    res.status(500).json({ error: "No se pudo completar la acción sobre la venta" });
  }
}

/** Ventas, cera y cobros del taller por día, para el rango pedido (ver manejarFinanzas y manejarInformeContador). */
async function obtenerFinanzasDelTaller(desde, hasta) {
  if (!process.env.DINAR3DWAX_API_URL || !process.env.CATALOGO_INTEGRACION_SECRET) {
    return { taller: null, errorTaller: "La integración con el taller no está configurada" };
  }
  try {
    const url = `${process.env.DINAR3DWAX_API_URL}/api/estadisticas-externas?desde=${desde}&hasta=${hasta}`;
    const respuesta = await fetch(url, { headers: { "x-integracion-secret": process.env.CATALOGO_INTEGRACION_SECRET } });
    const datos = await respuesta.json().catch(() => ({}));
    if (respuesta.ok && datos.finanzas) return { taller: datos.finanzas, errorTaller: null };
    return { taller: null, errorTaller: datos.error || "El taller todavía no envía las cifras por rango de fechas" };
  } catch (err) {
    console.error("Error obteniendo finanzas del taller:", err);
    return { taller: null, errorTaller: "No se pudo contactar al taller (dinar-3dwax)" };
  }
}

/** Un renglón por pago del taller en el rango pedido (cliente, OT, monto,
 * fecha y medio de pago), para la tabla "Pedidos del taller" del admin. */
async function obtenerPedidosTaller(desde, hasta) {
  if (!process.env.DINAR3DWAX_API_URL || !process.env.CATALOGO_INTEGRACION_SECRET) {
    return { pedidos: null, error: "La integración con el taller no está configurada" };
  }
  try {
    const url = `${process.env.DINAR3DWAX_API_URL}/api/estadisticas-externas?detalle=1&desde=${desde}&hasta=${hasta}`;
    const respuesta = await fetch(url, { headers: { "x-integracion-secret": process.env.CATALOGO_INTEGRACION_SECRET } });
    const datos = await respuesta.json().catch(() => ({}));
    if (respuesta.ok && datos.pagos) return { pedidos: datos.pagos, error: null };
    return { pedidos: null, error: datos.error || "El taller todavía no envía el detalle de pedidos" };
  } catch (err) {
    console.error("Error obteniendo los pedidos del taller:", err);
    return { pedidos: null, error: "No se pudo contactar al taller (dinar-3dwax)" };
  }
}

/** Tabla "Pedidos del taller": un renglón por pago, con su cliente, OT,
 * valor, fecha y medio de pago, para el rango de fechas pedido. */
async function manejarPedidosTaller(req, res) {
  if (!requiereAdmin(req, res)) return;
  if (req.method !== "GET") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  const { desde, hasta } = req.query;
  const errorRango = validarRango(desde, hasta);
  if (errorRango) {
    res.status(400).json({ error: errorRango });
    return;
  }
  const { pedidos, error } = await obtenerPedidosTaller(desde, hasta);
  res.status(200).json({ pedidos: pedidos ?? [], error });
}

/**
 * Flujo de caja y rentabilidad (ver lib/finanzas.js). Ventas, cera y cobros
 * vienen del taller (por día, en el rango pedido); lo demás de este admin.
 * Si el taller no responde se devuelve igual lo de aquí, marcado con
 * tallerDisponible: false, para que el dashboard avise en vez de fallar.
 */
async function manejarFinanzas(req, res) {
  if (!requiereAdmin(req, res)) return;
  if (req.method !== "GET") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  const { desde, hasta } = req.query;
  const errorRango = validarRango(desde, hasta);
  if (errorRango) {
    res.status(400).json({ error: errorRango });
    return;
  }

  const { taller, errorTaller } = await obtenerFinanzasDelTaller(desde, hasta);

  try {
    const admin = await cargarMovimientosAdmin(desde, hasta);
    res.status(200).json({ ...calcularFinanzas({ desde, hasta, admin, taller }), errorTaller });
  } catch (err) {
    console.error("Error calculando finanzas:", err);
    res.status(500).json({ error: "No se pudieron calcular las finanzas" });
  }
}

/**
 * Informe en Excel para el contador: el mismo cálculo de Finanzas, más el
 * detalle de cada movimiento (gasto, pago a colaborador, compra de material
 * y pedido del catálogo) para que se pueda cuadrar cuenta por cuenta. Las
 * ventas y cobros del taller solo llegan por día (es lo más fino que expone
 * /api/estadisticas-externas), no por OT individual.
 */
async function manejarInformeContador(req, res) {
  if (!requiereAdmin(req, res)) return;
  if (req.method !== "GET") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  const { desde, hasta } = req.query;
  const errorRango = validarRango(desde, hasta);
  if (errorRango) {
    res.status(400).json({ error: errorRango });
    return;
  }

  try {
    const { taller, errorTaller } = await obtenerFinanzasDelTaller(desde, hasta);
    const admin = await cargarMovimientosAdmin(desde, hasta);
    const finanzas = calcularFinanzas({ desde, hasta, admin, taller });
    const buffer = await generarInformeContador({ finanzas, admin, errorTaller });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="informe-contador_${desde}_a_${hasta}.xlsx"`);
    res.status(200).send(buffer);
  } catch (err) {
    console.error("Error generando el informe para el contador:", err);
    res.status(500).json({ error: "No se pudo generar el informe" });
  }
}

/**
 * Envío del comprobante por correo: es una acción puntual que el admin
 * dispara a mano desde el comprobante (no automática al crear el pago),
 * para que decida caso a caso si el colaborador lo necesita por correo.
 */
async function manejarEnviarComprobante(req, res) {
  if (!requiereAdmin(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  try {
    const pagoId = Number((req.body || {}).pagoId);
    if (!pagoId) {
      res.status(400).json({ error: "Falta indicar el pago a enviar" });
      return;
    }
    const pago = await obtenerPago(pagoId);
    if (!pago) {
      res.status(404).json({ error: "Pago no encontrado" });
      return;
    }
    await enviarComprobantePago(pago);
    res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Error enviando comprobante por correo:", err);
    res.status(500).json({ error: err.message || "No se pudo enviar el comprobante" });
  }
}

async function manejarSolicitudes(req, res) {
  if (!requiereAdmin(req, res)) return;

  const idQuery = req.query.id;

  if (!idQuery) {
    if (req.method === "GET" && req.query.resumen === "nuevas") {
      try {
        res.status(200).json({ nuevas: await contarSolicitudesNuevas() });
      } catch (err) {
        console.error("Error contando solicitudes nuevas:", err);
        res.status(500).json({ error: "No se pudo contar las solicitudes" });
      }
      return;
    }
    if (req.method === "GET") {
      try {
        res.status(200).json(await listarSolicitudesDiseno());
      } catch (err) {
        console.error("Error listando solicitudes de diseño:", err);
        res.status(500).json({ error: "No se pudieron cargar las solicitudes" });
      }
      return;
    }
    res.status(405).json({ error: "Método no permitido" });
    return;
  }

  const id = Number(idQuery);

  // Borra de Blob archivos que ya no usa ninguna solicitud. Si falla no se
  // revierte el cambio en la base: solo queda un archivo huérfano.
  async function borrarDeBlob(urls) {
    for (const url of urls) {
      if (!esUrlDeNuestroBlob(url)) continue;
      try {
        await del(url);
      } catch (err) {
        console.error("No se pudo borrar un archivo de solicitud de Blob:", url, err);
      }
    }
  }

  try {
    const existente = await obtenerSolicitudDiseno(id);
    if (!existente) {
      res.status(404).json({ error: "Solicitud no encontrada" });
      return;
    }

    if (req.method === "GET") {
      res.status(200).json(existente);
      return;
    }

    if (req.method === "PUT") {
      const { datos, errores } = validarCambioSolicitud(req.body || {}, existente);
      if (errores.length > 0) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      await actualizarSolicitudDiseno(id, datos);
      const urlsNuevas = new Set(datos.entregables.map((e) => e.url));
      await borrarDeBlob(existente.entregables.map((e) => e.url).filter((url) => !urlsNuevas.has(url)));
      res.status(200).json(await obtenerSolicitudDiseno(id));
      return;
    }

    if (req.method === "DELETE") {
      await eliminarSolicitudDiseno(id);
      await borrarDeBlob([existente.archivoUrl, ...existente.entregables.map((e) => e.url)]);
      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: "Método no permitido" });
  } catch (err) {
    console.error("Error gestionando solicitud de diseño:", err);
    res.status(500).json({ error: "No se pudo completar la acción" });
  }
}

/* ===== Registros diseñadores ===== */

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const esFechaValida = (f) => FECHA_RE.test(f) && !Number.isNaN(Date.parse(f));
const hoyBogota = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

function validarRegistroDisenoBody(body) {
  const errores = [];
  const datos = {};
  datos.fecha = String(body.fecha || "").trim() || hoyBogota();
  if (!esFechaValida(datos.fecha)) errores.push("Fecha inválida");
  datos.fechaEntrega = String(body.fechaEntrega || "").trim() || null;
  if (datos.fechaEntrega && !esFechaValida(datos.fechaEntrega)) errores.push("Fecha de entrega inválida");
  datos.cliente = String(body.cliente || "").trim();
  if (!datos.cliente) errores.push("El cliente es obligatorio");
  datos.clienteTelefono = String(body.clienteTelefono || "").trim();
  datos.trabajadorId = body.trabajadorId === null || body.trabajadorId === "" || body.trabajadorId === undefined ? null : Number(body.trabajadorId);
  if (datos.trabajadorId !== null && !(Number.isInteger(datos.trabajadorId) && datos.trabajadorId > 0)) errores.push("Diseñador inválido");
  datos.diseno = String(body.diseno || "").trim();
  if (!datos.diseno) errores.push("El diseño es obligatorio");
  datos.descripcion = String(body.descripcion || "").trim();
  datos.valorDiseno = Number(body.valorDiseno);
  if (!Number.isFinite(datos.valorDiseno) || datos.valorDiseno < 0) errores.push("El valor del diseño debe ser 0 o más");
  datos.precioCliente = body.precioCliente === "" || body.precioCliente === undefined ? 0 : Number(body.precioCliente);
  if (!Number.isFinite(datos.precioCliente) || datos.precioCliente < 0) errores.push("El precio al cliente debe ser 0 o más");
  datos.archivoStlUrl = String(body.archivoStlUrl || "").trim();
  datos.archivoStlNombre = datos.archivoStlUrl ? String(body.archivoStlNombre || "").trim().slice(0, 200) : "";
  datos.imagenUrl = String(body.imagenUrl || "").trim();
  for (const url of [datos.archivoStlUrl, datos.imagenUrl]) {
    if (url && !esUrlDeNuestroBlob(url)) errores.push("Los archivos deben subirse desde este panel");
  }
  datos.notas = String(body.notas || "").trim();
  return { datos, errores };
}

/** Borra archivos de Blob que el registro ya no usa (sin bloquear la respuesta). */
function borrarArchivosViejos(antes, despues) {
  for (const campo of ["archivoStlUrl", "imagenUrl"]) {
    const viejo = antes[campo];
    if (viejo && viejo !== despues[campo] && esUrlDeNuestroBlob(viejo)) {
      del(viejo).catch((err) => console.error("No se pudo borrar archivo:", viejo, err));
    }
  }
}

async function manejarRegistrosDiseno(req, res) {
  if (!requiereAdmin(req, res)) return;
  const idQuery = req.query.id;
  const accion = req.query.accion || "";

  try {
    if (!idQuery) {
      if (req.method === "GET" && req.query.opciones === "taller") {
        try {
          res.status(200).json(await obtenerOpcionesTaller());
        } catch (err) {
          res.status(502).json({ error: err.message });
        }
        return;
      }
      if (req.method === "GET" && req.query.entregas) {
        // Avisos de entrega al cliente (menú lateral, Inicio y esta sección).
        const lista = await listarRegistrosDiseno();
        let cobros = {};
        let conTaller = true;
        try {
          cobros = await obtenerCobrosTaller(lista.filter((r) => r.otId).map((r) => r.id));
        } catch {
          // Sin el taller no se sabe si ya se entregó: se avisa igual.
          conTaller = false;
        }
        for (const r of lista) {
          r.cobroTaller = r.otId ? cobros[`DIS-${r.id}`] || null : null;
          r.otBorradaEnTaller = Boolean(r.otId) && conTaller && !r.cobroTaller;
        }
        res.status(200).json({ hoy: hoyBogota(), conTaller, entregas: entregasPendientes(lista, hoyBogota()) });
        return;
      }
      if (req.method === "GET" && req.query.resumen) {
        // Resumen para Inicio, con el mismo periodo de Finanzas.
        const { desde, hasta } = req.query;
        const errorRango = validarRango(desde, hasta);
        if (errorRango) {
          res.status(400).json({ error: errorRango });
          return;
        }
        const lista = await listarRegistrosDiseno();
        let cobros = {};
        let conTaller = true;
        try {
          cobros = await obtenerCobrosTaller(lista.filter((r) => r.otId).map((r) => r.id));
        } catch {
          conTaller = false;
        }
        for (const r of lista) {
          r.cobroTaller = r.otId ? cobros[`DIS-${r.id}`] || null : null;
          r.otBorradaEnTaller = Boolean(r.otId) && conTaller && !r.cobroTaller;
        }
        res.status(200).json(resumenRegistrosDiseno(lista, desde, hasta, { conTaller }));
        return;
      }
      if (req.method === "GET") {
        // Los que ya están en el taller traen su cobro de allá (precio del
        // OT, pagos del cliente, saldo). Si el taller no responde, la lista
        // sale igual y la página avisa.
        const lista = await listarRegistrosDiseno();
        let cobros = {};
        let errorTaller = null;
        try {
          cobros = await obtenerCobrosTaller(lista.filter((r) => r.otId).map((r) => r.id));
        } catch (err) {
          errorTaller = err.message;
        }
        for (const r of lista) {
          r.cobroTaller = r.otId ? cobros[`DIS-${r.id}`] || null : null;
          // El taller respondió y ese OT no está: lo borraron allá.
          r.otBorradaEnTaller = Boolean(r.otId) && !errorTaller && !r.cobroTaller;
          r.fechaEntregaVigente = fechaEntregaVigente(r);
        }
        res.status(200).json({ registros: lista, errorTaller, hoy: hoyBogota(), entregas: entregasPendientes(lista, hoyBogota()) });
        return;
      }
      if (req.method === "POST") {
        const { datos, errores } = validarRegistroDisenoBody(req.body || {});
        if (datos.trabajadorId && !(await obtenerTrabajador(datos.trabajadorId))) errores.push("El diseñador elegido no existe");
        if (errores.length) {
          res.status(400).json({ error: errores.join(". ") });
          return;
        }
        res.status(201).json({ ok: true, id: await crearRegistroDiseno(datos) });
        return;
      }
      res.status(405).json({ error: "Método no permitido" });
      return;
    }

    const id = Number(idQuery);
    if (!(Number.isInteger(id) && id > 0)) {
      res.status(400).json({ error: "id inválido" });
      return;
    }
    const registro = await obtenerRegistroDiseno(id);
    if (!registro) {
      res.status(404).json({ error: "El registro no existe" });
      return;
    }

    if (req.method === "GET") {
      res.status(200).json(registro);
      return;
    }

    if (req.method === "PUT") {
      const { datos, errores } = validarRegistroDisenoBody(req.body || {});
      if (datos.trabajadorId && !(await obtenerTrabajador(datos.trabajadorId))) errores.push("El diseñador elegido no existe");
      if (errores.length) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      const r = await actualizarRegistroDiseno(id, datos);
      if (!r.ok) {
        const mensajes = {
          disenador_con_pagos: "No se puede cambiar el diseñador: este diseño ya tiene pagos a su nombre.",
          valor_menor_pagado: `El valor del diseño no puede ser menor a lo ya pagado (${formatearPesos(r.pagado)}).`,
          no_existe: "El registro no existe",
        };
        res.status(r.motivo === "no_existe" ? 404 : 409).json({ error: mensajes[r.motivo] });
        return;
      }
      // Un registro ya enviado conserva sus archivos: el OT del taller los usa.
      if (!registro.otId) borrarArchivosViejos(registro, datos);
      res.status(200).json({ ok: true });
      return;
    }

    if (req.method === "DELETE") {
      // Ya enviado: solo se borra si el OT ya no existe en el taller (se
      // pregunta allá en este momento, no se confía en lo que diga la página).
      let otBorradaEnTaller = false;
      if (registro.otId) {
        let cobros;
        try {
          cobros = await obtenerCobrosTaller([id]);
        } catch (err) {
          res.status(502).json({ error: `No se pudo confirmar con el taller que el pedido ya no existe (${err.message}). Intenta de nuevo.` });
          return;
        }
        if (cobros[`DIS-${id}`]) {
          res.status(409).json({ error: `No se puede eliminar: el pedido ${"OT-" + String(registro.otId).padStart(4, "0")} todavía existe en el taller. Si fue un error, bórralo primero allá (Ventas diseños).` });
          return;
        }
        otBorradaEnTaller = true;
      }
      if (!(await eliminarRegistroDiseno(id, { otBorradaEnTaller }))) {
        res.status(409).json({
          error: "No se puede eliminar: ya tiene pagos al diseñador (o pagos del cliente que no han pasado al taller). Elimina primero esos pagos si fueron un error.",
        });
        return;
      }
      borrarArchivosViejos(registro, {});
      res.status(200).json({ ok: true });
      return;
    }

    if (req.method === "POST" && accion === "pago") {
      const body = req.body || {};
      const pago = {
        tipoPago: String(body.tipoPago || ""),
        metodoPago: String(body.metodoPago || ""),
        monto: Number(body.monto),
        fecha: String(body.fecha || "").trim() || hoyBogota(),
        notas: String(body.notas || "").trim(),
      };
      const errores = [];
      if (!TIPOS_PAGO_REGISTRO.includes(pago.tipoPago)) errores.push("Elige si es abono o pago total");
      if (!METODOS_PAGO_REGISTRO.includes(pago.metodoPago)) errores.push("Elige el método de pago");
      if (!(Number.isFinite(pago.monto) && pago.monto > 0)) errores.push("El monto debe ser mayor a 0");
      if (!esFechaValida(pago.fecha)) errores.push("Fecha inválida");
      if (pago.tipoPago === "pago_total" && pago.monto !== registro.saldo) {
        errores.push(`Un pago total debe ser igual al saldo (${formatearPesos(registro.saldo)})`);
      }
      if (errores.length) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      const r = await registrarPagoDeRegistro(id, pago);
      if (!r.id) {
        const mensajes = {
          sin_disenador: "Primero asigna el diseñador de este registro.",
          pasa_saldo: `El pago pasa el saldo pendiente (${formatearPesos(r.saldo)}).`,
          no_existe: "El registro no existe",
        };
        res.status(r.motivo === "no_existe" ? 404 : 409).json({ error: mensajes[r.motivo] });
        return;
      }
      res.status(201).json({ ok: true, id: r.id });
      return;
    }

    if (req.method === "POST" && accion === "pago-cliente") {
      const body = req.body || {};
      const pago = {
        tipo: String(body.tipo || ""),
        medioPago: String(body.medioPago || ""),
        monto: Number(body.monto),
        fecha: String(body.fecha || "").trim() || hoyBogota(),
      };
      const errores = [];
      if (!TIPOS_PAGO_CLIENTE.includes(pago.tipo)) errores.push("Elige si es adelanto, abono o pago total");
      if (!MEDIOS_PAGO_CLIENTE.includes(pago.medioPago)) errores.push("Elige el medio de pago");
      if (!(Number.isFinite(pago.monto) && pago.monto > 0)) errores.push("El monto debe ser mayor a 0");
      if (!esFechaValida(pago.fecha)) errores.push("Fecha inválida");
      if (errores.length) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      if (registro.otId) {
        // Ya en el taller: el pago es del pedido de allá (cuenta de cobro).
        try {
          const r = await registrarPagoClienteEnTaller(id, pago);
          res.status(201).json({ ok: true, enTaller: true, pagoId: r.pagoId });
        } catch (err) {
          res.status(409).json({ error: err.message });
        }
        return;
      }
      const pagoId = await registrarPagoClienteLocal(id, pago);
      if (!pagoId) {
        res.status(409).json({ error: "Este diseño se acaba de enviar al taller: recarga la página y registra el pago de nuevo." });
        return;
      }
      res.status(201).json({ ok: true, enTaller: false, pagoId });
      return;
    }

    if (req.method === "POST" && accion === "eliminar-pago-cliente") {
      const pagoId = Number((req.body || {}).pagoId);
      if (!(Number.isInteger(pagoId) && pagoId > 0) || !(await eliminarPagoClienteLocal(id, pagoId))) {
        res.status(409).json({ error: "Ese pago ya pasó al taller: se corrige allá, en el pedido o en la cuenta de cobro." });
        return;
      }
      res.status(200).json({ ok: true });
      return;
    }

    if (req.method === "POST" && accion === "estado") {
      const estado = String((req.body || {}).estado || "");
      if (!(await cambiarEstadoRegistro(id, estado))) {
        res.status(409).json({ error: registro.estado === "en_taller" ? "Ya está en el taller." : "Estado inválido" });
        return;
      }
      res.status(200).json({ ok: true });
      return;
    }

    if (req.method === "POST" && accion === "enviar-taller") {
      if (registro.otId) {
        res.status(409).json({ error: `Ya está en el taller (OT-${String(registro.otId).padStart(4, "0")}).` });
        return;
      }
      const body = req.body || {};
      const envio = {
        pesoCera: Number(body.pesoCera),
        servicioId: Number(body.servicioId),
        metalId: Number(body.metalId),
        notas: String(body.notas || "").trim(),
      };
      const errores = [];
      if (!(Number.isFinite(envio.pesoCera) && envio.pesoCera > 0)) errores.push("El peso de cera debe ser mayor a 0");
      if (!(Number.isInteger(envio.servicioId) && envio.servicioId > 0)) errores.push("Elige el servicio");
      if (!(Number.isInteger(envio.metalId) && envio.metalId > 0)) errores.push("Elige el metal");
      if (errores.length) {
        res.status(400).json({ error: errores.join(". ") });
        return;
      }
      let resultado;
      try {
        resultado = await enviarDisenoAlTaller(registro, envio);
      } catch (err) {
        res.status(502).json({ error: err.message });
        return;
      }
      await marcarEnviadoAlTaller(id, resultado.otId, resultado.pagosTaller);
      res.status(200).json({ ok: true, otId: resultado.otId, yaExistia: !!resultado.yaExistia, precioTotal: resultado.precioTotal ?? null });
      return;
    }

    res.status(405).json({ error: "Método no permitido" });
  } catch (err) {
    console.error("Error en registros de diseño:", err);
    res.status(500).json({ error: "No se pudo completar la operación" });
  }
}

function formatearPesos(n) {
  return "$" + Math.round(Number(n) || 0).toLocaleString("es-CO");
}

export default async function handler(req, res) {
  const seccion = req.query.seccion;

  switch (seccion) {
    case "login":
      return manejarLogin(req, res);
    case "logout":
      return manejarLogout(req, res);
    case "configuracion":
      return manejarConfiguracion(req, res);
    case "borrar-imagen":
      return manejarBorrarImagen(req, res);
    case "upload-token":
      return manejarUploadToken(req, res);
    case "productos":
      return manejarProductos(req, res);
    case "pedidos":
      return manejarPedidos(req, res);
    case "trabajadores":
      return manejarTrabajadores(req, res);
    case "materiales":
      return manejarMateriales(req, res);
    case "pagos":
      return manejarPagos(req, res);
    case "acceso-taller":
      return manejarAccesoTaller(req, res);
    case "estadisticas-taller":
      return manejarEstadisticasTaller(req, res);
    case "enviar-comprobante":
      return manejarEnviarComprobante(req, res);
    case "solicitudes":
      return manejarSolicitudes(req, res);
    case "gastos":
      return manejarGastos(req, res);
    case "ventas-vitrina":
      return manejarVentasVitrina(req, res);
    case "finanzas":
      return manejarFinanzas(req, res);
    case "pedidos-taller":
      return manejarPedidosTaller(req, res);
    case "informe-contador":
      return manejarInformeContador(req, res);
    case "registros-diseno":
      return manejarRegistrosDiseno(req, res);
    default:
      res.status(404).json({ error: "No encontrado" });
  }
}
