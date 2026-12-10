'use strict';

const express = require('express');
const db = require('../db');
const audit = require('../lib/audit');
const {
  MODALIDADES, MODALIDAD_LABEL, ESTADOS_DEFINICION, ESTADOS_COMERCIAL, ESTADOS_IMPLEMENTACION, RESPONSABLES,
  listar, obtener, avanceImplementacion, resumen,
} = require('../lib/servicios');

const router = express.Router();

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
  res.render('servicios/detalle', {
    titulo: servicio.nombre,
    servicio,
    avance: avanceImplementacion(servicio.id),
    MODALIDAD_LABEL,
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

module.exports = router;
