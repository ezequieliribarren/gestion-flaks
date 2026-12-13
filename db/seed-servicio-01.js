'use strict';

// Carga, una sola vez, la ficha completa y aprobada del Servicio 01
// ("Landing pages estratégicas"), tal como fue definida en el documento
// "SERVICIO 01 — LANDING PAGES ESTRATÉGICAS" (secciones 1 a 18). Solo se
// cargan los datos que el documento da como aprobados o definidos; lo que
// el documento marca explícitamente como "pendiente de definir" o "no
// definido" se deja así, documentado en condiciones, y no se inventa.
// Idempotente vía app_meta: si alguien edita estos datos después desde la
// ficha, el próximo boot no los pisa.

const db = require('./index');

const MARCA = 'servicio_01_data_v1';

function idUsuario(usuario) {
  const fila = db.prepare('SELECT id FROM users WHERE usuario = ?').get(usuario);
  return fila ? fila.id : null;
}

function seedServicio01() {
  if (db.prepare('SELECT valor FROM app_meta WHERE clave = ?').get(MARCA)) return false;

  const servicio = db.prepare('SELECT id FROM servicios WHERE numero_catalogo = 1').get();
  if (!servicio) return false;
  const sid = servicio.id;

  // --- 1. Identificación del servicio (secciones 1 y 2) ---
  db.prepare(`
    UPDATE servicios SET
      descripcion_breve = ?,
      propuesta_valor = ?,
      frase_comercial = ?,
      estado_definicion = 'pendiente'
    WHERE id = ?
  `).run(
    'Pago único por desarrollo, con servicio recurrente opcional de posicionamiento SEO y mantenimiento. Etapas 1 a 9 aprobadas (avance 90%); consolidación definitiva pendiente de aprobación formal.',
    'Presencia digital, generación de consultas, landing para publicidad y renovación web.',
    'Diseñadas para convertir visitas en oportunidades comerciales.',
    sid
  );

  // --- 2. Planes comerciales (sección 2) ---
  const insertarPlan = db.prepare(`
    INSERT INTO servicio_planes (servicio_id, nombre, precio, modalidad_cobro, incremento, descripcion, orden)
    VALUES (?, ?, ?, 'pago_unico', ?, ?, ?)
  `);
  const planAId = insertarPlan.run(
    sid, 'Plan A — Landing estratégica', 275000, null,
    'Hosting durante el primer año incluido. FlaksBot no incluido.', 0
  ).lastInsertRowid;
  const planBId = insertarPlan.run(
    sid, 'Plan B — Landing estratégica + FlaksBot', 365000, 90000,
    'Hosting durante el primer año incluido. FlaksBot incluido. Diferencia de precio respecto del Plan A: $90.000.', 1
  ).lastInsertRowid;

  // --- 3. Entregables (sección 3) ---
  const insertarEntregable = db.prepare('INSERT INTO servicio_entregables (plan_id, texto, orden) VALUES (?, ?, ?)');
  const ENTREGABLES_GENERALES = [
    'Diseño personalizado',
    'Diseño responsive',
    'Redacción comercial',
    'Animaciones e interacciones',
    'Optimización de imágenes',
    'Botón de WhatsApp',
    'Formulario de contacto',
    'Llamadas a la acción estratégicas',
    'SEO inicial',
    'Google Search Console',
    'Google Analytics 4',
    'Píxel de Meta y conversiones',
    'Optimización de velocidad',
    'Hosting durante el primer año',
    'Certificado SSL',
    'Correo electrónico corporativo',
    'Publicación y puesta en marcha',
    'Entrega del código fuente',
    'Google Tag Manager', // aprobado posteriormente (sección 3)
  ];
  ENTREGABLES_GENERALES.forEach((texto, i) => {
    insertarEntregable.run(planAId, texto, i);
    insertarEntregable.run(planBId, texto, i);
  });
  const ENTREGABLES_PLAN_B = [
    'FlaksBot de desarrollo propio de FLAKS',
    'Preguntas comerciales automatizadas',
    'Captación de consultas',
    'Organización de potenciales clientes',
    'Atención humana en vivo desde la página web',
    'Derivación de consultas a WhatsApp',
    'Personalización según la identidad del negocio',
    'Panel de gestión de conversaciones y consultas',
  ];
  ENTREGABLES_PLAN_B.forEach((texto, i) => insertarEntregable.run(planBId, texto, ENTREGABLES_GENERALES.length + i));

  // --- 4. Condiciones comerciales, exclusiones, procesos y simulaciones ---
  // (secciones 2, 3, 4, 5, 9, 11, 12, 13, 15, 16, 18 — todo lo que no entra
  // en una sub-tabla propia se documenta acá como pares etiqueta/valor).
  const insertarCondicion = db.prepare('INSERT INTO servicio_condiciones (servicio_id, etiqueta, valor, orden) VALUES (?, ?, ?, ?)');
  const CONDICIONES = [
    ['Forma de pago', '50% al iniciar y 50% antes de publicar'],
    ['Anticipo', '50%'],
    ['Pago final', '50%'],
    ['Moneda', 'Pesos argentinos'],
    ['Precio', 'Desde el valor establecido para cada plan'],
    ['Plazo de desarrollo', '3 a 5 días hábiles'],
    ['Inicio del plazo', 'Desde la recepción del anticipo y del material necesario'],
    ['Alcance de la landing', 'Sin límite fijo, según proyecto'],
    ['Rondas de modificaciones', '3'],
    ['Soporte técnico posterior a la publicación', '30 días'],
    ['Presentación al cliente', 'URL funcional de prueba'],
    ['Onboarding', 'Formulario propio de FLAKS'],
    ['Hosting durante el primer año', 'Incluido'],
    ['Certificado SSL', 'Incluido'],
    ['Correo electrónico corporativo', 'Incluido'],
    ['Renovación anual de hosting', '$60.000 ARS'],
    ['Dominio durante el primer año', 'No incluido'],
    ['Valor de referencia del dominio', '$8.500 ARS'],
    ['Registro del dominio', 'Realizado por el cliente mediante NIC Argentina y su clave fiscal'],
    ['Asistencia para registrar el dominio', 'Tutorial proporcionado por FLAKS'],
    ['Entrega del código fuente', 'Incluida'],
    ['Mantenimiento mensual obligatorio', 'No'],
    ['Posicionamiento SEO mensual', 'Opcional'],
    ['Mantenimiento mensual', 'Integrado dentro del servicio de posicionamiento SEO'],
    ['Garantía comercial adicional', 'No definida'],
    ['Renovación específica de infraestructura de FlaksBot', 'Pendiente de definir'],
    ['Nota sobre el valor del dominio', 'El valor de referencia del dominio no representa un ingreso para FLAKS, dado que el cliente lo abona directamente en NIC Argentina.'],
    ['Servicio recurrente opcional: Posicionamiento SEO y mantenimiento web', '$60.000 ARS mensuales. Disponible para Plan A y Plan B. Contratación opcional. No constituye un tercer plan de desarrollo.'],
    ['Alcance del servicio de SEO y mantenimiento', 'Posicionamiento orgánico en Google, seguimiento de palabras clave, optimización continua de contenidos, análisis del posicionamiento, informes mensuales de rendimiento, mantenimiento técnico de la web, modificaciones menores de textos e imágenes, y modificaciones/mantenimiento de FlaksBot cuando el cliente lo tenga contratado. Los rediseños importantes, ampliaciones y funcionalidades nuevas se evalúan y presupuestan por separado.'],
    ['Rentabilidad del SEO y mantenimiento (mensual)', 'Precio $60.000; costo de horas de trabajo $12.000; otros costos $0; resultado económico $48.000; margen 80%. La distribución individual de la hora mensual entre Germán y Ezequiel no fue definida.'],
    ['Exclusión: Integración con CRM', 'No incluida'],
    ['Exclusión: Registro y pago del dominio', 'A cargo del cliente'],
    ['Exclusión: Producción fotográfica y audiovisual', 'No incluida en el precio base'],
    ['Exclusión: Integración con agenda de turnos', 'No incluida en el precio base'],
    ['Servicio adicional: Producción fotográfica y audiovisual', 'Presupuesto adicional'],
    ['Servicio adicional: Integración con agenda de turnos', 'Presupuestar individualmente cuando el cliente lo solicite'],
    ['Nota sobre agentes de IA', 'No se ofrecerá un agente de inteligencia artificial independiente como adicional estándar de la landing. FlaksBot se presenta como un upgrade dentro del mismo presupuesto comercial.'],
    ['Proceso de desarrollo (7 etapas)', '1) Contratación: propuesta comercial, confirmación del alcance, cobro del anticipo del 50%. 2) Recopilación de información: formulario propio de FLAKS, información comercial, identidad visual y materiales. 3) Estrategia y estructura: objetivos comerciales, estructura de la landing, textos comerciales. 4) Diseño y desarrollo: diseño visual, desarrollo responsive, funcionalidades, configuración de FlaksBot cuando corresponda. 5) Control de calidad interno: revisión técnica y visual, verificación de funcionamiento, control de formularios y CTAs. 6) Presentación y correcciones: URL funcional de prueba, hasta 3 rondas de modificaciones. 7) Publicación y entrega: cobro del saldo restante, publicación, configuración final de infraestructura y medición, entrega del código fuente, inicio del soporte de 30 días.'],
    ['Organización interna', 'Revisión interna semanal de 30 minutos, usando el tablero interno de FLAKS. Control de tiempos: registrar únicamente desviaciones importantes.'],
    ['Plan comercial operativo', 'Gestionar campañas de Meta Ads (Ezequiel, diariamente); prospección por email (Ezequiel, días hábiles); prospección por WhatsApp (Ezequiel, días hábiles); responder y calificar consultas (Ezequiel, diariamente); seguimiento de presupuestos (Ezequiel, días hábiles); crear nuevos creativos publicitarios (Ambos, semanalmente); publicar casos de éxito y desarrollos (Ambos, semanalmente); revisar métricas comerciales (Ambos, semanalmente).'],
    ['Ofertas de entrada', 'Presupuesto personalizado sin cargo; auditoría web gratuita; demostración de FlaksBot.'],
    ['Simulación de rentabilidad mensual (escenario de referencia, no objetivo obligatorio)', '1 Landing estratégica + 1 Landing estratégica con FlaksBot + 4 clientes recurrentes de SEO y mantenimiento. Facturación mensual total $880.000. Costos operativos estimados $45.999; horas de trabajo totales 22 h valorizadas en $264.000; presupuesto publicitario $100.000. Resultado económico antes de publicidad $570.001; después de publicidad $470.001 (margen 53,41%). Importe restante antes de valorizar las horas de trabajo: $734.001 (no es necesariamente saldo de caja real). Distribución hipotética 50/50 entre los socios: $235.000,50 cada uno (simulación, no política de reparto aprobada).'],
    ['Rentabilidad con adquisición de clientes — Plan A', 'Escenario de 2 ventas mensuales con presupuesto publicitario de $100.000. Resultado económico antes de publicidad $155.000; costo de adquisición imputado $50.000; resultado después de publicidad $105.000 (margen 38,18%). Costo máximo de adquisición para mantener un margen del 40%: $45.000.'],
    ['Rentabilidad con adquisición de clientes — Plan B', 'Escenario de 2 ventas mensuales con presupuesto publicitario de $100.000. Resultado económico antes de publicidad $223.001; costo de adquisición imputado $50.000; resultado después de publicidad $173.001 (margen 47,40%). Costo máximo de adquisición para mantener un margen del 40%: $77.001.'],
    ['Pendiente de definir (1/14)', 'Aprobación formal definitiva de la ficha comercial y operativa.'],
    ['Pendiente de definir (2/14)', 'Costos reales de infraestructura por cliente.'],
    ['Pendiente de definir (3/14)', 'Capacidad efectiva de Hostinger Business.'],
    ['Pendiente de definir (4/14)', 'Costos reales de herramientas de inteligencia artificial imputados por proyecto.'],
    ['Pendiente de definir (5/14)', 'Validación técnica y comercial de FlaksBot.'],
    ['Pendiente de definir (6/14)', 'Renovación anual específica de FlaksBot para clientes sin abono de mantenimiento.'],
    ['Pendiente de definir (7/14)', 'Impuestos y comisiones reales aplicables.'],
    ['Pendiente de definir (8/14)', 'Porcentaje de contratación del Plan B.'],
    ['Pendiente de definir (9/14)', 'Porcentaje de contratación de SEO y mantenimiento.'],
    ['Pendiente de definir (10/14)', 'Costo real de adquisición de clientes.'],
    ['Pendiente de definir (11/14)', 'Tasa de cierre comercial real.'],
    ['Pendiente de definir (12/14)', 'Estado efectivo de las 23 tareas de implementación.'],
    ['Pendiente de definir (13/14)', 'Reserva económica para soporte técnico posterior a la publicación.'],
    ['Pendiente de definir (14/14)', 'Garantías comerciales adicionales al soporte de 30 días.'],
  ];
  CONDICIONES.forEach(([etiqueta, valor], i) => insertarCondicion.run(sid, etiqueta, valor, i));

  // --- 5. Público objetivo (sección 6) ---
  const insertarPublico = db.prepare('INSERT INTO servicio_publico (servicio_id, tipo, texto, orden) VALUES (?, ?, ?, ?)');
  const PUBLICO_PRIORITARIO = ['Profesionales de la salud', 'Profesionales independientes', 'Constructoras y servicios para el hogar', 'Empresas de servicios'];
  const PUBLICO_SECUNDARIO = ['Industrias y empresas B2B', 'Educación y capacitación'];
  const PUBLICO_EXCLUIDO = ['Inmobiliarias', 'Marcas personales', 'Emprendimientos que recién comienzan'];
  PUBLICO_PRIORITARIO.forEach((texto, i) => insertarPublico.run(sid, 'prioritario', texto, i));
  PUBLICO_SECUNDARIO.forEach((texto, i) => insertarPublico.run(sid, 'secundario', texto, i));
  PUBLICO_EXCLUIDO.forEach((texto, i) => insertarPublico.run(sid, 'excluido', texto, i));

  // --- 6. Herramientas e infraestructura (sección 7) ---
  const insertarHerramienta = db.prepare('INSERT INTO servicio_herramientas (servicio_id, nombre, categoria, orden) VALUES (?, ?, ?, ?)');
  const HERRAMIENTAS = [
    ['ChatGPT + Codex', 'Desarrollo e inteligencia artificial'],
    ['Claude', 'Desarrollo e inteligencia artificial'],
    ['Visual Studio Code', 'Desarrollo e inteligencia artificial'],
    ['GitHub', 'Desarrollo e inteligencia artificial'],
    ['Hostinger Business', 'Infraestructura'],
    ['SMTP / Hostinger', 'Infraestructura'],
    ['ChatGPT', 'Redacción y generación de contenidos'],
    ['Google Search Console', 'SEO y posicionamiento'],
    ['PageSpeed Insights', 'SEO y posicionamiento'],
    ['Screaming Frog', 'SEO y posicionamiento'],
    ['Google Analytics 4', 'Analítica y medición'],
    ['Google Tag Manager', 'Analítica y medición'],
    ['Microsoft Clarity', 'Analítica y medición'],
    ['Meta Pixel', 'Analítica y medición'],
    ['FlaksBot', 'Herramientas comerciales propias'],
    ['Formulario propio FLAKS', 'Herramientas comerciales propias'],
    ['Google Sheets', 'Gestión y organización'],
  ];
  HERRAMIENTAS.forEach(([nombre, categoria], i) => insertarHerramienta.run(sid, nombre, categoria, i));

  // --- 7. Costos estimados de producción (sección 8) ---
  // Estimaciones internas de FLAKS: no son gastos reales ya cargados en el
  // módulo de Gastos. Los costos compartidos se repiten en cada plan porque
  // la rentabilidad se calcula por plan vendido; lo que no escala por unidad
  // vendida (la inversión única de FlaksBot) queda con plan_id NULL.
  const insertarCosto = db.prepare('INSERT INTO servicio_costos (servicio_id, plan_id, concepto, monto, tipo, nota, orden) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const COSTOS_COMPARTIDOS = [
    ['Hosting anual por cliente', 6000],
    ['Correo corporativo anual', 0],
    ['Herramientas de IA imputadas', 6000],
    ['Recursos gráficos y licencias', 0],
    ['Otras herramientas compartidas', 6000],
  ];
  COSTOS_COMPARTIDOS.forEach(([concepto, monto], i) => {
    insertarCosto.run(sid, planAId, concepto, monto, 'imputado', '', i);
    insertarCosto.run(sid, planBId, concepto, monto, 'imputado', '', i);
  });
  insertarCosto.run(sid, planBId, 'Amortización por cliente (desarrollo de FlaksBot)', 5000, 'amortizacion',
    'Base: inversión única de $50.000 de desarrollo inicial, amortizada entre 10 clientes previstos.', COSTOS_COMPARTIDOS.length);
  insertarCosto.run(sid, planBId, 'Infraestructura anual adicional por bot', 4999, 'imputado', '', COSTOS_COMPARTIDOS.length + 1);
  insertarCosto.run(sid, null, 'Desarrollo inicial de FlaksBot', 50000, 'amortizacion',
    'Inversión única, no un costo por cliente. Se amortiza en 10 clientes previstos a razón de $5.000 c/u (ver "Amortización por cliente" en el Plan B). No imputar el monto completo a un solo cliente.', 0);

  // --- 8. Horas de producción (sección 9) ---
  // Valor interno de la hora: Germán y Ezequiel, $12.000 c/u (ya usado como
  // valor por defecto de la calculadora). Las horas del Plan B incluyen las
  // del Plan A más la configuración adicional de FlaksBot.
  const insertarHora = db.prepare('INSERT INTO servicio_horas (servicio_id, plan_id, actividad, horas_german, horas_ezequiel, orden) VALUES (?, ?, ?, ?, ?, ?)');
  const HORAS_PLAN_A = [
    ['Contratación', 0, 0.5],
    ['Recopilación de información', 0, 0.5],
    ['Estrategia y estructura', 0, 0.5],
    ['Diseño y desarrollo', 2.5, 0],
    ['Control de calidad', 0.5, 0.5],
    ['Presentación y correcciones', 1.5, 0],
    ['Publicación y entrega', 0.5, 0.5],
    ['Venta, Meta Ads y cierre por WhatsApp', 0, 1],
  ];
  HORAS_PLAN_A.forEach(([actividad, g, e], i) => {
    insertarHora.run(sid, planAId, actividad, g, e, i);
    insertarHora.run(sid, planBId, actividad, g, e, i);
  });
  insertarHora.run(sid, planBId, 'Configuración adicional de FlaksBot', 0, 1, HORAS_PLAN_A.length);

  // --- 9. Responsabilidades internas definitivas (sección 12) ---
  const insertarResponsable = db.prepare('INSERT INTO servicio_responsables (servicio_id, persona, area, orden) VALUES (?, ?, ?, ?)');
  const RESPONSABLES_AREA = [
    ['Ezequiel', 'Gestión de Meta Ads'],
    ['Ezequiel', 'Prospección por email y WhatsApp'],
    ['Ezequiel', 'Respuesta y calificación de consultas'],
    ['Ezequiel', 'Presupuestos y cierre de ventas'],
    ['Ambos', 'Cobros y seguimiento de pagos'],
    ['Ambos', 'Creativos publicitarios'],
    ['Ambos', 'Contenido orgánico y portfolio'],
    ['Ezequiel', 'Onboarding y recopilación de información'],
    ['Ezequiel', 'Estrategia, estructura y textos'],
    ['German', 'Diseño y desarrollo web'],
    ['Ezequiel', 'Configuración de FlaksBot'],
    ['German', 'Control de calidad interno'],
    ['German', 'Presentación al cliente'],
    ['German', 'Modificaciones y correcciones'],
    ['German', 'Publicación y entrega'],
    ['German', 'Soporte técnico durante los primeros 30 días'],
    ['Ezequiel', 'Análisis y optimización SEO mensual'],
    ['Ambos', 'Generación y envío de informes SEO'],
    ['German', 'Modificaciones menores de la web'],
    ['Ezequiel', 'Modificaciones y soporte de FlaksBot'],
    ['Ambos', 'Renovaciones de hosting'],
    ['Ezequiel', 'Seguimiento de satisfacción del cliente'],
    ['Ambos', 'Revisión de métricas comerciales'],
    ['Ambos', 'Control de rentabilidad'],
    ['Ambos', 'Mejora de procesos y automatizaciones'],
    ['Ezequiel', 'Gestión de infraestructura y herramientas'],
  ];
  RESPONSABLES_AREA.forEach(([persona, area], i) => insertarResponsable.run(sid, persona, area, i));

  // --- 10. Estrategia comercial (sección 13) ---
  const insertarEstrategia = db.prepare('INSERT INTO servicio_estrategia (servicio_id, canal, tipo, orden) VALUES (?, ?, ?, ?)');
  const ESTRATEGIA = [
    ['Meta Ads', 'principal'],
    ['Prospección fría por email', 'principal'],
    ['Prospección fría por WhatsApp', 'principal'],
    ['Contenido orgánico', 'principal'],
    ['Clientes actuales y referidos', 'complementario'],
    ['SEO de Flaks', 'complementario'],
    ['Google Ads', 'evaluar'],
    ['LinkedIn', 'evaluar'],
  ];
  ESTRATEGIA.forEach(([canal, tipo], i) => insertarEstrategia.run(sid, canal, tipo, i));

  // --- 11. Objetivos comerciales y operativos (sección 14) ---
  const insertarObjetivo = db.prepare('INSERT INTO servicio_objetivos (servicio_id, texto, meta_valor, meta_unidad, periodo, orden) VALUES (?, ?, ?, ?, ?, ?)');
  const OBJETIVOS = [
    ['Ventas nuevas mensuales', 2, 'landing pages', 'mensual'],
    ['Nuevos clientes de SEO y mantenimiento (deseable)', 1, 'cliente', 'mensual'],
    ['Margen económico mínimo por proyecto', 40, '%', null],
    ['Tiempo máximo de producción de una landing', 10, 'horas', null],
    ['Emails de prospección diarios', 8, 'emails', 'diario'],
    ['WhatsApp de prospección diarios', 8, 'mensajes', 'diario'],
    ['Presupuesto mensual de Meta Ads', 100000, '$ ARS', 'mensual'],
    ['Costo estimado por consulta', 2600, '$ ARS', null],
    ['Tasa de cierre estimada', 6, '%', null],
    ['Revisión interna', 1, 'reunión', 'semanal'],
    ['Duración de revisión interna', 30, 'minutos', null],
    ['Porcentaje de clientes que contratan FlaksBot', null, null, null],
    ['Porcentaje de clientes que contratan SEO y mantenimiento', null, null, null],
    ['Distribución de ventas entre Plan A y Plan B', null, null, null],
  ];
  OBJETIVOS.forEach(([texto, meta_valor, meta_unidad, periodo], i) =>
    insertarObjetivo.run(sid, texto, meta_valor, meta_unidad, periodo, i));

  // --- 12. Checklist de implementación (sección 17) ---
  // Las 23 tareas quedan todas "pendiente" (pendientes de verificación, tal
  // como pide el documento). Las de prioridad "no definida" quedan en el
  // valor por defecto del esquema ('media'); las que el documento marca
  // explícitamente Alta/Media usan ese valor.
  const insertarTarea = db.prepare(`
    INSERT INTO servicio_tareas (servicio_id, titulo, responsable_id, prioridad, estado, observaciones, orden)
    VALUES (?, ?, ?, ?, 'pendiente', ?, ?)
  `);
  const idGerman = idUsuario('german');
  const idEzequiel = idUsuario('ezequiel');
  function responsableTarea(persona) {
    if (persona === 'German') return { id: idGerman, nota: 'Pendiente de verificación.' };
    if (persona === 'Ezequiel') return { id: idEzequiel, nota: 'Pendiente de verificación.' };
    return { id: null, nota: 'Pendiente de verificación. Responsable: Ambos (sin asignación individual).' };
  }
  const TAREAS = [
    ['Desarrollar FlaksBot y su panel de atención en vivo', 'Ezequiel', 'media'],
    ['Crear una demo comercial funcional de FlaksBot', 'Ambos', 'media'],
    ['Crear formulario propio de onboarding', 'Ezequiel', 'media'],
    ['Preparar componentes web reutilizables', 'German', 'media'],
    ['Crear checklist de control de calidad', 'German', 'media'],
    ['Preparar tutorial de registro de dominio NIC Argentina', 'Ezequiel', 'media'],
    ['Actualizar página de servicios FLAKS', 'German', 'media'],
    ['Crear plantilla de presupuesto con ambos planes', 'Ambos', 'media'],
    ['Organizar portfolio por rubro', 'Ambos', 'media'],
    ['Preparar creativos para los cuatro nichos prioritarios', 'Ambos', 'media'],
    ['Preparar guion de venta y objeciones', 'Ezequiel', 'media'],
    ['Crear plantilla de auditoría gratuita', 'Ezequiel', 'media'],
    ['Optimizar prospección fría por email', 'Ezequiel', 'alta'],
    ['Automatizar preparación de prospectos para WhatsApp', 'Ezequiel', 'alta'],
    ['Automatizar seguimiento de presupuestos', 'Ezequiel', 'alta'],
    ['Automatizar onboarding de clientes y briefs', 'Ezequiel', 'alta'],
    ['Automatizar generación de presupuestos', 'Ezequiel', 'alta'],
    ['Automatizar estructura y redacción web', 'Ezequiel', 'alta'],
    ['Automatizar control de calidad técnico', 'German', 'alta'],
    ['Automatizar informes mensuales de SEO', 'Ambos', 'alta'],
    ['Automatizar avisos de renovación de hosting', 'Ambos', 'media'],
    ['Automatizar registro de rentabilidad', 'Ambos', 'media'],
    ['Automatizar análisis de Meta Ads', 'Ezequiel', 'media'],
  ];
  TAREAS.forEach(([titulo, persona, prioridad], i) => {
    const { id, nota } = responsableTarea(persona);
    insertarTarea.run(sid, titulo, id, prioridad, nota, i);
  });

  db.prepare('INSERT OR REPLACE INTO app_meta (clave, valor) VALUES (?, ?)').run(MARCA, new Date().toISOString());
  return true;
}

module.exports = { seedServicio01 };
