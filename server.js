'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('./lib/session-store')(session);
const expressLayouts = require('express-ejs-layouts');

const db = require('./db');
const { seedUsers } = require('./db/seed-users');
const { importarDatosIniciales } = require('./db/importar');
const { requireAuth } = require('./middleware/auth');
const fmt = require('./lib/format');

// Al arrancar, crea/actualiza a German y Ezequiel desde las variables de entorno.
// Así el deploy es sólo "cargar variables + Restart", sin correr scripts a mano.
try {
  console.log('--- Sincronizando usuarios desde variables de entorno ---');
  const ok = seedUsers();
  if (!ok) {
    console.warn('!!! Ningún usuario configurado. Cargá GERMAN_USERNAME/GERMAN_PASSWORD y');
    console.warn('!!! EZEQUIEL_USERNAME/EZEQUIEL_PASSWORD en las variables de entorno y reiniciá.');
  }
  console.log('---------------------------------------------------------');
} catch (e) {
  console.error('Error sincronizando usuarios:', e);
}

// Importa (una sola vez) los datos históricos de la planilla anterior.
try {
  importarDatosIniciales();
} catch (e) {
  console.error('Error importando datos iniciales:', e);
}

// Une (una sola vez) los clientes de Sistema Continuo bajo un mismo grupo.
try {
  require('./db/vincular-grupo').vincularGrupoSistemaContinuo();
} catch (e) {
  console.error('Error vinculando grupo Sistema Continuo:', e);
}

// Migra (una sola vez) trabajos_unicos "realizado"/"adeuda" al modelo Trabajos/Cobros.
try {
  require('./db/migrar-cobros').migrarCobros();
} catch (e) {
  console.error('Error migrando a Trabajos/Cobros:', e);
}

// Carga (una sola vez) el catálogo inicial de los 14 servicios de FLAKS.
try {
  require('./db/seed-servicios').seedServiciosCatalogo();
} catch (e) {
  console.error('Error cargando el catálogo de Servicios:', e);
}

// Carga (una sola vez) la ficha completa y aprobada del Servicio 01.
try {
  require('./db/seed-servicio-01').seedServicio01();
} catch (e) {
  console.error('Error cargando la ficha del Servicio 01:', e);
}

const app = express();
const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
if (PROD) app.set('trust proxy', 1);

// --- Carpetas persistentes (lib/paths.js las crea; ubicación configurable por env) ---
const { DATA_DIR, STORAGE_DIR } = require('./lib/paths');
console.log('Datos en:', DATA_DIR);
console.log('Documentos en:', STORAGE_DIR);

// --- Vistas ---
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(expressLayouts);
app.set('layout', 'layout');

// --- Middlewares base ---
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use('/public', express.static(path.join(__dirname, 'public')));

app.use(
  session({
    store: new SQLiteStore(),
    secret: process.env.SESSION_SECRET || 'flaks-dev-secret-cambiar',
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 1000 * 60 * 60 * 24 * 30, // 30 días
      httpOnly: true,
      sameSite: 'lax',
      secure: PROD,
    },
  })
);

// Vencimientos de clientes (dominio, hosting, licencias): 3 días antes, notificación.
const { revisar: revisarVencimientos, revisarThrottled: revisarVencimientosThrottled } = require('./lib/vencimientos');
try { revisarVencimientos(); } catch (e) { console.error('vencimientos inicial:', e.message); }
setInterval(() => { try { revisarVencimientos(); } catch (e) { /* noop */ } }, 60 * 60 * 1000).unref();

// Helpers disponibles en todas las vistas.
const { contarNoLeidas } = require('./lib/participacion');
const { avatarPersona } = require('./lib/avatares');
app.use((req, res, next) => {
  revisarVencimientosThrottled();
  res.locals.currentUser = req.session.user || null;
  res.locals.currentPath = req.path;
  res.locals.fmt = fmt;
  res.locals.avatarPersona = avatarPersona;
  res.locals.flash = req.session.flash || null;
  res.locals.notifCount = req.session.user ? contarNoLeidas(req.session.user.id) : 0;
  // Popup de vencimientos importantes sin leer, para que no dependan de que alguien
  // entre a la campanita a verlos.
  res.locals.vencimientosPopup = req.session.user
    ? db.prepare("SELECT id, texto, url FROM notificaciones WHERE user_id = ? AND tipo = 'vencimiento' AND leida = 0 ORDER BY creada_en DESC LIMIT 5").all(req.session.user.id)
    : [];
  delete req.session.flash;
  next();
});

// --- Rutas ---
app.use('/', require('./routes/auth'));
app.use('/inicio', requireAuth, require('./routes/inicio'));
app.use('/notificaciones', requireAuth, require('./routes/notificaciones'));
app.use('/clientes', requireAuth, require('./routes/clientes'));
app.use('/servicios', requireAuth, require('./routes/servicios'));
app.use('/facturacion', requireAuth, require('./routes/facturacion'));
app.use('/gastos', requireAuth, require('./routes/gastos'));
app.use('/caja', requireAuth, require('./routes/caja'));
app.use('/documentos', requireAuth, require('./routes/documentos'));

app.get('/', requireAuth, (req, res) => res.redirect('/inicio'));

// 404
app.use((req, res) => {
  res.status(404).render('error', { titulo: 'No encontrado', mensaje: 'La página que buscás no existe.' });
});

// Errores
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', {
    titulo: 'Error',
    mensaje: 'Ocurrió un error inesperado. Revisá los datos e intentá de nuevo.',
  });
});

app.listen(PORT, () => {
  console.log(`Flaks Gestión escuchando en http://localhost:${PORT}`);
});
