// RF-24: mismo criterio que el backend (common/helpers/jefe-tecnico.ts).
export function esJefeDepartamentoTecnico(
  usuario: { persona?: { puesto?: string | null } | null; grupos?: { nombre?: string }[] } | null,
): boolean {
  if (usuario?.grupos?.some((g) => g.nombre === 'GOD_MODE')) return true;
  const n = (usuario?.persona?.puesto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /\bjefe (de |del )?(departamento )?tecnico\b/.test(n);
}
