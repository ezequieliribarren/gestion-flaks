'use strict';

const db = require('../db');

function mesPrefijo(anio, mes) {
  return `${anio}-${String(mes).padStart(2, '0')}`;
}

// Porcentaje de gastos que carga German (el resto lo carga Ezequiel).
function repartoGastosGerman() {
  const v = parseFloat(process.env.GASTOS_REPARTO_GERMAN);
  if (isNaN(v) || v < 0 || v > 100) return 50;
  return v;
}

// Monto de un recurrente vigente en un período puntual ('YYYY-MM'), según su
// historial de precios (recurrente_montos). Si todavía no tiene historial cargado
// para ese momento (ej. nunca se editó desde que existe esta función), usa el monto
// actual del recurrente como mejor aproximación disponible.
function montoVigente(recurrenteId, periodo, montoActual) {
  const fila = db.prepare(
    'SELECT monto FROM recurrente_montos WHERE recurrente_id = ? AND vigente_desde <= ? ORDER BY vigente_desde DESC LIMIT 1'
  ).get(recurrenteId, periodo);
  return fila ? fila.monto : montoActual;
}

// Registra un cambio de precio de un recurrente sin alterar los meses ya facturados:
// la primera vez que se edita, "congela" el monto anterior desde siempre (para que
// los meses pasados sigan viéndose como se facturaron), y el nuevo monto rige desde
// el mes en curso en adelante.
function registrarCambioMonto(recurrenteId, montoAnterior, montoNuevo, periodoDesde, usuario) {
  if (montoAnterior === montoNuevo) return;
  const tieneHistorial = db.prepare('SELECT 1 FROM recurrente_montos WHERE recurrente_id = ? LIMIT 1').get(recurrenteId);
  if (!tieneHistorial) {
    db.prepare('INSERT INTO recurrente_montos (recurrente_id, monto, vigente_desde, creado_por) VALUES (?, ?, ?, ?)')
      .run(recurrenteId, montoAnterior, '0000-01', usuario);
  }
  db.prepare(`
    INSERT INTO recurrente_montos (recurrente_id, monto, vigente_desde, creado_por) VALUES (?, ?, ?, ?)
    ON CONFLICT(recurrente_id, vigente_desde) DO UPDATE SET monto = excluded.monto, creado_por = excluded.creado_por
  `).run(recurrenteId, montoNuevo, periodoDesde, usuario);
}

// Historial de los últimos `meses` períodos de un trabajo recurrente (desde su
// "desde" o como máximo `meses` atrás, hasta el mes actual — nunca futuro), para
// poder atribuir un pago atrasado al mes que realmente corresponde en vez de
// asumir que es el mes en curso. También detecta el caso típico de error: un mes
// más nuevo ya marcado como pagado mientras uno más viejo sigue pendiente.
function historialRecurrente(recurrente, meses = 6) {
  const hoy = new Date();
  const prefijoActual = mesPrefijo(hoy.getFullYear(), hoy.getMonth() + 1);
  const desde = recurrente.desde || '0000-01';

  const periodos = [];
  let y = hoy.getFullYear();
  let m = hoy.getMonth() + 1;
  for (let i = 0; i < meses; i++) {
    const p = mesPrefijo(y, m);
    if (p < desde) break;
    periodos.unshift(p);
    m -= 1;
    if (m < 1) { m = 12; y -= 1; }
  }
  if (!periodos.length) periodos.push(prefijoActual);

  const placeholders = periodos.map(() => '?').join(',');
  const pagosPorPeriodo = {};
  db.prepare(`SELECT periodo, monto, fecha_pago, registrado_por FROM pagos_recurrentes WHERE recurrente_id = ? AND periodo IN (${placeholders})`)
    .all(recurrente.id, ...periodos)
    .forEach((p) => { (pagosPorPeriodo[p.periodo] = pagosPorPeriodo[p.periodo] || []).push(p); });

  const filas = periodos.map((periodo) => {
    const monto = montoVigente(recurrente.id, periodo, recurrente.monto_mensual);
    const pagos = (pagosPorPeriodo[periodo] || []).slice().sort((a, b) => (a.fecha_pago < b.fecha_pago ? -1 : 1));
    const pagado = pagos.reduce((a, p) => a + Number(p.monto || 0), 0);
    const restante = Math.max(0, monto - pagado);
    const estado = restante <= 0.005 ? 'pagado' : (pagado > 0 ? 'parcial' : 'pendiente');
    return { periodo, monto, pagado, restante, estado, fecha_pago: pagos.length ? pagos[pagos.length - 1].fecha_pago : null };
  });

  const masAntiguoPendiente = (filas.find((f) => f.estado !== 'pagado') || { periodo: prefijoActual }).periodo;
  const mesesAtrasados = filas.filter((f) => f.estado !== 'pagado' && f.periodo < prefijoActual).length;
  // Inconsistente: hay un período pagado con, antes que él, alguno sin pagar del todo.
  const inconsistente = filas.some((f, i) => f.estado === 'pagado' && filas.slice(0, i).some((g) => g.estado !== 'pagado'));

  return { filas, masAntiguoPendiente, mesesAtrasados, inconsistente };
}

// Filas de facturación de un mes.
// opts.incluirPotenciales: si es true, incluye trabajos recurrentes de clientes 'potencial'.
function facturacionDelMes(anio, mes, opts = {}) {
  const prefijo = mesPrefijo(anio, mes);
  const incluirPotenciales = !!opts.incluirPotenciales;

  const hoyISO = new Date().toISOString().slice(0, 10);
  const recurrentes = db.prepare(`
    SELECT tr.id, tr.nombre AS concepto, tr.monto_mensual AS monto, tr.dia_de_cobro,
           tr.reparto_german, tr.reparto_ezequiel,
           c.id AS cliente_id, c.nombre AS cliente, c.logo AS cliente_logo, c.estado AS cliente_estado
    FROM trabajos_recurrentes tr
    JOIN clientes c ON c.id = tr.cliente_id
    WHERE tr.activo = 1
      AND (tr.desde IS NULL OR tr.desde <= ?)
      AND (c.estado = 'activo' OR (? = 1 AND c.estado = 'potencial'))
    ORDER BY c.nombre, tr.nombre
  `).all(prefijo, incluirPotenciales ? 1 : 0);

  // Pagos (parciales o completos) del período, agrupados por trabajo recurrente.
  const pagosPorRecurrente = {};
  db.prepare('SELECT recurrente_id, monto, fecha_pago FROM pagos_recurrentes WHERE periodo = ?').all(prefijo).forEach((p) => {
    (pagosPorRecurrente[p.recurrente_id] = pagosPorRecurrente[p.recurrente_id] || []).push(p);
  });

  // Trabajos del mes (pendiente | potencial), pagados o no. Un trabajo pendiente
  // se puede cobrar en varias cuotas (pagos_unicos); se sigue mostrando el mes
  // de su 'fecha' aunque ya esté totalmente cobrado.
  const unicos = db.prepare(`
    SELECT tu.id, tu.nombre AS concepto, tu.monto, tu.fecha,
           tu.reparto_german, tu.reparto_ezequiel, tu.estado AS trabajo_estado,
           c.id AS cliente_id, c.nombre AS cliente, c.logo AS cliente_logo, c.estado AS cliente_estado
    FROM trabajos_unicos tu
    JOIN clientes c ON c.id = tu.cliente_id
    WHERE substr(tu.fecha, 1, 7) = ?
      AND (tu.estado = 'pendiente' OR ? = 1)
    ORDER BY tu.fecha, c.nombre
  `).all(prefijo, incluirPotenciales ? 1 : 0);

  // Pagos (parciales o completos) de esos trabajos, agrupados por trabajo.
  const pagosPorTrabajo = {};
  if (unicos.length) {
    const placeholders = unicos.map(() => '?').join(',');
    db.prepare(`SELECT trabajo_id, monto, fecha FROM pagos_unicos WHERE trabajo_id IN (${placeholders})`)
      .all(...unicos.map((u) => u.id))
      .forEach((p) => { (pagosPorTrabajo[p.trabajo_id] = pagosPorTrabajo[p.trabajo_id] || []).push(p); });
  }

  // Cobros ya realizados cuyo trabajo pertenece a este mes (fecha_trabajo), sin
  // importar en qué mes se haya cobrado realmente (fecha).
  const cobros = db.prepare(`
    SELECT co.id, co.concepto, co.monto, co.fecha_trabajo AS fecha, co.fecha AS fecha_cobro,
           co.reparto_german, co.reparto_ezequiel,
           c.id AS cliente_id, c.nombre AS cliente, c.logo AS cliente_logo, c.estado AS cliente_estado
    FROM cobros co
    JOIN clientes c ON c.id = co.cliente_id
    WHERE substr(co.fecha_trabajo, 1, 7) = ?
    ORDER BY co.fecha_trabajo, c.nombre
  `).all(prefijo);

  const esMesActual = prefijo === hoyISO.slice(0, 7);
  const mesPasado = prefijo < hoyISO.slice(0, 7);

  const filas = [];
  for (const r0 of recurrentes) {
    const r = { ...r0, monto: montoVigente(r0.id, prefijo, r0.monto) };
    const rowPotencial = r.cliente_estado === 'potencial';
    const f = armarFila(r, 'recurrente', rowPotencial);
    const pagos = (pagosPorRecurrente[r.id] || []).slice().sort((a, b) => (a.fecha_pago < b.fecha_pago ? -1 : 1));
    f.pagos = pagos;
    f.pagado = pagos.reduce((a, p) => a + Number(p.monto || 0), 0);
    f.restante = Math.max(0, f.monto - f.pagado);
    f.cobrado = f.pagado > 0 && f.restante <= 0.005;
    f.pago_parcial = f.pagado > 0 && f.restante > 0.005;
    f.fecha_pago = pagos.length ? pagos[pagos.length - 1].fecha_pago : null;
    // pendiente/vencido mientras quede saldo (y no sea un cliente potencial / proyección)
    if (f.restante > 0.005 && !rowPotencial) {
      const venceDia = Number(r.dia_de_cobro) || null;
      const hoyDia = Number(hoyISO.slice(8, 10));
      f.pendiente = true;
      f.vencido = mesPasado || (esMesActual && venceDia && hoyDia > venceDia);
      f.vence_dia = venceDia;
    }
    filas.push(f);
  }
  for (const u of unicos) {
    const f = armarFila(u, 'unico', u.trabajo_estado === 'potencial');
    const pagos = (pagosPorTrabajo[u.id] || []).slice().sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
    f.pagos = pagos;
    f.pagado = pagos.reduce((a, p) => a + Number(p.monto || 0), 0);
    f.restante = Math.max(0, f.monto - f.pagado);
    f.cobrado = f.pagado > 0 && f.restante <= 0.005;
    f.pago_parcial = f.pagado > 0 && f.restante > 0.005;
    f.fecha_cobro = pagos.length ? pagos[pagos.length - 1].fecha : null;
    if (u.trabajo_estado === 'pendiente' && f.restante > 0.005) f.pendiente = true;
    filas.push(f);
  }
  for (const co of cobros) {
    const f = armarFila(co, 'cobro', false);
    f.cobrado = true;
    f.fecha_cobro = co.fecha_cobro;
    f.pagado = f.monto;
    filas.push(f);
  }

  const totales = filas.reduce(
    (acc, f) => {
      acc.total += f.monto;
      acc.german += f.parte_german;
      acc.ezequiel += f.parte_ezequiel;
      acc.cobrado += f.pagado;
      acc.pendiente += Math.max(0, f.monto - f.pagado);
      return acc;
    },
    { total: 0, german: 0, ezequiel: 0, pendiente: 0, cobrado: 0 }
  );

  return { filas, totales };
}

function armarFila(r, tipo, esPotencial) {
  const monto = Number(r.monto || 0);
  const pg = Number(r.reparto_german || 0);
  const pe = Number(r.reparto_ezequiel || 0);
  return {
    id: r.id,
    tipo,
    concepto: r.concepto,
    cliente: r.cliente,
    cliente_id: r.cliente_id,
    cliente_logo: r.cliente_logo,
    cliente_estado: r.cliente_estado,
    es_potencial: !!esPotencial,
    fecha: r.fecha || null,
    monto,
    reparto_german: pg,
    reparto_ezequiel: pe,
    parte_german: monto * (pg / 100),
    parte_ezequiel: monto * (pe / 100),
  };
}

const SOCIOS = ['German', 'Ezequiel'];

// Cuenta corriente de gastos: sobre un conjunto de gastos NO saldados, calcula
// cuánto puso de más cada socio y cuánto tiene que pagarle al otro para igualar.
function calcularCuentaCorriente(gastosPendientes) {
  const frente = { German: 0, Ezequiel: 0 };
  let total = 0;
  for (const g of gastosPendientes) {
    const m = Number(g.monto || 0);
    total += m;
    if (SOCIOS.includes(g.pagado_por)) frente[g.pagado_por] += m;
  }
  const baseCadaUno = total / 2;
  const balanceGerman = Math.round((frente.German - baseCadaUno) * 100) / 100; // + a favor / - en contra
  const igualado = Math.abs(balanceGerman) < 0.005;
  return {
    total,
    frenteGerman: frente.German,
    frenteEzequiel: frente.Ezequiel,
    baseCadaUno,
    balanceGerman,
    balanceEzequiel: -balanceGerman,
    igualado,
    deQuien: balanceGerman < 0 ? 'German' : 'Ezequiel',
    aQuien: balanceGerman < 0 ? 'Ezequiel' : 'German',
    montoAIgualar: Math.abs(balanceGerman),
  };
}

// Filas de gastos de un mes: recurrentes activos + únicos con fecha en el mes.
// - total / totalSaldado: lo que efectivamente pasa a Caja (sólo gastos saldados).
// - totalPendiente + cuentaCorriente: gastos sin saldar, para igualar a fin de mes.
function gastosDelMes(anio, mes) {
  const prefijo = mesPrefijo(anio, mes);

  const filas = db.prepare(`
    SELECT id, descripcion, monto, tipo, fecha, categoria, creado_por, pagado_por, saldado
    FROM gastos
    WHERE (tipo = 'recurrente' AND activo = 1)
       OR (tipo = 'unico' AND substr(fecha, 1, 7) = ?)
    ORDER BY saldado ASC, tipo DESC, fecha
  `).all(prefijo);

  let totalSaldado = 0;
  let totalPendiente = 0;
  const pendientes = [];
  for (const g of filas) {
    const m = Number(g.monto || 0);
    if (g.saldado) {
      totalSaldado += m;
    } else {
      totalPendiente += m;
      pendientes.push(g);
    }
  }

  return {
    filas,
    total: totalSaldado,
    totalSaldado,
    totalPendiente,
    cuentaCorriente: calcularCuentaCorriente(pendientes),
  };
}

// Cuenta corriente global (todos los gastos únicos sin saldar, de cualquier mes).
function cuentaCorrienteGlobal() {
  const pendientes = db.prepare(
    "SELECT monto, pagado_por, fecha FROM gastos WHERE saldado = 0 AND tipo = 'unico'"
  ).all();
  return calcularCuentaCorriente(pendientes);
}

// Caja consolidada del mes.
function cajaDelMes(anio, mes, opts = {}) {
  const fact = facturacionDelMes(anio, mes, opts);
  const gastos = gastosDelMes(anio, mes);

  const pg = repartoGastosGerman() / 100;
  const gastosGerman = gastos.total * pg;
  const gastosEzequiel = gastos.total * (1 - pg);

  const netoTotal = fact.totales.total - gastos.total;
  const netoGerman = fact.totales.german - gastosGerman;
  const netoEzequiel = fact.totales.ezequiel - gastosEzequiel;

  return {
    facturacion: fact,
    gastos,
    repartoGastosGermanPct: repartoGastosGerman(),
    gastosGerman,
    gastosEzequiel,
    gastosPendientes: gastos.totalPendiente,
    netoTotal,
    netoGerman,
    netoEzequiel,
  };
}

module.exports = {
  facturacionDelMes,
  gastosDelMes,
  cajaDelMes,
  cuentaCorrienteGlobal,
  calcularCuentaCorriente,
  repartoGastosGerman,
  montoVigente,
  registrarCambioMonto,
  historialRecurrente,
  SOCIOS,
};
