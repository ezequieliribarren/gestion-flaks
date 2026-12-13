'use strict';

const express = require('express');
const db = require('../db');
const audit = require('../lib/audit');
const {
  MODALIDADES, MODALIDAD_LABEL, ESTADOS_DEFINICION, ESTADOS_COMERCIAL, ESTADOS_IMPLEMENTACION, RESPONSABLES,
  PRIORIDADES_TAREA, ESTADOS_TAREA, SUBTABLAS, SUBTABLAS_NUM_NULL, SUBTABLAS_NUM_ZERO,
  listar, obtener, planes, planesParaCalculo, subtabla, tareas, versiones, avanceImplementacion, resumen,
  registrarVersion, registrarCambiosFila,
} = require('../lib/servicios');
const { rentabilidadPlan, calcularRentabilidad } = require('../lib/servicios-calculadora');

const router = express.Router();

const VALOR_HORA_DEFECTO = 12000; // ver sección 13 del prompt: German y Ezequiel a $12.000/hora.

router.get('/', (req, res) => {
  const servicios = listar().map((s) => ({ ...s, avance: avanceImplementacion(s.id) }));
  const vista = req.query.vista === 'tabla' ? 'tabla' : 'tarjetas';
  res.render('servicios/index', {
    titulo: 'Servicios',
    servicios,
    resumenServicios: resumen(servicios),
    vista,
    MODALIDAD_LABEL,
  });
});

router.get('/:id', (req, res) => {
  const servicio = obtener(req.params.id);
  if (!servicio) return res.redirect('/servicios');

  const planesFicha = planes(servicio.id);
  const planesCalc = planesParaCalculo(servicio.id);
  const rentabilidadPorPlan = planesCalc.map((p) => ({ plan: p, ...rentabilidadPlan(p, VALOR_HORA_DEFECTO, VALOR_HORA_DEFECTO) }));

  // Calculadora interactiva (sección 15): toma cantidades/publicidad/valores-hora de
  // la query string para poder simular sin JS ni endpoints aparte; si no vienen, usa
  // el escenario inicial aprobado (1 landing base, 1 con FlaksBot, 4 SEO, $100.000 pub).
  const q = req.query;
  const cantidades = {};
  planesCalc.forEach((p) => { cantidades[p.id] = q['cant_' + p.id] != null ? Number(q['cant_' + p.id]) : (p.orden === 0 ? 1 : (p.orden === 1 ? 1 : 0)); });
  const calc = calcularRentabilidad({
    planes: planesCalc,
    cantidades,
    valorHoraGerman: q.vg != null ? Number(q.vg) : VALOR_HORA_DEFECTO,
    valorHoraEzequiel: q.ve != null ? Number(q.ve) : VALOR_HORA_DEFECTO,
    publicidad: q.pub != null ? Number(q.pub) : 100000,
    otrosGastos: q.otros != null ? Number(q.otros) : 0,
  });

  const gastosAsociados = db.prepare(`
    SELECT gsa.*, g.descripcion, g.monto AS monto_gasto, g.fecha
    FROM gasto_servicio_asignaciones gsa JOIN gastos g ON g.id = gsa.gasto_id
    WHERE gsa.servicio_id = ? ORDER BY g.fecha DESC
  `).all(servicio.id);
  const gastosDisponibles = db.prepare('SELECT id, descripcion, monto, fecha FROM gastos WHERE activo = 1 ORDER BY fecha DESC LIMIT 200').all();

  const cobrosAsociados = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(monto),0) AS total FROM cobros WHERE servicio_id = ?').get(servicio.id);
  const recurrentesAsociados = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(monto_mensual),0) AS total FROM trabajos_recurrentes WHERE servicio_id = ? AND activo = 1').get(servicio.id);
  const unicosAsociados = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(monto),0) AS total FROM trabajos_unicos WHERE servicio_id = ? AND estado = 'pendiente'").get(servicio.id);
  const usuarios = db.prepare('SELECT id, nombre FROM users ORDER BY nombre').all();

  res.render('servicios/detalle', {
    titulo: servicio.nombre,
    servicio,
    avance: avanceImplementacion(servicio.id),
    MODALIDAD_LABEL, MODALIDADES, RESPONSABLES, PRIORIDADES_TAREA, ESTADOS_TAREA,
    planesFicha,
    rentabilidadPorPlan,
    calc,
    calcInputs: { cantidades, vg: q.vg != null ? Number(q.vg) : VALOR_HORA_DEFECTO, ve: q.ve != null ? Number(q.ve) : VALOR_HORA_DEFECTO, pub: q.pub != null ? Number(q.pub) : 100000, otros: q.otros != null ? Number(q.otros) : 0 },
    condiciones: subtabla('condiciones', servicio.id),
    publico: subtabla('publico', servicio.id),
    herramientas: subtabla('herramientas', servicio.id),
    costos: subtabla('costos', servicio.id),
    horas: subtabla('horas', servicio.id),
    responsables: subtabla('responsables', servicio.id),
    estrategia: subtabla('estrategia', servicio.id),
    objetivos: subtabla('objetivos', servicio.id),
    tareas: tareas(servicio.id),
    versiones: versiones(servicio.id),
    gastosAsociados,
    gastosDisponibles,
    cobrosAsociados,
    recurrentesAsociados,
    unicosAsociados,
    usuarios,
  });
});

router.get('/:id/editar', (req, res) => {
  const servicio = obtener(req.params.id);
  if (!servicio) return res.redirect('/servicios');
  res.render('servicios/editar', {
    titulo: 'Editar · ' + servicio.nombre,
    servicio,
    MODALIDADES,
    MODALIDAD_LABEL,
    ESTADOS_DEFINICION,
    ESTADOS_COMERCIAL,
    ESTADOS_IMPLEMENTACION,
    RESPONSABLES,
  });
});

router.post('/:id', (req, res) => {
  const servicio = obtener(req.params.id);
  if (!servicio) return res.redirect('/servicios');
  const b = req.body;
  const d = {
    nombre: String(b.nombre || '').trim() || servicio.nombre,
    categoria: String(b.categoria || '').trim(),
    descripcion_breve: String(b.descripcion_breve || '').trim(),
    propuesta_valor: String(b.propuesta_valor || '').trim(),
    frase_comercial: String(b.frase_comercial || '').trim(),
    precio_referencia: String(b.precio_referencia || '').trim(),
    modalidad_cobro: MODALIDADES.includes(b.modalidad_cobro) ? b.modalidad_cobro : servicio.modalidad_cobro,
    estado_definicion: ESTADOS_DEFINICION.includes(b.estado_definicion) ? b.estado_definicion : servicio.estado_definicion,
    estado_comercial: ESTADOS_COMERCIAL.includes(b.estado_comercial) ? b.estado_comercial : servicio.estado_comercial,
    estado_implementacion: ESTADOS_IMPLEMENTACION.includes(b.estado_implementacion) ? b.estado_implementacion : servicio.estado_implementacion,
    responsable_principal: RESPONSABLES.includes(b.responsable_principal) ? b.responsable_principal : null,
    version: String(b.version || '').trim() || null,
  };
  db.prepare(`
    UPDATE servicios SET nombre=@nombre, categoria=@categoria, descripcion_breve=@descripcion_breve,
      propuesta_valor=@propuesta_valor, frase_comercial=@frase_comercial, precio_referencia=@precio_referencia,
      modalidad_cobro=@modalidad_cobro, estado_definicion=@estado_definicion, estado_comercial=@estado_comercial,
      estado_implementacion=@estado_implementacion, responsable_principal=@responsable_principal, version=@version,
      actualizado_en=datetime('now'), actualizado_por=@usuario
    WHERE id=@id
  `).run({ ...d, id: servicio.id, usuario: req.session.user.nombre });
  registrarCambiosFila(servicio.id, 'servicios', servicio, { ...servicio, ...d }, req.session.user.nombre);
  audit.registrar(req, 'servicios', servicio.id, 'editar', `Editó el servicio "${d.nombre}"`);
  req.session.flash = { tipo: 'ok', msg: 'Servicio actualizado.' };
  res.redirect('/servicios/' + servicio.id);
});

router.post('/:id/archivar', (req, res) => {
  const servicio = obtener(req.params.id);
  if (!servicio) return res.redirect('/servicios');
  const valor = req.body.valor === '1' ? 1 : 0;
  db.prepare('UPDATE servicios SET archivado = ? WHERE id = ?').run(valor, servicio.id);
  audit.registrar(req, 'servicios', servicio.id, 'editar', valor ? 'Archivó el servicio' : 'Reactivó el servicio');
  req.session.flash = { tipo: 'ok', msg: valor ? 'Servicio archivado.' : 'Servicio reactivado.' };
  res.redirect('/servicios');
});

// --- Planes comerciales + entregables (Comercial) ---

router.post('/:id/planes', (req, res) => {
  const servicio = obtener(req.params.id);
  if (!servicio) return res.redirect('/servicios');
  const b = req.body;
  if (!String(b.nombre || '').trim()) { req.session.flash = { tipo: 'error', msg: 'El plan necesita un nombre.' }; return res.redirect('/servicios/' + servicio.id + '#comercial'); }
  const info = db.prepare(`
    INSERT INTO servicio_planes (servicio_id, nombre, precio, modalidad_cobro, incremento, descripcion, orden)
    VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(orden), -1) + 1 FROM servicio_planes WHERE servicio_id = ?))
  `).run(servicio.id, String(b.nombre).trim(), Number(b.precio || 0), MODALIDADES.includes(b.modalidad_cobro) ? b.modalidad_cobro : 'pendiente', b.incremento !== '' ? Number(b.incremento) : null, String(b.descripcion || '').trim(), servicio.id);
  registrarVersion(servicio.id, 'servicio_planes', 'alta', null, b.nombre, req.session.user.nombre);
  audit.registrar(req, 'servicios', servicio.id, 'editar', `Agregó el plan "${b.nombre}"`);
  req.session.flash = { tipo: 'ok', msg: 'Plan agregado.' };
  res.redirect('/servicios/' + servicio.id + '?planAbierto=' + info.lastInsertRowid + '#comercial');
});

router.post('/:id/planes/:planId', (req, res) => {
  const plan = db.prepare('SELECT * FROM servicio_planes WHERE id = ? AND servicio_id = ?').get(req.params.planId, req.params.id);
  if (!plan) return res.redirect('/servicios/' + req.params.id);
  if (req.body._accion === 'eliminar') {
    db.prepare('DELETE FROM servicio_planes WHERE id = ?').run(plan.id);
    registrarVersion(req.params.id, 'servicio_planes', 'baja', plan.nombre, null, req.session.user.nombre);
    audit.registrar(req, 'servicios', req.params.id, 'editar', `Eliminó el plan "${plan.nombre}"`);
    req.session.flash = { tipo: 'ok', msg: 'Plan eliminado.' };
    return res.redirect('/servicios/' + req.params.id + '#comercial');
  }
  const b = req.body;
  const d = {
    nombre: String(b.nombre || '').trim() || plan.nombre,
    precio: b.precio !== undefined ? Number(b.precio) : plan.precio,
    modalidad_cobro: MODALIDADES.includes(b.modalidad_cobro) ? b.modalidad_cobro : plan.modalidad_cobro,
    incremento: b.incremento !== undefined && b.incremento !== '' ? Number(b.incremento) : plan.incremento,
    descripcion: b.descripcion !== undefined ? String(b.descripcion).trim() : plan.descripcion,
  };
  db.prepare('UPDATE servicio_planes SET nombre=@nombre, precio=@precio, modalidad_cobro=@modalidad_cobro, incremento=@incremento, descripcion=@descripcion WHERE id=@id')
    .run({ ...d, id: plan.id });
  registrarCambiosFila(req.params.id, 'servicio_planes', plan, d, req.session.user.nombre);
  audit.registrar(req, 'servicios', req.params.id, 'editar', `Editó el plan "${d.nombre}"`);
  req.session.flash = { tipo: 'ok', msg: 'Plan actualizado.' };
  res.redirect('/servicios/' + req.params.id + '#comercial');
});

router.post('/:id/planes/:planId/entregables', (req, res) => {
  const plan = db.prepare('SELECT * FROM servicio_planes WHERE id = ? AND servicio_id = ?').get(req.params.planId, req.params.id);
  if (!plan) return res.redirect('/servicios/' + req.params.id);
  const texto = String(req.body.texto || '').trim();
  if (!texto) return res.redirect('/servicios/' + req.params.id + '#comercial');
  db.prepare('INSERT INTO servicio_entregables (plan_id, texto, orden) VALUES (?, ?, (SELECT COALESCE(MAX(orden), -1) + 1 FROM servicio_entregables WHERE plan_id = ?))')
    .run(plan.id, texto, plan.id);
  registrarVersion(req.params.id, 'servicio_entregables', 'alta', null, texto, req.session.user.nombre);
  req.session.flash = { tipo: 'ok', msg: 'Entregable agregado.' };
  res.redirect('/servicios/' + req.params.id + '#comercial');
});

router.post('/:id/planes/:planId/entregables/:entId/eliminar', (req, res) => {
  const ent = db.prepare(`
    SELECT se.* FROM servicio_entregables se JOIN servicio_planes sp ON sp.id = se.plan_id
    WHERE se.id = ? AND se.plan_id = ? AND sp.servicio_id = ?
  `).get(req.params.entId, req.params.planId, req.params.id);
  if (ent) {
    db.prepare('DELETE FROM servicio_entregables WHERE id = ?').run(ent.id);
    registrarVersion(req.params.id, 'servicio_entregables', 'baja', ent.texto, null, req.session.user.nombre);
  }
  res.redirect('/servicios/' + req.params.id + '#comercial');
});

// --- Checklist de implementación (Implementación) ---

router.post('/:id/tareas', (req, res) => {
  const servicio = obtener(req.params.id);
  if (!servicio) return res.redirect('/servicios');
  const b = req.body;
  const titulo = String(b.titulo || '').trim();
  if (!titulo) { req.session.flash = { tipo: 'error', msg: 'La tarea necesita un título.' }; return res.redirect('/servicios/' + servicio.id + '#implementacion'); }
  db.prepare(`
    INSERT INTO servicio_tareas (servicio_id, titulo, descripcion, responsable_id, prioridad, estado, fecha_limite, observaciones, orden)
    VALUES (?, ?, ?, ?, ?, 'pendiente', ?, ?, (SELECT COALESCE(MAX(orden), -1) + 1 FROM servicio_tareas WHERE servicio_id = ?))
  `).run(
    servicio.id, titulo, String(b.descripcion || '').trim(),
    b.responsable_id ? Number(b.responsable_id) : null,
    PRIORIDADES_TAREA.includes(b.prioridad) ? b.prioridad : 'media',
    b.fecha_limite || null, String(b.observaciones || '').trim(), servicio.id
  );
  audit.registrar(req, 'servicios', servicio.id, 'editar', `Agregó la tarea "${titulo}"`);
  req.session.flash = { tipo: 'ok', msg: 'Tarea agregada.' };
  res.redirect('/servicios/' + servicio.id + '#implementacion');
});

router.post('/:id/tareas/:tareaId', (req, res) => {
  const tarea = db.prepare('SELECT * FROM servicio_tareas WHERE id = ? AND servicio_id = ?').get(req.params.tareaId, req.params.id);
  if (!tarea) return res.redirect('/servicios/' + req.params.id);
  if (req.body._accion === 'eliminar') {
    db.prepare('DELETE FROM servicio_tareas WHERE id = ?').run(tarea.id);
    audit.registrar(req, 'servicios', req.params.id, 'editar', `Eliminó la tarea "${tarea.titulo}"`);
    req.session.flash = { tipo: 'ok', msg: 'Tarea eliminada.' };
    return res.redirect('/servicios/' + req.params.id + '#implementacion');
  }
  const b = req.body;
  const estado = ESTADOS_TAREA.includes(b.estado) ? b.estado : tarea.estado;
  const fechaFinalizacion = estado === 'completada' ? (tarea.fecha_finalizacion || new Date().toISOString().slice(0, 10)) : (estado === tarea.estado ? tarea.fecha_finalizacion : null);
  db.prepare(`
    UPDATE servicio_tareas SET titulo=?, descripcion=?, responsable_id=?, prioridad=?, estado=?, fecha_limite=?, observaciones=?, fecha_finalizacion=?
    WHERE id=?
  `).run(
    String(b.titulo || '').trim() || tarea.titulo,
    b.descripcion !== undefined ? String(b.descripcion).trim() : tarea.descripcion,
    b.responsable_id ? Number(b.responsable_id) : null,
    PRIORIDADES_TAREA.includes(b.prioridad) ? b.prioridad : tarea.prioridad,
    estado,
    b.fecha_limite !== undefined ? (b.fecha_limite || null) : tarea.fecha_limite,
    b.observaciones !== undefined ? String(b.observaciones).trim() : tarea.observaciones,
    fechaFinalizacion,
    tarea.id
  );
  audit.registrar(req, 'servicios', req.params.id, 'editar', `Actualizó la tarea "${tarea.titulo}" (${estado})`);
  req.session.flash = { tipo: 'ok', msg: 'Tarea actualizada.' };
  res.redirect('/servicios/' + req.params.id + '#implementacion');
});

// --- Gastos asociados (Operativa / Rentabilidad: sección 20 del prompt) ---

router.post('/:id/gastos', (req, res) => {
  const servicio = obtener(req.params.id);
  if (!servicio) return res.redirect('/servicios');
  const gastoId = Number(req.body.gasto_id);
  const gasto = gastoId ? db.prepare('SELECT * FROM gastos WHERE id = ?').get(gastoId) : null;
  const porcentaje = Math.min(100, Math.max(0.01, Number(req.body.porcentaje || 100)));
  if (!gasto) { req.session.flash = { tipo: 'error', msg: 'Elegí un gasto válido.' }; return res.redirect('/servicios/' + servicio.id + '#operativa'); }
  db.prepare('INSERT INTO gasto_servicio_asignaciones (gasto_id, servicio_id, porcentaje, nota) VALUES (?, ?, ?, ?)')
    .run(gasto.id, servicio.id, porcentaje, String(req.body.nota || '').trim());
  audit.registrar(req, 'servicios', servicio.id, 'editar', `Asoció el gasto "${gasto.descripcion}" (${porcentaje}%)`);
  req.session.flash = { tipo: 'ok', msg: 'Gasto asociado. El gasto real sigue existiendo una sola vez en Gastos — esto solo imputa su costo a este servicio.' };
  res.redirect('/servicios/' + servicio.id + '#operativa');
});

router.post('/:id/gastos/:asigId/eliminar', (req, res) => {
  const asig = db.prepare('SELECT * FROM gasto_servicio_asignaciones WHERE id = ? AND servicio_id = ?').get(req.params.asigId, req.params.id);
  if (asig) {
    db.prepare('DELETE FROM gasto_servicio_asignaciones WHERE id = ?').run(asig.id);
    audit.registrar(req, 'servicios', req.params.id, 'editar', 'Quitó una asociación de gasto');
  }
  req.session.flash = { tipo: 'ok', msg: 'Asociación quitada (el gasto real no se tocó).' };
  res.redirect('/servicios/' + req.params.id + '#operativa');
});

// --- Sub-tablas simples genéricas (Operativa / Estrategia / Responsables): condiciones,
// publico, herramientas, responsables, estrategia, objetivos, costos, horas. ---

router.post('/:id/:sub', (req, res, next) => {
  const def = SUBTABLAS[req.params.sub];
  if (!def) return next();
  const servicio = obtener(req.params.id);
  if (!servicio) return res.redirect('/servicios');
  const valores = def.campos.map((c) => {
    const v = req.body[c];
    const vacio = v === undefined || v === '';
    if (SUBTABLAS_NUM_NULL.includes(c)) return vacio ? null : Number(v);
    if (SUBTABLAS_NUM_ZERO.includes(c)) return vacio ? 0 : Number(v);
    return vacio ? '' : String(v).trim();
  });
  const columnas = ['servicio_id', ...def.campos, 'orden'].join(', ');
  const placeholders = ['?', ...def.campos.map(() => '?'), `(SELECT COALESCE(MAX(orden), -1) + 1 FROM ${def.tabla} WHERE servicio_id = ?)`].join(', ');
  db.prepare(`INSERT INTO ${def.tabla} (${columnas}) VALUES (${placeholders})`).run(servicio.id, ...valores, servicio.id);
  registrarVersion(servicio.id, def.tabla, 'alta', null, JSON.stringify(req.body), req.session.user.nombre);
  audit.registrar(req, 'servicios', servicio.id, 'editar', `Agregó una fila en "${req.params.sub}"`);
  req.session.flash = { tipo: 'ok', msg: 'Agregado.' };
  res.redirect(req.get('referer') || ('/servicios/' + servicio.id));
});

router.post('/:id/:sub/:rowId/eliminar', (req, res, next) => {
  const def = SUBTABLAS[req.params.sub];
  if (!def) return next();
  const fila = db.prepare(`SELECT * FROM ${def.tabla} WHERE id = ? AND servicio_id = ?`).get(req.params.rowId, req.params.id);
  if (fila) {
    db.prepare(`DELETE FROM ${def.tabla} WHERE id = ?`).run(fila.id);
    registrarVersion(req.params.id, def.tabla, 'baja', JSON.stringify(fila), null, req.session.user.nombre);
    audit.registrar(req, 'servicios', req.params.id, 'editar', `Eliminó una fila de "${req.params.sub}"`);
  }
  req.session.flash = { tipo: 'ok', msg: 'Eliminado.' };
  res.redirect(req.get('referer') || ('/servicios/' + req.params.id));
});

router.post('/:id/:sub/:rowId', (req, res, next) => {
  const def = SUBTABLAS[req.params.sub];
  if (!def) return next();
  const fila = db.prepare(`SELECT * FROM ${def.tabla} WHERE id = ? AND servicio_id = ?`).get(req.params.rowId, req.params.id);
  if (!fila) return res.redirect('/servicios/' + req.params.id);
  const cambios = {};
  def.campos.forEach((c) => {
    if (!(c in req.body)) return;
    const v = req.body[c];
    const vacio = v === '';
    if (SUBTABLAS_NUM_NULL.includes(c)) cambios[c] = vacio ? null : Number(v);
    else if (SUBTABLAS_NUM_ZERO.includes(c)) cambios[c] = vacio ? 0 : Number(v);
    else cambios[c] = vacio ? '' : String(v).trim();
  });
  const set = Object.keys(cambios).map((c) => `${c} = @${c}`).join(', ');
  if (set) {
    db.prepare(`UPDATE ${def.tabla} SET ${set} WHERE id = @id`).run({ ...cambios, id: fila.id });
    registrarCambiosFila(req.params.id, def.tabla, fila, { ...fila, ...cambios }, req.session.user.nombre);
    audit.registrar(req, 'servicios', req.params.id, 'editar', `Editó una fila de "${req.params.sub}"`);
  }
  req.session.flash = { tipo: 'ok', msg: 'Actualizado.' };
  res.redirect(req.get('referer') || ('/servicios/' + req.params.id));
});

module.exports = router;
