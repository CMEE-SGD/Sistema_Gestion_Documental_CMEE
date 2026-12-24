// RF-14: datos que debe tener la ficha de un cliente para emitirle documentos.
// Misma regla que backend/src/common/helpers/datos-cliente.ts.
export function datosFaltantes(c: {
  ruc?: string | null;
  email?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  representante?: string | null;
}): string[] {
  return [
    !c.ruc?.trim() && 'RUC o cédula',
    !c.email?.trim() && 'correo electrónico',
    !c.direccion?.trim() && 'dirección',
    !c.telefono?.trim() && 'teléfono',
    !c.representante?.trim() && 'representante',
  ].filter((dato): dato is string => !!dato);
}
