/**
 * Fecha de hoy (AAAA-MM-DD) según el reloj del equipo. `toISOString()` a secas
 * da la de Londres, que en Ecuador ya es "mañana" desde las 19:00.
 */
export function fechaHoy(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
