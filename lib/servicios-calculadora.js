'use strict';

// Fórmulas de rentabilidad del módulo Servicios (ver prompt, sección 15). Vive
// separado de routes/servicios.js para que el panel "estático" de rentabilidad
// por plan (sección 14) y la calculadora interactiva (sección 15) usen
// exactamente la misma lógica — nunca valores fijos.

// Rentabilidad de un solo plan, vendido una vez (sección 14 de la ficha).
function rentabilidadPlan(plan, valorHoraGerman, valorHoraEzequiel) {
  const herramientas = (plan.costos || []).reduce((a, c) => a + Number(c.monto || 0), 0);
  const horasGerman = (plan.horas || []).reduce((a, h) => a + Number(h.horas_german || 0), 0);
  const horasEzequiel = (plan.horas || []).reduce((a, h) => a + Number(h.horas_ezequiel || 0), 0);
  const trabajo = horasGerman * Number(valorHoraGerman || 0) + horasEzequiel * Number(valorHoraEzequiel || 0);
  const precio = Number(plan.precio || 0);
  const resultado = precio - herramientas - trabajo;
  const margen = precio > 0 ? resultado / precio : 0;
  return { precio, herramientas, horasGerman, horasEzequiel, horasTotales: horasGerman + horasEzequiel, trabajo, resultado, margen };
}

// Calculadora interactiva: varios planes, cada uno con una cantidad simulada,
// más publicidad y otros gastos. "cantidades" es un objeto { [plan_id]: cantidad }.
function calcularRentabilidad({ planes, cantidades, valorHoraGerman, valorHoraEzequiel, publicidad, otrosGastos }) {
  let facturacion = 0;
  let herramientas = 0;
  let trabajoSocios = 0;
  let horasImputadas = 0;
  const detalle = [];

  (planes || []).forEach((p) => {
    const cantidad = Number((cantidades && cantidades[p.id]) || 0);
    const r = rentabilidadPlan(p, valorHoraGerman, valorHoraEzequiel);
    if (cantidad > 0) {
      facturacion += r.precio * cantidad;
      herramientas += r.herramientas * cantidad;
      trabajoSocios += r.trabajo * cantidad;
      horasImputadas += r.horasTotales * cantidad;
    }
    detalle.push({ plan: p, cantidad, ...r });
  });

  const pub = Number(publicidad || 0);
  const otros = Number(otrosGastos || 0);
  const resultadoEconomico = facturacion - herramientas - trabajoSocios - pub - otros;
  const margenEconomico = facturacion > 0 ? resultadoEconomico / facturacion : 0;
  const disponibleAntesDeRemunerar = facturacion - herramientas - pub - otros;

  return {
    detalle,
    facturacion,
    herramientas,
    trabajoSocios,
    publicidad: pub,
    otrosGastos: otros,
    resultadoEconomico,
    margenEconomico,
    horasImputadas,
    disponibleAntesDeRemunerar,
    resultadoPorSocio50: resultadoEconomico / 2,
  };
}

module.exports = { rentabilidadPlan, calcularRentabilidad };
