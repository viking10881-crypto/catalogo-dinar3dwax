// Carga en "Pagos a colaboradores" los pagos de la hoja "PAGOS A DISEÑADORES"
// del Excel "CONTROL DE DISEÑOS" que todavía no están en el programa.
//
//   node --env-file=.env.local scripts/importar-pagos-disenadores.mjs            # solo muestra
//   node --env-file=.env.local scripts/importar-pagos-disenadores.mjs --aplicar  # escribe
//
// Idempotente: cada fila lleva una marca [excel:disenos-N] en las notas y no
// se vuelve a insertar si ya existe. Requiere que pagos_trabajadores.fecha
// acepte NULL (scripts/schema.sql) por el pago de la Profe Ana, que el Excel
// no trae con fecha: queda "Sin fecha" para que la pongan desde el admin.
import { getSql } from "../lib/db.js";

const aplicar = process.argv.includes("--aplicar");

// Colaborador por nombre exacto en la tabla trabajadores (se verifica abajo).
// "JUAN ESTEBAN" del Excel = "Juan Diseñador La Ceiba Personal" (confirmado
// por el dueño del negocio el 2026-12-23).
const PAGOS = [
  { marca: "disenos-1", colaborador: "pakistan", monto: 200000, fecha: "2026-11-21", concepto: "3 diseños (50 USD)" },
  { marca: "disenos-2", colaborador: "PROFE ANA  DISEÑADORA", monto: 460000, fecha: null, concepto: "5 diseños" },
  { marca: "disenos-3", colaborador: "Juan Diseñador La Ceiba Personal", monto: 600000, fecha: "2026-11-22", concepto: "8 diseños" },
  { marca: "disenos-4", colaborador: "RAZZ DISEÑADOR", monto: 376000, fecha: "2026-11-28", concepto: "7 diseños (94 USD)" },
  { marca: "disenos-5", colaborador: "Juan Diseñador La Ceiba Personal", monto: 870000, fecha: "2026-12-07", concepto: "Pago diseños (el Excel no anota cuántos)" },
];

const sql = getSql();
const fmt = (n) => "$" + Math.round(n).toLocaleString("es-CO");

const filas = [];
for (const p of PAGOS) {
  const t = await sql`SELECT id FROM trabajadores WHERE nombre = ${p.colaborador}`;
  if (t.length !== 1) throw new Error(`Colaborador "${p.colaborador}": se esperaba 1, hay ${t.length}`);
  const notas = `Importado del Excel CONTROL DE DISEÑOS [excel:${p.marca}]`;
  const ya = await sql`SELECT id FROM pagos_trabajadores WHERE notas LIKE ${"%[excel:" + p.marca + "]%"}`;
  filas.push({ ...p, trabajadorId: t[0].id, notas, yaExiste: ya.length > 0 });
}

console.log(aplicar ? "== APLICANDO ==" : "== SOLO MUESTRA (usa --aplicar para escribir) ==");
let total = 0;
for (const f of filas) {
  console.log(`${f.yaExiste ? "YA EXISTE, se omite" : "NUEVO"} | ${f.colaborador} (id ${f.trabajadorId}) | ${fmt(f.monto)} | ${f.fecha ?? "SIN FECHA"} | ${f.concepto}`);
  if (!f.yaExiste) total += f.monto;
}
console.log(`Total a cargar: ${fmt(total)}`);

if (aplicar) {
  const col = await sql`SELECT is_nullable FROM information_schema.columns WHERE table_name = 'pagos_trabajadores' AND column_name = 'fecha'`;
  if (col[0]?.is_nullable !== "YES") throw new Error("Primero corre la migración (npm run db:migrate): la fecha del pago todavía es obligatoria");
  const nuevos = filas.filter((f) => !f.yaExiste);
  if (nuevos.length) {
    // Una sola sentencia: o entran todos o ninguno (el driver HTTP no tiene transacciones).
    await sql`
      INSERT INTO pagos_trabajadores (trabajador_id, concepto, monto, fecha, metodo_pago, notas)
      SELECT x.trabajador_id, x.concepto, x.monto, x.fecha, 'Otro', x.notas
      FROM jsonb_to_recordset(${JSON.stringify(
        nuevos.map((f) => ({
          trabajador_id: f.trabajadorId,
          concepto: f.concepto + " (importado del Excel CONTROL DE DISEÑOS)",
          monto: f.monto,
          fecha: f.fecha,
          notas: f.notas,
        }))
      )}::jsonb) AS x(trabajador_id int, concepto text, monto numeric, fecha date, notas text)`;
  }
  console.log(`Listo: ${nuevos.length} pago(s) insertado(s).`);
}
