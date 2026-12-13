'use strict';

// Carga, una sola vez, el catálogo inicial de los 14 servicios de FLAKS
// (ver prompt "FLAKS — DESARROLLO DEL MÓDULO SERVICIOS", sección 4). Solo
// los campos que el prompt da como aprobados; el resto queda en "Pendiente"
// o NULL — no se inventa nada.
// Idempotente vía app_meta: si alguien edita o archiva un servicio después,
// el próximo boot no lo pisa.

const db = require('./index');

const MARCA = 'servicios_catalogo_v1';

const CATALOGO = [
  { numero_catalogo: 1, nombre: 'Landing pages estratégicas', categoria: 'Desarrollo web', precio_referencia: 'Desde $275.000', modalidad_cobro: 'pago_unico' },
  { numero_catalogo: 2, nombre: 'Tiendas digitales', categoria: '', precio_referencia: 'Pendiente', modalidad_cobro: 'pendiente' },
  { numero_catalogo: 3, nombre: 'Gestión de redes sociales', categoria: '', precio_referencia: 'Pendiente', modalidad_cobro: 'pendiente' },
  { numero_catalogo: 4, nombre: 'Meta Ads', categoria: '', precio_referencia: 'Pendiente', modalidad_cobro: 'pendiente' },
  { numero_catalogo: 5, nombre: 'Google Ads', categoria: '', precio_referencia: 'Pendiente', modalidad_cobro: 'pendiente' },
  { numero_catalogo: 6, nombre: 'Creación de Mercado Libre', categoria: '', precio_referencia: 'Pendiente', modalidad_cobro: 'pendiente' },
  { numero_catalogo: 7, nombre: 'Auditoría de marketing digital', categoria: '', precio_referencia: '$75.000', modalidad_cobro: 'pago_unico' },
  { numero_catalogo: 8, nombre: 'Posicionamiento en Google Maps', categoria: '', precio_referencia: '$125.000', modalidad_cobro: 'mensual' },
  { numero_catalogo: 9, nombre: 'Email marketing automatizado', categoria: '', precio_referencia: '$75.000', modalidad_cobro: 'mensual' },
  { numero_catalogo: 10, nombre: 'Embudos de venta', categoria: '', precio_referencia: '$550.000', modalidad_cobro: 'implementacion' },
  { numero_catalogo: 11, nombre: 'Posicionamiento SEO', categoria: '', precio_referencia: '$60.000', modalidad_cobro: 'mensual' },
  { numero_catalogo: 12, nombre: 'Marketing para marcas personales', categoria: '', precio_referencia: '$275.000', modalidad_cobro: 'mensual' },
  { numero_catalogo: 13, nombre: 'Optimización de tiendas digitales (CRO)', categoria: '', precio_referencia: '$125.000', modalidad_cobro: 'pago_unico' },
  { numero_catalogo: 14, nombre: 'Agentes de inteligencia artificial', categoria: '', precio_referencia: '$750.000', modalidad_cobro: 'implementacion' },
];

function seedServiciosCatalogo() {
  if (db.prepare('SELECT valor FROM app_meta WHERE clave = ?').get(MARCA)) return false;

  const insertar = db.prepare(`
    INSERT OR IGNORE INTO servicios (numero_catalogo, nombre, categoria, precio_referencia, modalidad_cobro, orden)
    VALUES (@numero_catalogo, @nombre, @categoria, @precio_referencia, @modalidad_cobro, @numero_catalogo)
  `);
  CATALOGO.forEach((s) => insertar.run(s));

  db.prepare('INSERT OR REPLACE INTO app_meta (clave, valor) VALUES (?, ?)').run(MARCA, new Date().toISOString());
  return true;
}

module.exports = { seedServiciosCatalogo, CATALOGO };
