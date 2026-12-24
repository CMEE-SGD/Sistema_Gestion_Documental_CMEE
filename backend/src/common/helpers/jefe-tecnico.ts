// RF-24: el Jefe de Departamento Técnico (uno para todo el centro) es quien
// asigna los laboratorios. "Jefe de Laboratorio" o los demás jefes no.
export function esJefeDepartamentoTecnico(puesto?: string | null): boolean {
  const n = (puesto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return /\bjefe (de |del )?(departamento )?tecnico\b/.test(n);
}
