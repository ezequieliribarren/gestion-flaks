-- Esquema de la base de datos de Flaks Gestión (SQLite).
-- Se ejecuta de forma idempotente al iniciar el servidor.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre        TEXT NOT NULL,
  usuario       TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol           TEXT NOT NULL DEFAULT 'admin',    -- admin (acceso total) | contenido (solo el módulo Contenido)
  creado_en     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clientes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre     TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT '#2563eb',     -- en desuso (se dejó por compatibilidad)
  logo       TEXT,                                -- ruta relativa dentro de storage/ (uploads/logos/...)
  estado     TEXT NOT NULL DEFAULT 'potencial',   -- activo | potencial | inactivo (se valida en la app)
  notas      TEXT NOT NULL DEFAULT '',
  contacto_nombre   TEXT NOT NULL DEFAULT '',      -- responsable / persona de contacto
  contacto_telefono TEXT NOT NULL DEFAULT '',
  contacto_email    TEXT NOT NULL DEFAULT '',
  redes           INTEGER NOT NULL DEFAULT 0,     -- 1 = tiene redes sociales / contenido como servicio
  redes_plan      TEXT,                           -- ej. "Plan 1", "Plan 2", "A medida"
  redes_sheet_url TEXT,                           -- link al Google Sheet de planificación de contenido
  redes_meta_posteos_sem   INTEGER,               -- meta de posteos por semana, default para semanas sin meta propia
  redes_meta_historias_mes INTEGER,               -- meta de historias por mes (null = usar default)
  marketing_excluido INTEGER NOT NULL DEFAULT 0,  -- 1 = no mostrar en Marketing / no sugerir ventas
  grupo_id   INTEGER REFERENCES clientes(id) ON DELETE SET NULL, -- cliente "padre" del que depende (grupo de marcas)
  creado_en  TEXT NOT NULL DEFAULT (datetime('now')),
  creado_por TEXT
);

-- Tareas de contenido (redes): historias, reels, posteos, etc. por cliente.
CREATE TABLE IF NOT EXISTS tareas_contenido (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id     INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  tipo           TEXT NOT NULL DEFAULT 'historias',   -- historias | reels | posteos | carrusel | otro
  titulo         TEXT NOT NULL,
  descripcion    TEXT NOT NULL DEFAULT '',
  estado         TEXT NOT NULL DEFAULT 'pendiente',   -- pendiente | en_progreso | completada
  fecha_objetivo TEXT,
  creado_por     TEXT,
  creado_en      TEXT NOT NULL DEFAULT (datetime('now')),
  ultima_modificacion_por TEXT,
  ultima_modificacion_en  TEXT
);

-- Links (productos de contenido) de una tarea de contenido, con control de "ya usado".
CREATE TABLE IF NOT EXISTS contenido_links (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  tarea_id     INTEGER NOT NULL REFERENCES tareas_contenido(id) ON DELETE CASCADE,
  cliente_id   INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  url          TEXT NOT NULL,
  url_norm     TEXT NOT NULL,                     -- versión normalizada para detectar repetidos
  empresa      TEXT NOT NULL DEFAULT '',          -- sub-marca / local del cliente
  realizado    INTEGER NOT NULL DEFAULT 0,
  realizado_en TEXT,                              -- fecha en que se marcó como usado/realizado
  nota         TEXT NOT NULL DEFAULT '',
  creado_por   TEXT,
  creado_en    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tareas (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre                TEXT NOT NULL,
  descripcion           TEXT NOT NULL DEFAULT '',   -- "Desarrollo" en la interfaz
  links                 TEXT NOT NULL DEFAULT '',   -- links de la tarea (uno por línea)
  fecha_creacion        TEXT NOT NULL DEFAULT (datetime('now')),
  prioridad             TEXT NOT NULL DEFAULT 'media' CHECK (prioridad IN ('baja','media','alta')),
  fecha_cierre          TEXT,
  cliente_id            INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  interna               INTEGER NOT NULL DEFAULT 0, -- 1 = tarea interna de FLAKS (sin cliente)
  estado                TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en_progreso','completada')),
  origen                TEXT,                        -- ej. 'contenido' = generada sola por falta de publicaciones
  creado_por            TEXT,
  ultima_modificacion_por TEXT,
  ultima_modificacion_en  TEXT
);

-- Partes / sub-items de una tarea (checklist que se ve en el desarrollo).
CREATE TABLE IF NOT EXISTS tarea_partes (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  tarea_id  INTEGER NOT NULL REFERENCES tareas(id) ON DELETE CASCADE,
  texto     TEXT NOT NULL,
  hecho     INTEGER NOT NULL DEFAULT 0,
  orden     INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Asignación de usuarios a tareas / tareas de contenido (varios por ítem).
CREATE TABLE IF NOT EXISTS asignaciones (
  tipo    TEXT NOT NULL,                            -- 'tarea' | 'contenido'
  ref_id  INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (tipo, ref_id, user_id)
);

-- Notificaciones por usuario (cambios en tareas donde participa, etc.).
CREATE TABLE IF NOT EXISTS notificaciones (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tipo       TEXT NOT NULL DEFAULT 'tarea',
  ref_id     INTEGER,
  texto      TEXT NOT NULL,
  url        TEXT,
  de_quien   TEXT,
  leida      INTEGER NOT NULL DEFAULT 0,
  creada_en  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS trabajos_recurrentes (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id       INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  nombre           TEXT NOT NULL,
  monto_mensual    REAL NOT NULL DEFAULT 0,          -- monto vigente hoy (ver recurrente_montos para el historial)
  reparto_german   REAL NOT NULL DEFAULT 50,
  reparto_ezequiel REAL NOT NULL DEFAULT 50,
  activo           INTEGER NOT NULL DEFAULT 1,
  dia_de_cobro     INTEGER,
  desde            TEXT,                            -- 'YYYY-MM': primer mes que factura (null = siempre)
  creado_en        TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Historial de cambios de precio de un recurrente. Al editar el monto mensual se
-- agrega una fila nueva vigente desde el mes en curso, sin tocar las anteriores:
-- así, los meses ya facturados siguen mostrando el monto que regía en ese momento
-- y no el precio actual. Ver lib/billing.js#montoVigente.
CREATE TABLE IF NOT EXISTS recurrente_montos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  recurrente_id  INTEGER NOT NULL REFERENCES trabajos_recurrentes(id) ON DELETE CASCADE,
  monto          REAL NOT NULL,
  vigente_desde  TEXT NOT NULL,                     -- 'YYYY-MM' ('0000-01' = "desde siempre", ver lib/billing.js)
  creado_en      TEXT NOT NULL DEFAULT (datetime('now')),
  creado_por     TEXT,
  UNIQUE (recurrente_id, vigente_desde)
);

-- Pago(s) de un trabajo recurrente en un mes puntual. Puede haber varias filas por
-- mes (pagos parciales en distintas fechas); si no hay ninguna, ese trabajo figura
-- "pendiente" ese mes (se "reinicia" solo el 1° de cada mes).
CREATE TABLE IF NOT EXISTS pagos_recurrentes (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  recurrente_id  INTEGER NOT NULL REFERENCES trabajos_recurrentes(id) ON DELETE CASCADE,
  periodo        TEXT NOT NULL,                  -- 'YYYY-MM'
  monto          REAL,                            -- monto de este pago puntual (permite pagos parciales)
  fecha_pago     TEXT NOT NULL,                  -- 'YYYY-MM-DD' (fecha en que realmente pagó)
  registrado_por TEXT,
  registrado_en  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- "Trabajos": un trabajo de una sola vez que todavía no se cobró. 'fecha' = mes al
-- que pertenece (factura). Cuando se cobra, se convierte en una fila de "cobros" y
-- se borra de acá (routes/clientes.js: POST /:id/unicos/:tid/cobrar).
CREATE TABLE IF NOT EXISTS trabajos_unicos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id       INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  nombre           TEXT NOT NULL,
  monto            REAL NOT NULL DEFAULT 0,
  fecha            TEXT NOT NULL,
  reparto_german   REAL NOT NULL DEFAULT 50,
  reparto_ezequiel REAL NOT NULL DEFAULT 50,
  estado           TEXT NOT NULL DEFAULT 'pendiente',   -- pendiente (confirmado, sin cobrar) | potencial (presupuesto sin confirmar)
  creado_en        TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Pago(s) de un trabajo único (puede cobrarse en varias cuotas). El trabajo sigue
-- existiendo en trabajos_unicos aunque ya esté totalmente pagado: "pagado" y "falta"
-- se calculan sumando estas filas, igual que con los trabajos recurrentes.
CREATE TABLE IF NOT EXISTS pagos_unicos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  trabajo_id     INTEGER NOT NULL REFERENCES trabajos_unicos(id) ON DELETE CASCADE,
  monto          REAL NOT NULL,
  fecha          TEXT NOT NULL,                  -- 'YYYY-MM-DD' fecha real del pago
  registrado_por TEXT,
  registrado_en  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pagos_unicos_trabajo ON pagos_unicos(trabajo_id);

-- "Cobros realizados": plata que ya entró. fecha_trabajo = mes al que pertenece el
-- trabajo (factura, arrastrado desde trabajos_unicos.fecha al convertirlo, o igual a
-- 'fecha' si el cobro se cargó directo acá). fecha = fecha real en la que se cobró.
CREATE TABLE IF NOT EXISTS cobros (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id       INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  concepto         TEXT NOT NULL,
  monto            REAL NOT NULL DEFAULT 0,
  reparto_german   REAL NOT NULL DEFAULT 50,
  reparto_ezequiel REAL NOT NULL DEFAULT 50,
  fecha_trabajo    TEXT NOT NULL,
  fecha            TEXT NOT NULL,
  creado_por       TEXT,
  creado_en        TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cobros_cliente ON cobros(cliente_id);

CREATE TABLE IF NOT EXISTS gastos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  descripcion TEXT NOT NULL,
  monto       REAL NOT NULL DEFAULT 0,
  tipo        TEXT NOT NULL DEFAULT 'unico' CHECK (tipo IN ('recurrente','unico')),
  fecha       TEXT NOT NULL,
  categoria   TEXT,
  activo      INTEGER NOT NULL DEFAULT 1,
  pagado_por  TEXT,                              -- 'German' | 'Ezequiel' | NULL
  saldado     INTEGER NOT NULL DEFAULT 1,        -- 1 = ya está saldado / pasa a Caja; 0 = va a cuenta corriente
  creado_por  TEXT,
  creado_en   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Registro de cada vez que se salda la cuenta corriente de gastos (quién le pagó a quién).
CREATE TABLE IF NOT EXISTS saldos_gastos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  periodo        TEXT,                           -- 'YYYY-MM'
  fecha          TEXT NOT NULL DEFAULT (datetime('now')),
  de_quien       TEXT NOT NULL,                  -- quién paga la diferencia
  a_quien        TEXT NOT NULL,                  -- quién la recibe
  monto          REAL NOT NULL DEFAULT 0,
  detalle        TEXT,
  registrado_por TEXT
);

CREATE TABLE IF NOT EXISTS documentos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre_original TEXT NOT NULL,
  ruta_archivo   TEXT NOT NULL,
  categoria      TEXT NOT NULL DEFAULT 'otro' CHECK (categoria IN ('presupuesto','tutorial','otro')),
  cliente_id     INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  subido_por     TEXT,
  subido_en      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario    TEXT NOT NULL,
  entidad    TEXT NOT NULL,
  entidad_id INTEGER,
  accion     TEXT NOT NULL,
  detalle    TEXT,
  fecha      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_meta (
  clave TEXT PRIMARY KEY,
  valor TEXT
);

-- Acciones de marketing / re-marketing: qué se le ofreció a un cliente y cuándo.
CREATE TABLE IF NOT EXISTS marketing_acciones (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id     INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  servicio       TEXT NOT NULL DEFAULT 'otro',      -- redes | google | meta | web | otro
  detalle        TEXT NOT NULL DEFAULT '',
  monto          REAL NOT NULL DEFAULT 0,           -- monto del presupuesto (si aplica)
  fecha          TEXT NOT NULL,                     -- fecha en que se ofreció / contactó
  resultado      TEXT NOT NULL DEFAULT 'ofrecido',  -- ofrecido | esperando | presupuestado | interesado | rechazado | cerrado
  registrado_por TEXT,
  creado_en      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mkt_acciones_cli ON marketing_acciones(cliente_id);

-- Recordatorios de re-marketing: hasta 3 fechas futuras por cliente. Al llegar la
-- fecha se genera una notificación para los admin.
CREATE TABLE IF NOT EXISTS remarketing_recordatorios (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  fecha      TEXT NOT NULL,                         -- 'YYYY-MM-DD'
  nota       TEXT NOT NULL DEFAULT '',
  notificado INTEGER NOT NULL DEFAULT 0,
  creado_por TEXT,
  creado_en  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_remk_pendientes ON remarketing_recordatorios(notificado, fecha);

-- Objetivos de Marketing: mensuales (atados a un período 'YYYY-MM') o a largo plazo
-- (periodo = NULL, quedan visibles hasta marcarlos cumplidos).
CREATE TABLE IF NOT EXISTS objetivos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  texto       TEXT NOT NULL,
  tipo        TEXT NOT NULL DEFAULT 'mensual',   -- mensual | largo_plazo
  periodo     TEXT,                              -- 'YYYY-MM' (sólo tipo='mensual')
  cumplido    INTEGER NOT NULL DEFAULT 0,
  creado_por  TEXT,
  creado_en   TEXT NOT NULL DEFAULT (datetime('now')),
  cumplido_en TEXT
);
CREATE INDEX IF NOT EXISTS idx_objetivos_periodo ON objetivos(periodo);

-- Meta de posteos por semana, propia de cada cliente y cada mes ('periodo' YYYY-MM).
-- No tiene default: si no hay fila para una semana, se usa clientes.redes_meta_posteos_sem.
-- Al no llevar nada del mes anterior, arranca "vacío" en cada mes nuevo.
CREATE TABLE IF NOT EXISTS redes_metas_semana (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  periodo    TEXT NOT NULL,                         -- 'YYYY-MM'
  semana     INTEGER NOT NULL,                       -- 1..5
  meta       INTEGER NOT NULL,
  UNIQUE(cliente_id, periodo, semana)
);

-- Tarjetas del Inicio que cada usuario decidió ocultar (botón "X").
CREATE TABLE IF NOT EXISTS inicio_ocultas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tarjeta    TEXT NOT NULL,
  creado_en  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, tarjeta)
);

-- Marca de alertas ya enviadas por bajo avance de contenido (historias) por mes,
-- para no notificar más de una vez por cliente/mes.
CREATE TABLE IF NOT EXISTS redes_alertas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  periodo    TEXT NOT NULL,                         -- 'YYYY-MM'
  tipo       TEXT NOT NULL DEFAULT 'historias_bajas',
  creado_en  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(cliente_id, periodo, tipo)
);

-- Vencimientos con recordatorio automático: 3 días antes de "fecha" se crea sola una
-- tarea "Renovar <nombre>[ - <cliente>]" + notificación. cliente_id NULL = interno de
-- Flaks (herramientas como CapCut, Canva, etc). notificado_en se limpia si se edita la
-- fecha, para que el recordatorio pueda volver a dispararse en la nueva fecha.
CREATE TABLE IF NOT EXISTS vencimientos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id    INTEGER REFERENCES clientes(id) ON DELETE CASCADE,
  nombre        TEXT NOT NULL,
  fecha         TEXT NOT NULL,                      -- 'YYYY-MM-DD'
  notas         TEXT NOT NULL DEFAULT '',
  activo        INTEGER NOT NULL DEFAULT 1,
  notificado_en TEXT,
  creado_por    TEXT,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_vencimientos_cliente ON vencimientos(cliente_id);

-- ============================================================================
-- Módulo Servicios: catálogo comercial/operativo/económico de los servicios
-- de FLAKS. "servicios" es la tabla madre; el resto son sub-tablas 1-a-muchos
-- que describen cada aspecto de la ficha (planes, condiciones, público, etc.)
-- en filas estructuradas en vez de un bloque de texto único, para poder
-- editarlas y consultarlas por separado.
-- ============================================================================

CREATE TABLE IF NOT EXISTS servicios (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  numero_catalogo        INTEGER NOT NULL UNIQUE,         -- 1..14, orden fijo del catálogo aprobado
  nombre                 TEXT NOT NULL,
  categoria              TEXT NOT NULL DEFAULT '',
  descripcion_breve      TEXT NOT NULL DEFAULT '',
  propuesta_valor        TEXT NOT NULL DEFAULT '',
  frase_comercial        TEXT NOT NULL DEFAULT '',
  precio_referencia      TEXT NOT NULL DEFAULT '',          -- texto libre: "Desde $275.000" | "$75.000" | "Pendiente"
  modalidad_cobro        TEXT NOT NULL DEFAULT 'pendiente' CHECK (modalidad_cobro IN ('pago_unico','mensual','implementacion','pendiente')),
  estado_definicion      TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado_definicion IN ('pendiente','completo')),
  estado_comercial       TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado_comercial IN ('pendiente','activo','pausado')),
  estado_implementacion  TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado_implementacion IN ('pendiente','en_progreso','completo')),
  version                TEXT,
  fecha_definicion       TEXT,
  responsable_principal  TEXT,                              -- 'German' | 'Ezequiel' | 'Ambos' | NULL (sin definir)
  orden                  INTEGER NOT NULL DEFAULT 0,
  archivado              INTEGER NOT NULL DEFAULT 0,
  creado_en              TEXT NOT NULL DEFAULT (datetime('now')),
  creado_por             TEXT,
  actualizado_en         TEXT,
  actualizado_por        TEXT
);

-- Planes comerciales de un servicio (ej. "Landing base" / "Landing + FlaksBot").
CREATE TABLE IF NOT EXISTS servicio_planes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id  INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  nombre       TEXT NOT NULL,
  precio       REAL,
  modalidad_cobro TEXT NOT NULL DEFAULT 'pendiente' CHECK (modalidad_cobro IN ('pago_unico','mensual','implementacion','pendiente')),
  incremento   REAL,                                        -- diferencia de precio vs. el plan base del mismo servicio
  descripcion  TEXT NOT NULL DEFAULT '',
  orden        INTEGER NOT NULL DEFAULT 0,
  creado_en    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Entregables incluidos en un plan (lista numerada).
CREATE TABLE IF NOT EXISTS servicio_entregables (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id INTEGER NOT NULL REFERENCES servicio_planes(id) ON DELETE CASCADE,
  texto   TEXT NOT NULL,
  orden   INTEGER NOT NULL DEFAULT 0
);

-- Condiciones comerciales como pares etiqueta/valor (varían mucho entre
-- servicios: anticipo, plazo, correcciones incluidas, hosting, dominio, etc.)
-- — por eso son filas flexibles y no columnas fijas de "servicios".
CREATE TABLE IF NOT EXISTS servicio_condiciones (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  etiqueta    TEXT NOT NULL,
  valor       TEXT NOT NULL DEFAULT '',
  orden       INTEGER NOT NULL DEFAULT 0
);

-- Público objetivo: prioritario / secundario / excluido.
CREATE TABLE IF NOT EXISTS servicio_publico (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL DEFAULT 'prioritario' CHECK (tipo IN ('prioritario','secundario','excluido')),
  texto       TEXT NOT NULL,
  orden       INTEGER NOT NULL DEFAULT 0
);

-- Herramientas/software usados para producir el servicio. gasto_id es
-- opcional: si la herramienta ya está cargada como gasto recurrente, se
-- enlaza en vez de registrar la suscripción dos veces.
CREATE TABLE IF NOT EXISTS servicio_herramientas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  nombre      TEXT NOT NULL,
  categoria   TEXT NOT NULL DEFAULT '',
  gasto_id    INTEGER REFERENCES gastos(id) ON DELETE SET NULL,
  orden       INTEGER NOT NULL DEFAULT 0
);

-- Costos estimados de producción: reales, imputados (distribuidos sobre una
-- capacidad hipotética) o amortizaciones (ej. desarrollo de FlaksBot
-- repartido entre clientes). plan_id NULL = costo del servicio en general.
CREATE TABLE IF NOT EXISTS servicio_costos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  plan_id     INTEGER REFERENCES servicio_planes(id) ON DELETE CASCADE,
  concepto    TEXT NOT NULL,
  monto       REAL NOT NULL DEFAULT 0,
  tipo        TEXT NOT NULL DEFAULT 'imputado' CHECK (tipo IN ('real','imputado','amortizacion')),
  nota        TEXT NOT NULL DEFAULT '',
  orden       INTEGER NOT NULL DEFAULT 0
);

-- Horas de producción por actividad y por socio (para calcular costo de
-- trabajo y rentabilidad). plan_id NULL = aplica al servicio en general
-- (ej. el "1 hora/mes" de SEO y mantenimiento, que no es un "plan" sino un
-- servicio recurrente aparte).
CREATE TABLE IF NOT EXISTS servicio_horas (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id     INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  plan_id         INTEGER REFERENCES servicio_planes(id) ON DELETE CASCADE,
  actividad       TEXT NOT NULL,
  horas_german    REAL NOT NULL DEFAULT 0,
  horas_ezequiel  REAL NOT NULL DEFAULT 0,
  orden           INTEGER NOT NULL DEFAULT 0
);

-- Responsabilidades internas por área (venta, producción, ambos, etc.).
CREATE TABLE IF NOT EXISTS servicio_responsables (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  persona     TEXT NOT NULL,                                -- 'German' | 'Ezequiel' | 'Ambos'
  area        TEXT NOT NULL DEFAULT '',
  orden       INTEGER NOT NULL DEFAULT 0
);

-- Estrategia comercial: canales principales/complementarios/a evaluar.
CREATE TABLE IF NOT EXISTS servicio_estrategia (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  canal       TEXT NOT NULL,
  tipo        TEXT NOT NULL DEFAULT 'principal' CHECK (tipo IN ('principal','complementario','evaluar')),
  nota        TEXT NOT NULL DEFAULT '',
  orden       INTEGER NOT NULL DEFAULT 0
);

-- Objetivos comerciales del servicio (ej. "dos ventas nuevas mensuales").
CREATE TABLE IF NOT EXISTS servicio_objetivos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  texto       TEXT NOT NULL,
  meta_valor  REAL,
  meta_unidad TEXT,
  periodo     TEXT,
  orden       INTEGER NOT NULL DEFAULT 0
);

-- Checklist de implementación propio de Servicios (no es el módulo general
-- de tareas, que ya no existe: ver commit d93650f). Acotado a los campos
-- que pide la ficha: sin asignación múltiple ni notificaciones cruzadas.
CREATE TABLE IF NOT EXISTS servicio_tareas (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id         INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  titulo              TEXT NOT NULL,
  descripcion         TEXT NOT NULL DEFAULT '',
  responsable_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  prioridad           TEXT NOT NULL DEFAULT 'media' CHECK (prioridad IN ('baja','media','alta')),
  estado              TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en_proceso','en_revision','completada','bloqueada')),
  fecha_creacion      TEXT NOT NULL DEFAULT (datetime('now')),
  fecha_limite        TEXT,
  fecha_finalizacion  TEXT,
  observaciones       TEXT NOT NULL DEFAULT '',
  orden               INTEGER NOT NULL DEFAULT 0
);

-- Historial de cambios campo a campo (quién, cuándo, valor anterior/nuevo),
-- más granular que audit_log porque acá se consulta por campo específico de
-- la ficha. No reemplaza audit_log: lo complementa para este módulo.
CREATE TABLE IF NOT EXISTS servicio_versiones (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  servicio_id    INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  tabla          TEXT NOT NULL,                              -- tabla/sección modificada (ej. 'servicios', 'servicio_planes')
  campo          TEXT NOT NULL,
  valor_anterior TEXT,
  valor_nuevo    TEXT,
  usuario        TEXT,
  fecha          TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Asociación de un gasto ya cargado a uno o varios servicios, con un % de
-- distribución. El gasto real existe una sola vez en "gastos"; esto solo
-- sirve para imputar su costo a la rentabilidad de cada servicio.
CREATE TABLE IF NOT EXISTS gasto_servicio_asignaciones (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  gasto_id    INTEGER NOT NULL REFERENCES gastos(id) ON DELETE CASCADE,
  servicio_id INTEGER NOT NULL REFERENCES servicios(id) ON DELETE CASCADE,
  porcentaje  REAL NOT NULL DEFAULT 100,
  nota        TEXT NOT NULL DEFAULT '',
  creado_en   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_servicios_orden ON servicios(orden);
CREATE INDEX IF NOT EXISTS idx_servicio_planes_servicio ON servicio_planes(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_entregables_plan ON servicio_entregables(plan_id);
CREATE INDEX IF NOT EXISTS idx_servicio_condiciones_servicio ON servicio_condiciones(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_publico_servicio ON servicio_publico(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_herramientas_servicio ON servicio_herramientas(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_costos_servicio ON servicio_costos(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_horas_servicio ON servicio_horas(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_responsables_servicio ON servicio_responsables(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_estrategia_servicio ON servicio_estrategia(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_objetivos_servicio ON servicio_objetivos(servicio_id);
CREATE INDEX IF NOT EXISTS idx_servicio_tareas_servicio ON servicio_tareas(servicio_id, estado);
CREATE INDEX IF NOT EXISTS idx_servicio_versiones_servicio ON servicio_versiones(servicio_id);
CREATE INDEX IF NOT EXISTS idx_gasto_servicio_gasto ON gasto_servicio_asignaciones(gasto_id);
CREATE INDEX IF NOT EXISTS idx_gasto_servicio_servicio ON gasto_servicio_asignaciones(servicio_id);

CREATE INDEX IF NOT EXISTS idx_tareas_cliente ON tareas(cliente_id);
CREATE INDEX IF NOT EXISTS idx_tareas_estado ON tareas(estado);
CREATE INDEX IF NOT EXISTS idx_tarea_partes ON tarea_partes(tarea_id);
CREATE INDEX IF NOT EXISTS idx_asignaciones ON asignaciones(tipo, ref_id);
CREATE INDEX IF NOT EXISTS idx_asignaciones_user ON asignaciones(user_id);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notificaciones(user_id, leida);
CREATE INDEX IF NOT EXISTS idx_recurrentes_cliente ON trabajos_recurrentes(cliente_id);
CREATE INDEX IF NOT EXISTS idx_pagos_rec_periodo ON pagos_recurrentes(recurrente_id, periodo);
CREATE INDEX IF NOT EXISTS idx_unicos_cliente ON trabajos_unicos(cliente_id);
CREATE INDEX IF NOT EXISTS idx_audit_entidad ON audit_log(entidad, entidad_id);
CREATE INDEX IF NOT EXISTS idx_tareas_contenido_cliente ON tareas_contenido(cliente_id);
CREATE INDEX IF NOT EXISTS idx_contenido_links_tarea ON contenido_links(tarea_id);
CREATE INDEX IF NOT EXISTS idx_contenido_links_norm ON contenido_links(url_norm);
