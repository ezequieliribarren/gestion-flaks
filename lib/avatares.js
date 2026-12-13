// Avatar visual por persona: foto real para German/Ezequiel, iniciales para el resto.
const FOTOS = {
  German: '/public/avatares/german.jpg',
  Ezequiel: '/public/avatares/ezequiel.jpg',
};

const INICIALES = {
  German: { bg: 'bg-brand-600', label: 'G' },
  Ezequiel: { bg: 'bg-accent-700', label: 'E' },
  Ambos: { bg: 'bg-slate-400', label: 'A' },
};

function avatarPersona(persona) {
  if (FOTOS[persona]) return { tipo: 'foto', src: FOTOS[persona] };
  const ini = INICIALES[persona] || { bg: 'bg-slate-300', label: persona ? String(persona)[0] : '?' };
  return { tipo: 'inicial', bg: ini.bg, label: ini.label };
}

module.exports = { avatarPersona };
