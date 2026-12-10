'use strict';

const path = require('path');
const fs = require('fs');
const { Database } = require('node-sqlite3-wasm');
const { DATA_DIR, DB_PATH } = require('../lib/paths');

// Usamos node-sqlite3-wasm (SQLite compilado a WebAssembly): API síncrona, sin
// compilación nativa ni node-gyp — funciona en cualquier hosting compartido.
// La ubicación de la base la define lib/paths.js (env FLAKS_DATA_DIR o ./data).
const LOCK_DIR = DB_PATH + '.lock';

// El VFS de node-sqlite3-wasm usa una carpeta ".lock" mientras escribe. Si un
// reinicio brusco dejó una obsoleta, la limpiamos al arrancar (proceso único).
try {
  if (fs.existsSync(LOCK_DIR)) fs.rmdirSync(LOCK_DIR);
} catch (e) {
  /* noop */
}

const raw = new Database(DB_PATH);
raw.exec('PRAGMA foreign_keys = ON');

// Esquema (idempotente).
raw.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

// Migraciones sobre bases ya creadas (cambios que schema.sql no aplica solo).
(function migrar() {
  const colsGastos = raw.all('PRAGMA table_info(gastos)').map((c) => c.name);
  if (!colsGastos.includes('pagado_por')) {
    raw.exec('ALTER TABLE gastos ADD COLUMN pagado_por TEXT');
  }
  if (!colsGastos.includes('saldado')) {
    raw.exec('ALTER TABLE gastos ADD COLUMN saldado INTEGER NOT NULL DEFAULT 1');
  }

  const colsUnicos = raw.all('PRAGMA table_info(trabajos_unicos)').map((c) => c.name);
  if (!colsUnicos.includes('estado')) {
    raw.exec("ALTER TABLE trabajos_unicos ADD COLUMN estado TEXT NOT NULL DEFAULT 'realizado'");
  }

  // clientes.estado tenía un CHECK que no permitía 'inactivo' → reconstruir la tabla.
  const clientesTabla = raw.all(
    "SELECT sql FROM sqlite_master WHERE type='table' AND name='clientes'"
  )[0];
  if (clientesTabla && /CHECK\s*\(\s*estado/i.test(clientesTabla.sql)) {
    try {
      raw.exec('PRAGMA foreign_keys = OFF');
      raw.exec("CREATE TABLE clientes_new (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#2563eb', logo TEXT, estado TEXT NOT NULL DEFAULT 'potencial', notas TEXT NOT NULL DEFAULT '', creado_en TEXT NOT NULL DEFAULT (datetime('now')), creado_por TEXT)");
      raw.exec(
        'INSERT INTO clientes_new (id, nombre, color, estado, notas, creado_en, creado_por) ' +
        "SELECT id, nombre, COALESCE(color,'#2563eb'), COALESCE(estado,'potencial'), " +
        "COALESCE(notas,''), COALESCE(creado_en, datetime('now')), creado_por FROM clientes"
      );
      raw.exec('DROP TABLE clientes');
      raw.exec('ALTER TABLE clientes_new RENAME TO clientes');
      raw.exec('PRAGMA foreign_keys = ON');
      console.log('Migración: clientes.estado ahora admite "inactivo".');
    } catch (err) {
      console.error('Fallo la migración de clientes.estado:', err.message);
      try { raw.exec('DROP TABLE IF EXISTS clientes_new'); } catch (e) { /* noop */ }
      try { raw.exec('PRAGMA foreign_keys = ON'); } catch (e) { /* noop */ }
    }
  }

  const colsClientes = raw.all('PRAGMA table_info(clientes)').map((c) => c.name);
  if (!colsClientes.includes('logo')) raw.exec('ALTER TABLE clientes ADD COLUMN logo TEXT');
  if (!colsClientes.includes('redes')) raw.exec('ALTER TABLE clientes ADD COLUMN redes INTEGER NOT NULL DEFAULT 0');
  if (!colsClientes.includes('redes_plan')) raw.exec('ALTER TABLE clientes ADD COLUMN redes_plan TEXT');
  if (!colsClientes.includes('redes_sheet_url')) raw.exec('ALTER TABLE clientes ADD COLUMN redes_sheet_url TEXT');
  if (!colsClientes.includes('marketing_excluido')) raw.exec('ALTER TABLE clientes ADD COLUMN marketing_excluido INTEGER NOT NULL DEFAULT 0');
  if (!colsClientes.includes('contacto_nombre')) raw.exec("ALTER TABLE clientes ADD COLUMN contacto_nombre TEXT NOT NULL DEFAULT ''");
  if (!colsClientes.includes('contacto_telefono')) raw.exec("ALTER TABLE clientes ADD COLUMN contacto_telefono TEXT NOT NULL DEFAULT ''");
  if (!colsClientes.includes('contacto_email')) raw.exec("ALTER TABLE clientes ADD COLUMN contacto_email TEXT NOT NULL DEFAULT ''");
  if (!colsClientes.includes('redes_meta_posteos_sem')) raw.exec('ALTER TABLE clientes ADD COLUMN redes_meta_posteos_sem INTEGER');
  if (!colsClientes.includes('grupo_id')) raw.exec('ALTER TABLE clientes ADD COLUMN grupo_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL');
  if (!colsClientes.includes('redes_meta_historias_mes')) raw.exec('ALTER TABLE clientes ADD COLUMN redes_meta_historias_mes INTEGER');

  const tMkt = raw.all("SELECT name FROM sqlite_master WHERE type='table' AND name='marketing_acciones'").length;
  if (tMkt) {
    const colsMkt = raw.all('PRAGMA table_info(marketing_acciones)').map((c) => c.name);
    if (!colsMkt.includes('monto')) raw.exec('ALTER TABLE marketing_acciones ADD COLUMN monto REAL NOT NULL DEFAULT 0');
  }

  const colsUsers = raw.all('PRAGMA table_info(users)').map((c) => c.name);
  if (!colsUsers.includes('rol')) raw.exec("ALTER TABLE users ADD COLUMN rol TEXT NOT NULL DEFAULT 'admin'");

  const colsTareas = raw.all('PRAGMA table_info(tareas)').map((c) => c.name);
  if (!colsTareas.includes('interna')) raw.exec('ALTER TABLE tareas ADD COLUMN interna INTEGER NOT NULL DEFAULT 0');
  if (!colsTareas.includes('links')) raw.exec("ALTER TABLE tareas ADD COLUMN links TEXT NOT NULL DEFAULT ''");
  if (!colsTareas.includes('origen')) raw.exec('ALTER TABLE tareas ADD COLUMN origen TEXT');

  const tieneLinks = raw.all("SELECT name FROM sqlite_master WHERE type='table' AND name='contenido_links'").length;
  if (tieneLinks) {
    const colsLinks = raw.all('PRAGMA table_info(contenido_links)').map((c) => c.name);
    if (!colsLinks.includes('empresa')) raw.exec("ALTER TABLE contenido_links ADD COLUMN empresa TEXT NOT NULL DEFAULT ''");
  }

  const colsRecurrentes = raw.all('PRAGMA table_info(trabajos_recurrentes)').map((c) => c.name);
  if (!colsRecurrentes.includes('desde')) raw.exec('ALTER TABLE trabajos_recurrentes ADD COLUMN desde TEXT');

  // pagos_recurrentes tenía UNIQUE(recurrente_id, periodo): no dejaba cargar pagos
  // parciales (varios montos/fechas en el mismo mes). Se reconstruye sin esa
  // restricción y se agrega la columna "monto"; los pagos viejos (que no guardaban
  // monto, representaban "pagado completo") se completan con el monto mensual de ese
  // trabajo recurrente en ese momento.
  const pagosTabla = raw.all("SELECT sql FROM sqlite_master WHERE type='table' AND name='pagos_recurrentes'")[0];
  if (pagosTabla && /UNIQUE/i.test(pagosTabla.sql)) {
    try {
      raw.exec('PRAGMA foreign_keys = OFF');
      raw.exec(`CREATE TABLE pagos_recurrentes_new (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        recurrente_id  INTEGER NOT NULL REFERENCES trabajos_recurrentes(id) ON DELETE CASCADE,
        periodo        TEXT NOT NULL,
        monto          REAL,
        fecha_pago     TEXT NOT NULL,
        registrado_por TEXT,
        registrado_en  TEXT NOT NULL DEFAULT (datetime('now'))
      )`);
      raw.exec(`
        INSERT INTO pagos_recurrentes_new (id, recurrente_id, periodo, monto, fecha_pago, registrado_por, registrado_en)
        SELECT pr.id, pr.recurrente_id, pr.periodo, tr.monto_mensual, pr.fecha_pago, pr.registrado_por, pr.registrado_en
        FROM pagos_recurrentes pr JOIN trabajos_recurrentes tr ON tr.id = pr.recurrente_id
      `);
      raw.exec('DROP TABLE pagos_recurrentes');
      raw.exec('ALTER TABLE pagos_recurrentes_new RENAME TO pagos_recurrentes');
      raw.exec('PRAGMA foreign_keys = ON');
      console.log('Migración: pagos_recurrentes admite pagos parciales (sin UNIQUE recurrente/periodo).');
    } catch (err) {
      console.error('Fallo la migración de pagos_recurrentes:', err.message);
      try { raw.exec('DROP TABLE IF EXISTS pagos_recurrentes_new'); } catch (e) { /* noop */ }
      try { raw.exec('PRAGMA foreign_keys = ON'); } catch (e) { /* noop */ }
    }
  }

  // Módulo Servicios: columnas de enlace opcionales. Quedan en NULL en todo lo ya
  // cargado — no se reclasifica nada histórico, se asocian a mano desde la ficha.
  const colsRecurrentesSrv = raw.all('PRAGMA table_info(trabajos_recurrentes)').map((c) => c.name);
  if (!colsRecurrentesSrv.includes('servicio_id')) raw.exec('ALTER TABLE trabajos_recurrentes ADD COLUMN servicio_id INTEGER REFERENCES servicios(id) ON DELETE SET NULL');
  if (!colsRecurrentesSrv.includes('plan_id')) raw.exec('ALTER TABLE trabajos_recurrentes ADD COLUMN plan_id INTEGER REFERENCES servicio_planes(id) ON DELETE SET NULL');

  const colsUnicosSrv = raw.all('PRAGMA table_info(trabajos_unicos)').map((c) => c.name);
  if (!colsUnicosSrv.includes('servicio_id')) raw.exec('ALTER TABLE trabajos_unicos ADD COLUMN servicio_id INTEGER REFERENCES servicios(id) ON DELETE SET NULL');
  if (!colsUnicosSrv.includes('plan_id')) raw.exec('ALTER TABLE trabajos_unicos ADD COLUMN plan_id INTEGER REFERENCES servicio_planes(id) ON DELETE SET NULL');

  const colsCobrosSrv = raw.all('PRAGMA table_info(cobros)').map((c) => c.name);
  if (!colsCobrosSrv.includes('servicio_id')) raw.exec('ALTER TABLE cobros ADD COLUMN servicio_id INTEGER REFERENCES servicios(id) ON DELETE SET NULL');
  if (!colsCobrosSrv.includes('plan_id')) raw.exec('ALTER TABLE cobros ADD COLUMN plan_id INTEGER REFERENCES servicio_planes(id) ON DELETE SET NULL');

  // Una sola vez: los recurrentes ya cargados antes de esto arrancan a contar desde
  // septiembre 2026 (antes se facturaba por un Sheet aparte, ya importado como cobros
  // históricos — sin este corte, Facturación los duplicaría en los meses anteriores).
  const MARCA_DESDE_RECURRENTES = 'recurrentes_desde_2026_09';
  if (!raw.all("SELECT valor FROM app_meta WHERE clave = 'recurrentes_desde_2026_09'").length) {
    raw.exec("UPDATE trabajos_recurrentes SET desde = '2026-09' WHERE desde IS NULL");
    raw.exec(`INSERT OR REPLACE INTO app_meta (clave, valor) VALUES ('${MARCA_DESDE_RECURRENTES}', datetime('now'))`);
  }
})();

// --- Adaptador con la interfaz de better-sqlite3 que usa el resto del código ---

function esObjetoDeParametros(v) {
  return (
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    !(v instanceof Uint8Array) &&
    !Buffer.isBuffer(v)
  );
}

function normalizar(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

function nombresDeParametros(sql) {
  const set = new Set();
  const re = /[@:$]([a-zA-Z_][a-zA-Z0-9_]*)/g;
  let m;
  while ((m = re.exec(sql))) set.add(m[1]);
  return set;
}

// Convierte los argumentos estilo better-sqlite3 (variádicos u objeto) al
// formato de node-sqlite3-wasm (array u objeto con claves prefijadas por '@').
function armarBind(sql, args) {
  if (!args.length) return undefined;
  if (args.length === 1 && esObjetoDeParametros(args[0])) {
    const claves = nombresDeParametros(sql);
    const out = {};
    for (const k of Object.keys(args[0])) {
      if (claves.has(k)) out['@' + k] = normalizar(args[0][k]);
    }
    return out;
  }
  return args.map(normalizar);
}

function prepare(sql) {
  return {
    get(...args) {
      const st = raw.prepare(sql);
      try {
        const bind = armarBind(sql, args);
        const row = bind === undefined ? st.get() : st.get(bind);
        return row == null ? undefined : row;
      } finally {
        st.finalize();
      }
    },
    all(...args) {
      const st = raw.prepare(sql);
      try {
        const bind = armarBind(sql, args);
        return bind === undefined ? st.all() : st.all(bind);
      } finally {
        st.finalize();
      }
    },
    run(...args) {
      const bind = armarBind(sql, args);
      return bind === undefined ? raw.run(sql) : raw.run(sql, bind);
    },
  };
}

const db = {
  prepare,
  exec: (sql) => raw.exec(sql),
  pragma: (expr) => raw.exec('PRAGMA ' + expr),
  transaction(fn) {
    return (...args) => {
      raw.exec('BEGIN');
      try {
        const r = fn(...args);
        raw.exec('COMMIT');
        return r;
      } catch (err) {
        try { raw.exec('ROLLBACK'); } catch (e) { /* noop */ }
        throw err;
      }
    };
  },
  DATA_DIR,
  DB_PATH,
};

function cerrar() {
  try { raw.close(); } catch (e) { /* noop */ }
}
process.on('exit', cerrar);
process.on('SIGINT', () => { cerrar(); process.exit(0); });
process.on('SIGTERM', () => { cerrar(); process.exit(0); });

module.exports = db;
