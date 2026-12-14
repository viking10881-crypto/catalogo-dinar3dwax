import writeExcelFile from "write-excel-file/node";

/**
 * Informe en Excel para el contador: el mismo cálculo de "Finanzas" del
 * admin (ver lib/finanzas.js) más el detalle de cada movimiento propio de
 * este admin, para que se pueda cuadrar cuenta por cuenta. Las ventas y
 * cobros del taller (dinar-3dwax) solo llegan por día — es lo más fino que
 * expone /api/estadisticas-externas, no hay un OT por fila.
 */

const PESOS = "#,##0";
const NEGRITA = { fontWeight: "bold" };

const ETIQUETA_TIPO_GASTO = { fijo: "Fijo", caja_menor: "Caja menor", otro: "Otro", retiro_dueno: "Retiro del dueño" };
const ETIQUETA_ESTADO_GASTO = { pagado: "Pagado", por_pagar: "Por pagar", pendiente: "Pendiente" };

function titulo(texto) {
  return { value: texto, ...NEGRITA };
}

function encabezados(...textos) {
  return textos.map((t) => titulo(t));
}

function pesos(valor) {
  return { value: valor, format: PESOS };
}

function hojaResumen({ finanzas, errorTaller }) {
  const f = finanzas.flujo;
  const r = finanzas.rentabilidad;
  const filas = [
    [titulo("Informe financiero — Dinar 3D Wax")],
    [`Período: ${finanzas.desde} a ${finanzas.hasta}`],
    [],
  ];

  if (errorTaller) {
    filas.push([`⚠ ${errorTaller}: las cifras del taller (ventas, cobros, cera) quedan en $0 en este informe.`]);
    filas.push([]);
  }
  if (finanzas.gastosPendientes?.cantidad) {
    const monto = finanzas.gastosPendientes.monto.toLocaleString("es-CO");
    filas.push([`⚠ ${finanzas.gastosPendientes.cantidad} gasto(s) pendiente(s) de confirmar ($${monto}), no incluidos aquí.`]);
    filas.push([]);
  }

  filas.push(
    [titulo("FLUJO DE CAJA"), ""],
    ["Cobrado taller", pesos(f.cobradoTaller)],
    ["Cobrado catálogo", pesos(f.cobradoCatalogo)],
    [titulo("Entradas totales"), pesos(f.entradas)],
    ["Compra de cera", pesos(f.comprasCera)],
    ["Compra de otros materiales", pesos(f.comprasOtrosMateriales)],
    ["Pagos a colaboradores", pesos(f.pagosColaboradores)],
    ["Gastos pagados", pesos(f.gastosPagados)],
    ["Retiros del dueño (no son gasto del negocio)", pesos(f.retirosDueno || 0)],
    [titulo("Salidas totales"), pesos(f.salidas)],
    [titulo("Flujo neto"), pesos(f.neto)],
    [],
    [titulo("RENTABILIDAD"), ""],
    ["Ventas", pesos(r.ventas)],
    ["Costo de cera", pesos(r.costoCera)],
    ["Cera usada (g)", { value: r.ceraGramos, format: "#,##0.0" }],
    ["Otros materiales", pesos(r.otrosMateriales)],
    [titulo("Costo de producción"), pesos(r.costoProduccion)],
    ["Pagos a colaboradores", pesos(r.pagosColaboradores)],
    ["Gastos reconocidos", pesos(r.gastos)],
    [titulo("Gastos operativos"), pesos(r.gastosOperativos)],
    [titulo("Utilidad"), pesos(r.utilidad)],
    ["Margen", r.margen == null ? "—" : { value: r.margen, format: "0.0%" }]
  );

  return { sheet: "Resumen", data: filas, columns: [{ width: 40 }, { width: 18 }] };
}

function hojaFlujoDiario(finanzas) {
  const encabezado = encabezados(
    "Fecha",
    "Cobrado taller",
    "Cobrado catálogo",
    "Entradas",
    "Compra cera",
    "Compra otros materiales",
    "Pagos colaboradores",
    "Gastos pagados",
    "Retiros del dueño",
    "Salidas",
    "Flujo neto",
    "Ventas",
    "Costo cera",
    "Cera (g)",
    "Costo producción",
    "Gastos operativos",
    "Utilidad"
  );
  const filas = finanzas.dias.map((d) => [
    d.fecha,
    pesos(d.cobradoTaller),
    pesos(d.cobradoCatalogo),
    pesos(d.entradas),
    pesos(d.comprasCera),
    pesos(d.comprasOtrosMateriales),
    pesos(d.pagosColaboradores),
    pesos(d.gastosPagados),
    pesos(d.retirosDueno || 0),
    pesos(d.salidas),
    pesos(d.flujoNeto),
    pesos(d.ventas),
    pesos(d.costoCera),
    { value: d.ceraGramos, format: "#,##0.0" },
    pesos(d.costoProduccion),
    pesos(d.gastosOperativos),
    pesos(d.utilidad),
  ]);
  return { sheet: "Flujo diario", data: [encabezado, ...filas], columns: [{ width: 12 }] };
}

function hojaDesgloses(finanzas) {
  const r = finanzas.rentabilidad;
  const filas = [
    [titulo("Gastos por categoría"), ""],
    ...(r.gastosPorCategoria.length
      ? r.gastosPorCategoria.map((c) => [c.categoria, pesos(c.monto)])
      : [["Sin gastos en el período", ""]]),
    [],
    [titulo("Pagos por colaborador"), ""],
    ...(r.pagosPorColaborador.length
      ? r.pagosPorColaborador.map((c) => [c.nombre, pesos(c.monto)])
      : [["Sin pagos en el período", ""]]),
  ];
  return { sheet: "Resumen por categoría", data: filas, columns: [{ width: 28 }, { width: 18 }] };
}

function hojaGastos(admin) {
  const encabezado = encabezados("Fecha", "Fecha de pago", "Descripción", "Categoría", "Tipo", "Estado", "Establecimiento", "Medio de pago", "Monto");
  const filas = admin.gastos.map((g) => [
    g.fecha,
    g.fechaPago || "",
    g.descripcion || "",
    g.categoria,
    ETIQUETA_TIPO_GASTO[g.tipo] || g.tipo,
    ETIQUETA_ESTADO_GASTO[g.estado] || g.estado,
    g.establecimiento || "",
    g.medioPago || "",
    pesos(g.monto),
  ]);
  return {
    sheet: "Gastos",
    data: [encabezado, ...filas],
    columns: [{ width: 11 }, { width: 11 }, { width: 30 }, { width: 18 }, { width: 16 }, { width: 10 }, { width: 18 }, { width: 14 }, { width: 12 }],
  };
}

function hojaPagosColaboradores(admin) {
  const encabezado = encabezados("Fecha", "Colaborador", "Concepto", "Método de pago", "Monto");
  const filas = admin.pagos.map((p) => [p.fecha, p.nombre, p.concepto || "", p.metodoPago || "", pesos(p.monto)]);
  return {
    sheet: "Pagos a colaboradores",
    data: [encabezado, ...filas],
    columns: [{ width: 11 }, { width: 22 }, { width: 30 }, { width: 14 }, { width: 12 }],
  };
}

function hojaMateriales(admin) {
  const encabezado = encabezados("Fecha", "Material", "Tipo", "Cantidad", "Unidad", "Proveedor", "Costo total");
  const filas = admin.materiales.map((m) => [
    m.fecha,
    m.nombre || "",
    m.esCera ? "Cera" : "Otro",
    m.cantidad,
    m.unidad || "",
    m.proveedor || "",
    pesos(m.costoTotal),
  ]);
  return {
    sheet: "Materiales",
    data: [encabezado, ...filas],
    columns: [{ width: 11 }, { width: 24 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 20 }, { width: 12 }],
  };
}

function hojaPedidosCatalogo(admin) {
  const encabezado = encabezados("Pedido", "Fecha de aprobación", "Cliente", "Total");
  const filas = admin.pedidosCatalogo.map((p) => [p.id, p.fecha, p.clienteNombre || "", pesos(p.total)]);
  return {
    sheet: "Pedidos del catálogo",
    data: [encabezado, ...filas],
    columns: [{ width: 14 }, { width: 16 }, { width: 24 }, { width: 12 }],
  };
}

export async function generarInformeContador({ finanzas, admin, errorTaller }) {
  const hojas = [
    hojaResumen({ finanzas, errorTaller }),
    hojaFlujoDiario(finanzas),
    hojaDesgloses(finanzas),
    hojaGastos(admin),
    hojaPagosColaboradores(admin),
    hojaMateriales(admin),
    hojaPedidosCatalogo(admin),
  ];
  return writeExcelFile(hojas).toBuffer();
}
