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

const PRIORIDADES_TAREA = ['baja', 'media', 'alta'];
const ESTADOS_TAREA = ['pendiente', 'en_proceso', 'en_revision', 'completada', 'bloqueada'];

// Sub-tablas "simples" (servicio_id + un puñado de campos planos): se administran
// con las mismas 3 rutas genéricas en routes/servicios.js en vez de repetir el
// mismo CRUD 6 veces. Cada entrada define su tabla y qué columnas acepta del body.
const SUBTABLAS = {
  condiciones: { tabla: 'servicio_condiciones', campos: ['etiqueta', 'valor'] },
  publico: { tabla: 'servicio_publico', campos: ['tipo', 'texto'] },
  herramientas: { tabla: 'servicio_herramientas', campos: ['nombre', 'categoria', 'gasto_id'] },
  responsables: { tabla: 'servicio_responsables', campos: ['persona', 'area'] },
  estrategia: { tabla: 'servicio_estrategia', campos: ['canal', 'tipo', 'nota'] },
  objetivos: { tabla: 'servicio_objetivos', campos: ['texto', 'meta_valor', 'meta_unidad', 'periodo'] },
  costos: { tabla: 'servicio_costos', campos: ['concepto', 'monto', 'tipo', 'nota', 'plan_id'] },
  horas: { tabla: 'servicio_horas', campos: ['actividad', 'horas_german', 'horas_ezequiel', 'plan_id'] },
};

// Para las rutas genéricas de SUBTABLAS: cómo completar un campo que llegó vacío.
// NUM_NULL = columnas numéricas/FK que sí admiten NULL (plan_id, gasto_id, meta_valor).
// NUM_ZERO = columnas numéricas con NOT NULL DEFAULT 0 en schema.sql (monto, horas_*).
// Cualquier otro campo es texto con NOT NULL DEFAULT '' (o nullable, da igual) → ''.
const SUBTABLAS_NUM_NULL = ['plan_id', 'gasto_id', 'meta_valor'];
const SUBTABLAS_NUM_ZERO = ['monto', 'horas_german', 'horas_ezequiel'];

function listar({ incluirArchivados = false } = {}) {
  const sql = incluirArchivados
    ? 'SELECT * FROM servicios ORDER BY orden, numero_catalogo'
    : 'SELECT * FROM servicios WHERE archivado = 0 ORDER BY orden, numero_catalogo';
  return db.prepare(sql).all();
}

function obtener(id) {
  return db.prepare('SELECT * FROM servicios WHERE id = ?').get(id);
}

function planes(servicioId) {
  const filas = db.prepare('SELECT * FROM servicio_planes WHERE servicio_id = ? ORDER BY orden, id').all(servicioId);
  const entregables = db.prepare('SELECT * FROM servicio_entregables WHERE plan_id = ? ORDER BY orden, id');
  return filas.map((p) => ({ ...p, entregables: entregables.all(p.id) }));
}

// Planes con sus costos y horas propios (plan_id != null), para alimentar la
// calculadora de rentabilidad (lib/servicios-calculadora.js). Los costos/horas a
// nivel servicio (plan_id NULL) no entran acá: la calculadora multiplica por
// "cantidad vendida de este plan", y esos costos generales no escalan con ventas.
function planesParaCalculo(servicioId) {
  const filas = db.prepare('SELECT * FROM servicio_planes WHERE servicio_id = ? ORDER BY orden, id').all(servicioId);
  const costos = db.prepare('SELECT * FROM servicio_costos WHERE plan_id = ?');
  const horas = db.prepare('SELECT * FROM servicio_horas WHERE plan_id = ?');
  return filas.map((p) => ({ ...p, costos: costos.all(p.id), horas: horas.all(p.id) }));
}

function subtabla(nombre, servicioId) {
  const def = SUBTABLAS[nombre];
  if (!def) return [];
  return db.prepare(`SELECT * FROM ${def.tabla} WHERE servicio_id = ? ORDER BY orden, id`).all(servicioId);
}

function tareas(servicioId) {
  return db.prepare('SELECT * FROM servicio_tareas WHERE servicio_id = ? ORDER BY orden, id').all(servicioId);
}

function versiones(servicioId) {
  return db.prepare('SELECT * FROM servicio_versiones WHERE servicio_id = ? ORDER BY fecha DESC, id DESC').all(servicioId);
}

// null = todavía no tiene ningún ítem en el checklist de implementación.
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

// Historial campo a campo (Fase 9). No guarda si el valor no cambió.
function registrarVersion(servicioId, tabla, campo, valorAnterior, valorNuevo, usuario) {
  const va = valorAnterior == null ? null : String(valorAnterior);
  const vn = valorNuevo == null ? null : String(valorNuevo);
  if (va === vn) return;
  db.prepare(`
    INSERT INTO servicio_versiones (servicio_id, tabla, campo, valor_anterior, valor_nuevo, usuario)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(servicioId, tabla, campo, va, vn, usuario || null);
}

// Compara una fila antes/después (o alta/baja, pasando null del lado que falte)
// campo por campo y registra cada diferencia real en servicio_versiones.
function registrarCambiosFila(servicioId, tabla, filaAntes, filaDespues, usuario, camposOmitir) {
  const omitir = new Set(camposOmitir || ['id', 'servicio_id', 'orden', 'creado_en']);
  const claves = new Set([...(filaAntes ? Object.keys(filaAntes) : []), ...(filaDespues ? Object.keys(filaDespues) : [])]);
  claves.forEach((campo) => {
    if (omitir.has(campo)) return;
    const antes = filaAntes ? filaAntes[campo] : null;
    const despues = filaDespues ? filaDespues[campo] : null;
    registrarVersion(servicioId, tabla, campo, antes, despues, usuario);
  });
}

module.exports = {
  MODALIDADES, MODALIDAD_LABEL, ESTADOS_DEFINICION, ESTADOS_COMERCIAL, ESTADOS_IMPLEMENTACION, RESPONSABLES,
  PRIORIDADES_TAREA, ESTADOS_TAREA, SUBTABLAS, SUBTABLAS_NUM_NULL, SUBTABLAS_NUM_ZERO,
  listar, obtener, planes, planesParaCalculo, subtabla, tareas, versiones, avanceImplementacion, resumen,
  registrarVersion, registrarCambiosFila,
};
