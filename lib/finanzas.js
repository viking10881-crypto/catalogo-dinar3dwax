import { getSql } from "./db.js";

/**
 * Flujo de caja y rentabilidad de un rango de fechas (hora de Colombia).
 * No guarda nada: lee cada módulo donde ya vive el dato y le asigna su
 * efecto, para que un mismo movimiento nunca se cuente dos veces.
 *
 *   Flujo de caja = entradas − salidas (dinero que realmente se movió)
 *     entradas: pagos del taller por su fecha (menos los de órdenes que
 *               vienen del catálogo) + total de cada pedido del catálogo
 *               aprobado, por la fecha en que se aprobó + ventas de vitrina
 *               por su fecha (siempre se pagan de una vez) + adelantos y
 *               abonos de clientes en Registros diseñadores que todavía no
 *               pasaron al taller (al enviarlos se vuelven pagos del OT y
 *               desde ahí los cuenta el taller: nunca los dos)
 *     salidas:  Materiales (incluida la cera) por fecha de compra +
 *               pagos a colaboradores + gastos 'pagado' por fecha de pago +
 *               retiros del dueño ('retiro_dueno' pagado)
 *
 *     Las entradas también se parten por medio de pago (cantidad de pagos
 *     y valor): los del taller según el medio que se registró en cada
 *     cobro, cada pedido del catálogo como una transferencia (el catálogo
 *     solo recibe pagos por transferencia con comprobante), y cada venta de
 *     vitrina según su propio medio de pago.
 *
 *   Utilidad = ventas − costo de producción − gastos operativos
 *     ventas:   precio de las órdenes del taller impresas en el rango
 *               (incluidas las del catálogo: su venta solo se cuenta aquí)
 *               + ventas de vitrina (sin costo propio: la pieza ya estaba
 *               hecha y en el mostrario, su costo se contó al producirla)
 *     costo:    cera usada (por fecha de impresión) + materiales que NO son
 *               cera (la compra de cera no es costo hasta que se imprime)
 *     gastos:   pagos a colaboradores + gastos 'pagado' o 'por_pagar' por
 *               la fecha del gasto ('pendiente' no cuenta en nada). Los
 *               retiros del dueño no son gasto del negocio: no cuentan aquí.
 */

export const MEDIOS_ENTRADA = ["efectivo", "transferencia", "consignacion", "tarjeta", "sin_dato"];
export const ETIQUETA_MEDIO_ENTRADA = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  consignacion: "Consignación",
  tarjeta: "Tarjeta",
  sin_dato: "Sin dato",
};
const CAMPO_MEDIO = {
  efectivo: "entradasEfectivo",
  transferencia: "entradasTransferencia",
  consignacion: "entradasConsignacion",
  tarjeta: "entradasTarjeta",
  sin_dato: "entradasSinDato",
};

const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS = 400;

export function validarRango(desde, hasta) {
  if (!FORMATO_FECHA.test(desde || "") || !FORMATO_FECHA.test(hasta || "")) return "Fechas inválidas (formato AAAA-MM-DD)";
  if (desde > hasta) return "La fecha inicial es posterior a la final";
  if (diasEntre(desde, hasta).length > MAX_DIAS) return `El rango puede tener máximo ${MAX_DIAS} días`;
  return null;
}

export function diasEntre(desde, hasta) {
  const dias = [];
  const d = new Date(`${desde}T00:00:00Z`);
  const fin = new Date(`${hasta}T00:00:00Z`);
  while (d <= fin && dias.length <= MAX_DIAS) {
    dias.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return dias;
}

/**
 * Lo que este admin guarda, filtrado al rango (fechas como texto AAAA-MM-DD).
 * Los campos descriptivos (nombre, concepto, establecimiento, etc.) no los
 * usa calcularFinanzas — solo van para el detalle del informe del contador
 * (ver lib/informeContador.js).
 */
export async function cargarMovimientosAdmin(desde, hasta) {
  const sql = getSql();
  const [pedidosCatalogo, materiales, pagos, gastos, pendientes, ventasVitrina, pagosDisenos] = await Promise.all([
    // El catálogo no guarda la hora de aprobación aparte: actualizado_en es
    // la del último cambio de estado, que para un 'aprobado' es la aprobación.
    sql`
      SELECT id, total, cliente_nombre, to_char(actualizado_en AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS fecha
      FROM pedidos
      WHERE estado = 'aprobado'
        AND (actualizado_en AT TIME ZONE 'America/Bogota')::date BETWEEN ${desde}::date AND ${hasta}::date
    `,
    sql`
      SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, nombre, cantidad, unidad, proveedor, costo_total, es_cera
      FROM materiales WHERE fecha BETWEEN ${desde}::date AND ${hasta}::date
    `,
    sql`
      SELECT to_char(p.fecha, 'YYYY-MM-DD') AS fecha, p.monto, p.concepto, p.metodo_pago, t.nombre
      FROM pagos_trabajadores p JOIN trabajadores t ON t.id = p.trabajador_id
      WHERE p.fecha BETWEEN ${desde}::date AND ${hasta}::date
    `,
    sql`
      SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(fecha_pago, 'YYYY-MM-DD') AS fecha_pago, monto, estado, tipo, categoria, descripcion, establecimiento, medio_pago
      FROM gastos
      WHERE estado <> 'pendiente'
        AND (fecha BETWEEN ${desde}::date AND ${hasta}::date OR fecha_pago BETWEEN ${desde}::date AND ${hasta}::date)
    `,
    // Lo que falta completar no depende del rango: se avisa siempre.
    sql`
      SELECT
        COUNT(*) FILTER (WHERE estado = 'pendiente')::int AS pendientes,
        COALESCE(SUM(monto) FILTER (WHERE estado = 'pendiente'), 0) AS monto_pendientes,
        COUNT(*) FILTER (WHERE medio_pago = 'sin_dato' AND estado = 'pagado')::int AS medio_por_verificar
      FROM gastos
    `,
    sql`
      SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, cliente, categoria, servicios, medio_pago, monto
      FROM ventas_vitrina WHERE fecha BETWEEN ${desde}::date AND ${hasta}::date
    `,
    sql`
      SELECT to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.monto, c.medio_pago, c.tipo, r.cliente, r.diseno
      FROM pagos_cliente_diseno c JOIN registros_diseno r ON r.id = c.registro_diseno_id
      WHERE c.taller_pago_id IS NULL AND c.fecha BETWEEN ${desde}::date AND ${hasta}::date
    `,
  ]);
  return {
    pedidosCatalogo: pedidosCatalogo.map((f) => ({ id: f.id, fecha: f.fecha, total: Number(f.total), clienteNombre: f.cliente_nombre })),
    materiales: materiales.map((f) => ({
      fecha: f.fecha,
      nombre: f.nombre,
      cantidad: Number(f.cantidad),
      unidad: f.unidad,
      proveedor: f.proveedor,
      costoTotal: Number(f.costo_total),
      esCera: f.es_cera,
    })),
    pagos: pagos.map((f) => ({ fecha: f.fecha, monto: Number(f.monto), nombre: f.nombre, concepto: f.concepto, metodoPago: f.metodo_pago })),
    gastos: gastos.map((f) => ({
      fecha: f.fecha,
      fechaPago: f.fecha_pago,
      monto: Number(f.monto),
      estado: f.estado,
      tipo: f.tipo,
      categoria: f.categoria,
      descripcion: f.descripcion,
      establecimiento: f.establecimiento,
      medioPago: f.medio_pago,
    })),
    gastosPendientes: {
      cantidad: pendientes[0].pendientes,
      monto: Number(pendientes[0].monto_pendientes),
      medioPorVerificar: pendientes[0].medio_por_verificar,
    },
    pagosDisenos: pagosDisenos.map((f) => ({
      fecha: f.fecha,
      monto: Number(f.monto),
      medioPago: f.medio_pago,
      tipo: f.tipo,
      cliente: f.cliente,
      diseno: f.diseno,
    })),
    ventasVitrina: ventasVitrina.map((f) => ({
      fecha: f.fecha,
      cliente: f.cliente,
      categoria: f.categoria,
      servicios: f.servicios,
      medioPago: f.medio_pago,
      monto: Number(f.monto),
    })),
  };
}

function diaVacio(fecha) {
  return {
    fecha,
    // flujo
    cobradoTaller: 0,
    cobradoCatalogo: 0,
    cobradoVitrina: 0,
    cobradoDisenos: 0,
    comprasCera: 0,
    comprasOtrosMateriales: 0,
    pagosColaboradores: 0,
    gastosPagados: 0,
    retirosDueno: 0,
    // entradas por medio de pago (valor)
    entradasEfectivo: 0,
    entradasTransferencia: 0,
    entradasConsignacion: 0,
    entradasTarjeta: 0,
    entradasSinDato: 0,
    // rentabilidad
    ventas: 0,
    ventasVitrina: 0,
    costoCera: 0,
    ceraGramos: 0,
    gastosReconocidos: 0,
  };
}

function enRango(fecha, desde, hasta) {
  return !!fecha && fecha >= desde && fecha <= hasta;
}

/**
 * Cálculo puro (sin base de datos), para poder probarlo con casos armados.
 * `taller` es lo que devuelve /api/estadisticas-externas?desde&hasta del
 * taller (o null si no respondió: entonces ventas, cera y cobros del taller
 * quedan en 0 y `tallerDisponible` en false).
 */
export function calcularFinanzas({ desde, hasta, admin, taller }) {
  const dias = new Map(diasEntre(desde, hasta).map((f) => [f, diaVacio(f)]));
  const sumar = (fecha, campo, valor) => {
    const d = dias.get(fecha);
    if (d) d[campo] += valor;
  };

  // Cantidad de pagos por medio en todo el rango (el valor va por día).
  const cantidadPorMedio = Object.fromEntries(MEDIOS_ENTRADA.map((m) => [m, 0]));
  const sumarMedio = (fecha, medio, cantidad, monto) => {
    if (!dias.has(fecha)) return;
    const clave = medio in CAMPO_MEDIO ? medio : "sin_dato";
    sumar(fecha, CAMPO_MEDIO[clave], monto);
    cantidadPorMedio[clave] += cantidad;
  };

  for (const t of taller?.dias || []) {
    sumar(t.fecha, "cobradoTaller", t.cobrado);
    if (t.cobradoPorMedio) {
      for (const [medio, v] of Object.entries(t.cobradoPorMedio)) {
        if (v && (v.cantidad || v.monto)) sumarMedio(t.fecha, medio, Number(v.cantidad) || 0, Number(v.monto) || 0);
      }
    } else if (t.cobrado) {
      // Taller con una versión anterior al medio de pago: el valor se
      // conoce, el medio y la cantidad de pagos no.
      sumarMedio(t.fecha, "sin_dato", 0, t.cobrado);
    }
    sumar(t.fecha, "ventas", t.ventas);
    sumar(t.fecha, "costoCera", t.costoCera);
    sumar(t.fecha, "ceraGramos", t.ceraGramos);
  }
  for (const p of admin.pedidosCatalogo) {
    sumar(p.fecha, "cobradoCatalogo", p.total);
    sumarMedio(p.fecha, "transferencia", 1, p.total);
  }
  // Vitrina: venta de mostrario en persona, siempre pagada de una vez. Es
  // entrada de caja y venta el mismo día (no tiene costo de producción
  // propio: las piezas ya estaban hechas y en el mostrario).
  const porCategoriaVitrina = new Map();
  const porServicioVitrina = new Map();
  for (const v of admin.ventasVitrina) {
    sumar(v.fecha, "cobradoVitrina", v.monto);
    sumar(v.fecha, "ventas", v.monto);
    sumar(v.fecha, "ventasVitrina", v.monto);
    sumarMedio(v.fecha, v.medioPago, 1, v.monto);
    if (!dias.has(v.fecha)) continue;
    porCategoriaVitrina.set(v.categoria, (porCategoriaVitrina.get(v.categoria) || 0) + v.monto);
    const servicio = (v.servicios || "").trim();
    if (servicio) porServicioVitrina.set(servicio, (porServicioVitrina.get(servicio) || 0) + v.monto);
  }
  // Adelantos/abonos de diseños aún no enviados al taller: solo caja (la
  // venta se cuenta cuando el taller imprime el OT, que incluye el diseño).
  for (const p of admin.pagosDisenos || []) {
    sumar(p.fecha, "cobradoDisenos", p.monto);
    sumarMedio(p.fecha, p.medioPago, 1, p.monto);
  }
  for (const m of admin.materiales) sumar(m.fecha, m.esCera ? "comprasCera" : "comprasOtrosMateriales", m.costoTotal);
  const porColaborador = new Map();
  for (const p of admin.pagos) {
    sumar(p.fecha, "pagosColaboradores", p.monto);
    if (dias.has(p.fecha)) porColaborador.set(p.nombre, (porColaborador.get(p.nombre) || 0) + p.monto);
  }
  // Desglose de los gastos que cuentan en la rentabilidad del período
  // (misma regla: 'pagado' o 'por_pagar', por la fecha del gasto).
  const porCategoria = new Map();
  const porTipo = { fijo: 0, caja_menor: 0, otro: 0 };
  for (const g of admin.gastos) {
    // Retiro del dueño: sale de caja, pero no es gasto del negocio.
    if (g.tipo === "retiro_dueno") {
      if (g.estado === "pagado" && enRango(g.fechaPago, desde, hasta)) sumar(g.fechaPago, "retirosDueno", g.monto);
      continue;
    }
    if (g.estado === "pagado" && enRango(g.fechaPago, desde, hasta)) sumar(g.fechaPago, "gastosPagados", g.monto);
    if ((g.estado === "pagado" || g.estado === "por_pagar") && enRango(g.fecha, desde, hasta)) {
      sumar(g.fecha, "gastosReconocidos", g.monto);
      porCategoria.set(g.categoria, (porCategoria.get(g.categoria) || 0) + g.monto);
      if (g.tipo in porTipo) porTipo[g.tipo] += g.monto;
    }
  }

  const lista = [...dias.values()].map((d) => {
    const entradas = d.cobradoTaller + d.cobradoCatalogo + d.cobradoVitrina + d.cobradoDisenos;
    const salidas = d.comprasCera + d.comprasOtrosMateriales + d.pagosColaboradores + d.gastosPagados + d.retirosDueno;
    const costoProduccion = d.costoCera + d.comprasOtrosMateriales;
    const gastosOperativos = d.pagosColaboradores + d.gastosReconocidos;
    return {
      ...d,
      entradas,
      salidas,
      flujoNeto: entradas - salidas,
      costoProduccion,
      gastosOperativos,
      utilidad: d.ventas - costoProduccion - gastosOperativos,
    };
  });

  const total = (campo) => lista.reduce((s, d) => s + d[campo], 0);
  const ventas = total("ventas");
  const utilidad = total("utilidad");

  return {
    desde,
    hasta,
    tallerDisponible: !!taller,
    flujo: {
      entradas: total("entradas"),
      cobradoTaller: total("cobradoTaller"),
      cobradoCatalogo: total("cobradoCatalogo"),
      cobradoVitrina: total("cobradoVitrina"),
      cobradoDisenos: total("cobradoDisenos"),
      salidas: total("salidas"),
      comprasCera: total("comprasCera"),
      comprasOtrosMateriales: total("comprasOtrosMateriales"),
      pagosColaboradores: total("pagosColaboradores"),
      gastosPagados: total("gastosPagados"),
      retirosDueno: total("retirosDueno"),
      neto: total("flujoNeto"),
      entradasPorMedio: Object.fromEntries(
        MEDIOS_ENTRADA.map((m) => [m, { cantidad: cantidadPorMedio[m], monto: total(CAMPO_MEDIO[m]) }]),
      ),
    },
    rentabilidad: {
      ventas,
      ventasVitrina: total("ventasVitrina"),
      ventasVitrinaPorCategoria: [...porCategoriaVitrina.entries()]
        .map(([categoria, monto]) => ({ categoria, monto }))
        .sort((a, b) => b.monto - a.monto),
      ventasVitrinaPorServicio: [...porServicioVitrina.entries()]
        .map(([servicio, monto]) => ({ servicio, monto }))
        .sort((a, b) => b.monto - a.monto),
      costoCera: total("costoCera"),
      ceraGramos: total("ceraGramos"),
      otrosMateriales: total("comprasOtrosMateriales"),
      costoProduccion: total("costoProduccion"),
      pagosColaboradores: total("pagosColaboradores"),
      gastos: total("gastosReconocidos"),
      gastosOperativos: total("gastosOperativos"),
      gastosPorTipo: porTipo,
      pagosPorColaborador: [...porColaborador.entries()]
        .map(([nombre, monto]) => ({ nombre, monto }))
        .sort((a, b) => b.monto - a.monto),
      gastosPorCategoria: [...porCategoria.entries()]
        .map(([categoria, monto]) => ({ categoria, monto }))
        .sort((a, b) => b.monto - a.monto),
      utilidad,
      margen: ventas > 0 ? utilidad / ventas : null,
    },
    gastosPendientes: admin.gastosPendientes,
    pagosExcluidos: taller?.pagosExcluidos || [],
    dias: lista,
  };
}
