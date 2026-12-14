/**
 * Importa el histórico de gastos ya clasificado (un JSON en "archivos excel/",
 * carpeta que no se sube ni a git ni a Vercel) a Gastos, Materiales y Pagos a
 * colaboradores.
 *
 *   node --env-file-if-exists=.env.local scripts/importar-gastos-excel.mjs "archivos excel/importacion-2026-11.json"
 *       → SIMULACIÓN: muestra qué haría, no escribe nada.
 *   ... mismo comando + --aplicar
 *       → escribe.
 *
 * Se puede correr varias veces sin duplicar: cada registro lleva una
 * referencia de origen (gastos.origen_ref, o la marca [excel:REF] en las
 * notas de materiales y pagos) y lo que ya está se salta. Además, si en
 * Materiales o Pagos ya hay un registro cargado a mano con la misma fecha y
 * valor, tampoco se inserta: se avisa para revisarlo, porque lo que ya existe
 * no se toca.
 *
 * Nunca modifica ni borra registros existentes. Un colaborador que no exista
 * se crea con el rol que traiga el JSON (rolNuevo) o "Otro".
 */
import { readFileSync } from "node:fs";
import { getSql } from "../lib/db.js";
import { validarGasto } from "../lib/gastos.js";

const args = process.argv.slice(2);
const aplicar = args.includes("--aplicar");
const archivo = args.find((a) => !a.startsWith("--"));
if (!archivo) {
  console.error('Uso: node scripts/importar-gastos-excel.mjs "archivos excel/importacion-AAAA-MM.json" [--aplicar]');
  process.exit(1);
}

const datos = JSON.parse(readFileSync(archivo, "utf8"));
const sql = getSql();
const marca = (ref) => `[excel:${ref}]`;
const pesos = (n) => "$" + Math.round(n).toLocaleString("es-CO");

const resumen = { nuevos: [], yaImportados: [], posiblesDuplicados: [], errores: [] };

console.log(`\n${aplicar ? "APLICANDO" : "SIMULACIÓN (no se escribe nada; agrega --aplicar para escribir)"} — ${datos.origen}\n`);

// ---------- Gastos ----------
for (const g of datos.gastos) {
  const { datos: gasto, errores } = validarGasto(g);
  if (errores.length) {
    resumen.errores.push(`Gasto ${g.ref} "${g.descripcion}": ${errores.join("; ")}`);
    continue;
  }
  const existe = await sql`SELECT id FROM gastos WHERE origen_ref = ${g.ref}`;
  if (existe.length) {
    resumen.yaImportados.push(`Gasto ${g.ref} ${g.descripcion}`);
    continue;
  }
  resumen.nuevos.push(`Gasto     ${g.fecha || "sin fecha "} ${g.descripcion} ${pesos(g.monto)} [${gasto.estado}, ${gasto.medioPago}]`);
  if (aplicar) {
    await sql`
      INSERT INTO gastos (fecha, descripcion, monto, tipo, categoria, estado, fecha_pago, medio_pago, establecimiento, notas, origen_ref)
      VALUES (${gasto.fecha}, ${gasto.descripcion}, ${gasto.monto}, ${gasto.tipo}, ${gasto.categoria}, ${gasto.estado},
              ${gasto.fechaPago}, ${gasto.medioPago}, ${gasto.establecimiento}, ${gasto.notas || "Importado del Excel"}, ${g.ref})
    `;
  }
}

// ---------- Materiales ----------
for (const m of datos.materiales) {
  const yaImportado = await sql`SELECT id FROM materiales WHERE notas LIKE ${"%" + marca(m.ref) + "%"}`;
  if (yaImportado.length) {
    resumen.yaImportados.push(`Material ${m.ref} ${m.nombre}`);
    continue;
  }
  const parecido = await sql`
    SELECT id, nombre FROM materiales WHERE fecha = ${m.fecha}::date AND costo_total = ${m.costoTotal} AND notas NOT LIKE '%[excel:%'
  `;
  if (parecido.length) {
    resumen.posiblesDuplicados.push(
      `Material ${m.fecha} ${m.nombre} ${pesos(m.costoTotal)}: ya existe "${parecido[0].nombre}" (id ${parecido[0].id}) con la misma fecha y valor — no se importa${m.esCera ? '; si es cera, márcalo "Es cera" en Materiales' : ""}`
    );
    continue;
  }
  resumen.nuevos.push(`Material  ${m.fecha} ${m.nombre} ${pesos(m.costoTotal)}${m.esCera ? " [cera]" : ""} [${m.medioPago}]`);
  if (aplicar) {
    await sql`
      INSERT INTO materiales (nombre, cantidad, unidad, costo_total, proveedor, fecha, notas, es_cera, medio_pago)
      VALUES (${m.nombre}, 0, ${m.esCera ? "g" : "unidad"}, ${m.costoTotal}, ${m.proveedor || ""}, ${m.fecha}::date,
              ${"Cantidad sin dato (importado del Excel) " + marca(m.ref)}, ${!!m.esCera}, ${m.medioPago})
    `;
  }
}

// ---------- Pagos a colaboradores ----------
for (const p of datos.pagosColaboradores) {
  const yaImportado = await sql`SELECT id FROM pagos_trabajadores WHERE notas LIKE ${"%" + marca(p.ref) + "%"}`;
  if (yaImportado.length) {
    resumen.yaImportados.push(`Pago ${p.ref} ${p.colaborador}`);
    continue;
  }
  const encontrados = await sql`SELECT id, nombre FROM trabajadores WHERE lower(nombre) LIKE ${"%" + p.colaborador.toLowerCase() + "%"}`;
  if (encontrados.length > 1) {
    resumen.errores.push(`Pago a ${p.colaborador}: hay ${encontrados.length} colaboradores que coinciden (${encontrados.map((t) => t.nombre).join(", ")}); no se sabe a cuál cargarlo`);
    continue;
  }
  let trabajadorId = encontrados[0]?.id;
  if (trabajadorId) {
    const parecido = await sql`
      SELECT id FROM pagos_trabajadores WHERE trabajador_id = ${trabajadorId} AND fecha = ${p.fecha}::date AND monto = ${p.monto}
    `;
    if (parecido.length) {
      resumen.posiblesDuplicados.push(`Pago ${p.fecha} ${encontrados[0].nombre} ${pesos(p.monto)}: ya existe un pago igual (id ${parecido[0].id}) — no se importa`);
      continue;
    }
  } else {
    resumen.nuevos.push(`Colaborador nuevo: ${p.colaborador} (rol "${p.rolNuevo || "Otro"}")`);
    if (aplicar) {
      const [nuevo] = await sql`
        INSERT INTO trabajadores (nombre, rol, notas) VALUES (${p.colaborador}, ${p.rolNuevo || "Otro"}, 'Creado al importar el Excel de gastos: faltan sus datos')
        RETURNING id
      `;
      trabajadorId = nuevo.id;
    }
  }
  resumen.nuevos.push(`Pago      ${p.fecha} ${encontrados[0]?.nombre || p.colaborador} ${pesos(p.monto)} [${p.metodoPago}]`);
  if (aplicar) {
    await sql`
      INSERT INTO pagos_trabajadores (trabajador_id, concepto, monto, fecha, metodo_pago, notas)
      VALUES (${trabajadorId}, ${p.concepto}, ${p.monto}, ${p.fecha}::date, ${p.metodoPago}, ${"Importado del Excel " + marca(p.ref)})
    `;
  }
}

const seccion = (titulo, lista) => {
  console.log(`${titulo} (${lista.length})`);
  for (const linea of lista) console.log(`  · ${linea}`);
  console.log("");
};
seccion(aplicar ? "Insertados" : "Se insertarían", resumen.nuevos);
seccion("Ya importados antes (se saltan)", resumen.yaImportados);
seccion("Posibles duplicados con datos existentes (no se importan, revisar)", resumen.posiblesDuplicados);
seccion("Errores (no se importan)", resumen.errores);
seccion("No se importan: faltan datos", datos.noImportados || []);

if (resumen.errores.length) process.exitCode = 1;
