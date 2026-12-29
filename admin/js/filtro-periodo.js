/* Filtro por periodo del admin: "Ver por" día, semana, mes, año o rango de
 * fechas, con flechas ‹ › para moverse. Lo usan Ventas de vitrina y Gastos,
 * así que cualquier cambio aquí se ve en las dos páginas.
 *
 * Las fechas son AAAA-MM-DD y se comparan como texto; las cuentas de días se
 * hacen en UTC para que la zona horaria del navegador no corra un día. La
 * semana va de lunes a domingo.
 *
 *   const periodo = crearFiltroPeriodo({
 *     select: document.getElementById("filtro-periodo"),        // <select> con "", dia, semana, mes, anio, rango
 *     contenedor: document.getElementById("control-periodo"),   // donde van la fecha y las flechas
 *     alCambiar: renderizarTabla,
 *     fechas: () => lista.map((x) => x.fecha),                  // para armar la lista de años
 *   });
 *   periodo.rango()    -> [desde, hasta] (inclusive) o null = todas las fechas
 *   periodo.incluye(f) -> true si la fecha f (AAAA-MM-DD, con o sin hora) cae en el periodo (sin fecha = solo si no hay periodo)
 *   periodo.nombre()   -> "Martes, 15 de diciembre de 2026", "Semana del 14 al 20 de diciembre de 2026"...
 *   periodo.limpiar()  -> vuelve a "Todas las fechas"
 *   periodo.redibujar()-> vuelve a dibujar el control (p. ej. cuando cambian los datos y hay años nuevos)
 */
const MESES_PERIODO = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function crearFiltroPeriodo({ select, contenedor, alCambiar, fechas = () => [] }) {
  const hoyBogota = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  let referencia = hoyBogota(); // día que se está mirando (sirve para día, semana, mes y año)
  let rangoDesde = "";
  let rangoHasta = "";

  const aFecha = (iso) => {
    const [a, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(a, m - 1, d));
  };
  const aIso = (fecha) => fecha.toISOString().slice(0, 10);
  const sumarDias = (iso, dias) => {
    const f = aFecha(iso);
    f.setUTCDate(f.getUTCDate() + dias);
    return aIso(f);
  };
  const lunesDe = (iso) => {
    const dia = aFecha(iso).getUTCDay(); // 0 = domingo
    return sumarDias(iso, dia === 0 ? -6 : 1 - dia);
  };
  const ultimoDiaDelMes = (anio, mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate(); // mes 1-12
  const fechaLarga = (iso, conDiaSemana) =>
    aFecha(iso).toLocaleDateString("es-CO", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric", ...(conDiaSemana ? { weekday: "long" } : {}) });
  const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  function rango() {
    const tipo = select.value;
    const [a, m] = referencia.split("-").map(Number);
    if (tipo === "dia") return [referencia, referencia];
    if (tipo === "semana") {
      const lunes = lunesDe(referencia);
      return [lunes, sumarDias(lunes, 6)];
    }
    if (tipo === "mes") return [`${referencia.slice(0, 7)}-01`, `${referencia.slice(0, 7)}-${String(ultimoDiaDelMes(a, m)).padStart(2, "0")}`];
    if (tipo === "anio") return [`${a}-01-01`, `${a}-12-31`];
    if (tipo === "rango") {
      if (!rangoDesde && !rangoHasta) return null;
      return [rangoDesde || "0000-01-01", rangoHasta || "9999-12-31"];
    }
    return null;
  }

  function incluye(fecha) {
    const r = rango();
    if (!r) return true;
    if (!fecha) return false;
    const dia = String(fecha).slice(0, 10); // algunas APIs mandan la fecha con hora ("2026-12-05T00:00:00.000Z")
    return dia >= r[0] && dia <= r[1];
  }

  function nombre() {
    const tipo = select.value;
    const r = rango();
    if (!r) return "Todas las fechas";
    const [desde, hasta] = r;
    const [a, m] = referencia.split("-").map(Number);
    if (tipo === "dia") return mayuscula(fechaLarga(desde, true));
    if (tipo === "semana") {
      if (desde.slice(0, 7) === hasta.slice(0, 7)) return `Semana del ${Number(desde.slice(8))} al ${fechaLarga(hasta)}`;
      return `Semana del ${fechaLarga(desde)} al ${fechaLarga(hasta)}`;
    }
    if (tipo === "mes") return `${mayuscula(MESES_PERIODO[m - 1])} de ${a}`;
    if (tipo === "anio") return `Año ${a}`;
    if (!rangoDesde) return `Hasta el ${fechaLarga(hasta)}`;
    if (!rangoHasta) return `Desde el ${fechaLarga(desde)}`;
    return `Del ${fechaLarga(desde)} al ${fechaLarga(hasta)}`;
  }

  function mover(paso) {
    const tipo = select.value;
    const [a, m, d] = referencia.split("-").map(Number);
    if (tipo === "dia") referencia = sumarDias(referencia, paso);
    else if (tipo === "semana") referencia = sumarDias(referencia, 7 * paso);
    else if (tipo === "mes") {
      const nuevo = new Date(Date.UTC(a, m - 1 + paso, 1));
      const dia = Math.min(d, ultimoDiaDelMes(nuevo.getUTCFullYear(), nuevo.getUTCMonth() + 1));
      referencia = aIso(new Date(Date.UTC(nuevo.getUTCFullYear(), nuevo.getUTCMonth(), dia)));
    } else if (tipo === "anio") {
      referencia = `${a + paso}-${String(m).padStart(2, "0")}-${String(Math.min(d, ultimoDiaDelMes(a + paso, m))).padStart(2, "0")}`;
    }
  }

  function redibujar() {
    const tipo = select.value;
    const flecha = (paso, txt, titulo) =>
      `<button type="button" class="btn btn-borde btn-mover-periodo" data-paso="${paso}" title="${titulo}" style="padding:6px 10px;">${txt}</button>`;
    const etiqueta = (txt) => `<label style="display:block; font-size:0.78rem; color:var(--gris);">${txt}</label>`;
    const botonHoy = (txt) => `<button type="button" class="btn btn-borde btn-periodo-hoy" style="padding:6px 10px; font-size:0.8rem;">${txt}</button>`;
    const [a] = referencia.split("-").map(Number);
    if (tipo === "dia" || tipo === "semana") {
      const esDia = tipo === "dia";
      contenedor.innerHTML = `${flecha(-1, "‹", esDia ? "Día anterior" : "Semana anterior")}
        <div>${etiqueta(esDia ? "Día" : "Cualquier día de la semana")}<input type="date" class="periodo-fecha" value="${referencia}"></div>
        ${flecha(1, "›", esDia ? "Día siguiente" : "Semana siguiente")}
        ${botonHoy(esDia ? "Hoy" : "Esta semana")}`;
    } else if (tipo === "mes") {
      contenedor.innerHTML = `${flecha(-1, "‹", "Mes anterior")}
        <div>${etiqueta("Mes")}<input type="month" class="periodo-mes" value="${referencia.slice(0, 7)}"></div>
        ${flecha(1, "›", "Mes siguiente")}
        ${botonHoy("Este mes")}`;
    } else if (tipo === "anio") {
      const anios = new Set(fechas().filter(Boolean).map((f) => Number(f.slice(0, 4))));
      anios.add(Number(hoyBogota().slice(0, 4)));
      anios.add(a);
      const lista = [...anios].sort((x, y) => y - x);
      contenedor.innerHTML = `${flecha(-1, "‹", "Año anterior")}
        <div>${etiqueta("Año")}<select class="periodo-anio">${lista.map((x) => `<option value="${x}" ${x === a ? "selected" : ""}>${x}</option>`).join("")}</select></div>
        ${flecha(1, "›", "Año siguiente")}`;
    } else if (tipo === "rango") {
      contenedor.innerHTML = `<div>${etiqueta("Desde")}<input type="date" class="periodo-desde" value="${rangoDesde}"></div>
        <div>${etiqueta("Hasta")}<input type="date" class="periodo-hasta" value="${rangoHasta}"></div>`;
    } else {
      contenedor.innerHTML = "";
    }
  }

  function limpiar() {
    select.value = "";
    referencia = hoyBogota();
    rangoDesde = rangoHasta = "";
    redibujar();
  }

  select.addEventListener("change", () => {
    redibujar();
    alCambiar();
  });
  contenedor.addEventListener("click", (e) => {
    const flecha = e.target.closest(".btn-mover-periodo");
    if (flecha) mover(Number(flecha.dataset.paso));
    else if (e.target.closest(".btn-periodo-hoy")) referencia = hoyBogota();
    else return;
    redibujar();
    alCambiar();
  });
  contenedor.addEventListener("change", (e) => {
    const t = e.target;
    if (t.classList.contains("periodo-fecha") && t.value) referencia = t.value;
    else if (t.classList.contains("periodo-mes") && t.value) referencia = `${t.value}-01`;
    else if (t.classList.contains("periodo-anio")) referencia = `${t.value}-01-01`;
    else if (t.classList.contains("periodo-desde")) rangoDesde = t.value;
    else if (t.classList.contains("periodo-hasta")) rangoHasta = t.value;
    else return;
    alCambiar();
  });

  redibujar();
  return { rango, incluye, nombre, limpiar, redibujar };
}

/** Opciones del <select> "Ver por" (para no repetirlas en cada página). */
const OPCIONES_VER_POR_HTML = `
  <option value="">Todas las fechas</option>
  <option value="dia">Día</option>
  <option value="semana">Semana</option>
  <option value="mes">Mes</option>
  <option value="anio">Año</option>
  <option value="rango">Rango de fechas</option>`;

/**
 * "Transferencia: 2 · $160.000 | Efectivo: 1 · $50.000" de una lista.
 * Por defecto agrupa por medioPago y suma monto; campo/monto/etiqueta
 * cambian eso (Pagos usa metodoPago, Materiales suma costoTotal).
 */
function desgloseMedioPagoHTML(lista, { campo = "medioPago", monto = (x) => x.monto, etiqueta = null } = {}) {
  const nombre = etiqueta || ((m) => (m === "sin_dato" ? "Por verificar" : etiquetaMedioPago(m)));
  const porMedio = {};
  for (const x of lista) {
    const clave = x[campo] || "sin_dato";
    porMedio[clave] ??= { n: 0, total: 0 };
    porMedio[clave].n += 1;
    porMedio[clave].total += monto(x);
  }
  return Object.entries(porMedio)
    .sort((x, y) => y[1].total - x[1].total)
    .map(([m, d]) => `${escaparHtml(nombre(m))}: ${d.n} · <strong>${formatearPrecioAdmin(d.total)}</strong>`)
    .join(" &nbsp;|&nbsp; ");
}

/** Texto para buscar sin importar mayúsculas ni tildes ("José" = "jose"). */
function textoBuscable(texto) {
  return String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
