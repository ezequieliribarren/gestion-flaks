'use strict';

const db = require('../db');

const insNotif = db.prepare(`
  INSERT INTO notificaciones (user_id, tipo, ref_id, texto, url, de_quien)
  VALUES (@user_id, @tipo, @ref_id, @texto, @url, @de_quien)
`);

function contarNoLeidas(userId) {
  if (!userId) return 0;
  return db.prepare('SELECT COUNT(*) AS n FROM notificaciones WHERE user_id = ? AND leida = 0').get(userId).n;
}

// Notifica a todos los usuarios.
function notificarAdmins(tipo, refId, texto, url, deQuien) {
  const admins = db.prepare('SELECT id FROM users').all();
  for (const a of admins) {
    insNotif.run({ user_id: a.id, tipo, ref_id: refId, texto, url: url || null, de_quien: deQuien || null });
  }
}

module.exports = { notificarAdmins, contarNoLeidas };
