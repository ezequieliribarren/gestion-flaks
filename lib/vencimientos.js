'use strict';

const db = require('../db');
const fmt = require('./format');
const { notificarAdmins } = require('./participacion');

let ultimaRevision = 0;

// 3 días antes (o menos, si el server estuvo caído justo esos días) de la fecha de
// un vencimiento de cliente activo y todavía no notificado, crea una notificación
// directa (sin pasar por tareas). Idempotente vía vencimientos.notificado_en: no se
// dispara dos veces para la misma fecha, pero si se edita la fecha (routes/clientes.js)
// se limpia y puede volver a avisar. Solo mira vencimientos de clientes (cliente_id
// no nulo): los internos de Flaks ya no se gestionan desde la plataforma.
function revisar() {
  const { iso } = fmt.ahora();
  const limite = new Date(iso + 'T00:00:00');
  limite.setDate(limite.getDate() + 3);
  const fechaLimite = limite.toISOString().slice(0, 10);

  const pendientes = db.prepare(`
    SELECT v.*, c.nombre AS cliente_nombre
    FROM vencimientos v JOIN clientes c ON c.id = v.cliente_id
    WHERE v.activo = 1 AND v.notificado_en IS NULL AND v.fecha <= ?
  `).all(fechaLimite);

  let creadas = 0;
  for (const v of pendientes) {
    const nombre = `Renovar ${v.nombre} - ${v.cliente_nombre}`;
    notificarAdmins('vencimiento', v.id, `${nombre}: vence el ${fmt.formatFecha(v.fecha)}.`, '/clientes/' + v.cliente_id, null);
    db.prepare('UPDATE vencimientos SET notificado_en = ? WHERE id = ?').run(iso, v.id);
    creadas++;
  }
  return creadas;
}

// Vencimientos de clientes activos que vencen pronto (incluye vencidos), para
// mostrar en Inicio sin pasar por tareas ni notificaciones.
function proximos(limiteDias = 14) {
  const filas = db.prepare(`
    SELECT v.id, v.nombre, v.fecha, v.cliente_id, c.nombre AS cliente_nombre
    FROM vencimientos v JOIN clientes c ON c.id = v.cliente_id
    WHERE v.activo = 1
    ORDER BY v.fecha
  `).all();
  const { iso } = fmt.ahora();
  return filas
    .map((v) => ({ ...v, dias: Math.round((Date.parse(v.fecha) - Date.parse(iso)) / 86400000) }))
    .filter((v) => v.dias <= limiteDias);
}

// Versión "barata" para el middleware: revisa como máximo cada 1 hora.
function revisarThrottled() {
  const ahora = Date.now();
  if (ahora - ultimaRevision < 60 * 60 * 1000) return;
  ultimaRevision = ahora;
  try { revisar(); } catch (e) { console.error('revisar vencimientos:', e.message); }
}

module.exports = { revisar, revisarThrottled, proximos };
