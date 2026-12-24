// Una etapa (técnico, jefe, director) puede firmar el certificado las veces que
// necesite: el equipo avanza cuando quien firma indica que terminó.
import * as fs from 'fs';
import { EstadoRecepcion, Prisma } from '@prisma/client';
import { findByteRange } from '@signpdf/utils';

export const ESTADOS_DE_FIRMA: EstadoRecepcion[] = [
  EstadoRecepcion.PENDIENTE_FIRMA_TECNICO,
  EstadoRecepcion.REVISION_JEFE,
  EstadoRecepcion.REVISION_DIRECTOR,
];

export function contarFirmasPdf(pdf: Buffer): number {
  return findByteRange(pdf).byteRangeStrings.length;
}

export async function contarFirmasArchivo(ruta: string): Promise<number> {
  try {
    return contarFirmasPdf(await fs.promises.readFile(ruta));
  } catch {
    return 0;
  }
}

/**
 * Firmas puestas desde que el equipo entró a su etapa actual. En el historial
 * son las que no cambiaron de estado; las de una vuelta anterior no cuentan.
 */
export async function firmasEnEtapa(
  db: Prisma.TransactionClient,
  equipoId: number,
  estado: EstadoRecepcion,
): Promise<number> {
  if (!ESTADOS_DE_FIRMA.includes(estado)) return 0;
  const entrada = await db.historialEstado.findFirst({
    where: { equipo_recepcion_id: equipoId, estado_nuevo: estado, NOT: { estado_anterior: estado } },
    orderBy: { id: 'desc' },
    select: { id: true },
  });
  return db.historialEstado.count({
    where: {
      equipo_recepcion_id: equipoId,
      accion: 'APROBAR',
      estado_anterior: estado,
      estado_nuevo: estado,
      ...(entrada && { id: { gt: entrada.id } }),
    },
  });
}
