'use strict';

const db = require('../db');

const MODALIDADES = ['pago_unico', 'mensual', 'implementacion', 'pendiente'];
const MODALIDAD_LABEL = {
  pago_unico: 'Pago único',
  mensual: 'Mensual',
  implementacion: 'Implementación',
  pendiente: 'Pendiente',
};

const ESTADOS_DEFINICION = ['pendiente', 'completo'];
const ESTADOS_COMERCIAL = ['pendiente', 'activo', 'pausado'];
const ESTADOS_IMPLEMENTACION = ['pendiente', 'en_progreso', 'completo'];
const RESPONSABLES = ['German', 'Ezequiel', 'Ambos'];

function listar({ incluirArchivados = false } = {}) {
  const sql = incluirArchivados
    ? 'SELECT * FROM servicios ORDER BY orden, numero_catalogo'
    : 'SELECT * FROM servicios WHERE archivado = 0 ORDER BY orden, numero_catalogo';
  return db.prepare(sql).all();
}

function obtener(id) {
  return db.prepare('SELECT * FROM servicios WHERE id = ?').get(id);
}

// null = todavía no tiene ningún ítem en el checklist de implementación (Fase 8).
function avanceImplementacion(servicioId) {
  const filas = db.prepare('SELECT estado FROM servicio_tareas WHERE servicio_id = ?').all(servicioId);
  if (!filas.length) return null;
  const hechas = filas.filter((f) => f.estado === 'completada').length;
  return { total: filas.length, hechas, pct: Math.round((hechas / filas.length) * 100) };
}

function resumen(servicios) {
  return {
    total: servicios.length,
    definidos: servicios.filter((s) => s.estado_definicion === 'completo').length,
    pendientesDefinicion: servicios.filter((s) => s.estado_definicion !== 'completo').length,
    comercialmenteActivos: servicios.filter((s) => s.estado_comercial === 'activo').length,
    enImplementacion: servicios.filter((s) => s.estado_implementacion === 'en_progreso').length,
  };
}

module.exports = {
  MODALIDADES, MODALIDAD_LABEL, ESTADOS_DEFINICION, ESTADOS_COMERCIAL, ESTADOS_IMPLEMENTACION, RESPONSABLES,
  listar, obtener, avanceImplementacion, resumen,
};
