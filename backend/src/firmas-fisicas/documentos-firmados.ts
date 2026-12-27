// Qué es "estar firmado": todas las firmas electrónicas del documento, o el
// escaneado firmado a mano. Lo usan la entrega, la creación de la orden y los
// correos.
import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

export type TipoDocumento = 'PROFORMA' | 'ORDEN' | 'NOTA';

const FIRMANTES: Record<TipoDocumento, [rol: string, quien: string][]> = {
  PROFORMA: [
    ['SERVICIO_CLIENTE', 'Servicio al Cliente'],
    ['JEFE_SEC', 'el Jefe del SEC y REM'],
  ],
  ORDEN: [
    ['CMEE', 'quien recibe en el CMEE'],
    ['CLIENTE', 'el cliente'],
  ],
  NOTA: [
    ['CMEE', 'quien entrega en el CMEE'],
    ['CLIENTE', 'el cliente'],
  ],
};

const EXTENSION: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

/** De los ids dados, los que tienen el documento firmado a mano. */
export async function firmadosEnFisico(prisma: PrismaService, tipo: TipoDocumento, ids: number[]) {
  const filas = await prisma.documentoFirmadoFisico.findMany({
    where: { tipo, referencia_id: { in: ids } },
    select: { referencia_id: true },
  });
  return new Set(filas.map((f) => f.referencia_id));
}

/** El escaneado, listo para adjuntar a un correo, o null si no hay. */
export async function archivoFisico(
  prisma: PrismaService,
  tipo: TipoDocumento,
  id: number,
  nombre: string,
) {
  const doc = await prisma.documentoFirmadoFisico.findUnique({
    where: { tipo_referencia_id: { tipo, referencia_id: id } },
    select: { contenido: true, mime: true },
  });
  return doc && { nombre: nombre + EXTENSION[doc.mime], contenido: Buffer.from(doc.contenido) };
}

/** Los documentos que deben estar firmados para entregar la orden. */
export async function documentosDeEntrega(prisma: PrismaService, ordenId: number) {
  const orden = await prisma.ordenTrabajo.findUnique({
    where: { id: ordenId },
    select: {
      orden_trabajo_fisica: true,
      firmas: { select: { rol: true } },
      nota_entrega: { select: { numero: true, firmas: { select: { rol: true } } } },
      proforma: { select: { id: true, numero: true, firmas: { select: { rol: true } } } },
    },
  });
  if (!orden) return [];
  const documentos: {
    tipo: TipoDocumento;
    id: number;
    nombre: string;
    firmas: { rol: string }[];
  }[] = [];
  // Una orden sin proforma no tiene ese documento que firmar.
  if (orden.proforma) {
    const { id, numero, firmas } = orden.proforma;
    documentos.push({ tipo: 'PROFORMA', id, nombre: `Proforma ${numero}`, firmas });
  }
  documentos.push({
    tipo: 'ORDEN',
    id: ordenId,
    nombre: `Orden de trabajo ${orden.orden_trabajo_fisica}`,
    firmas: orden.firmas,
  });
  if (orden.nota_entrega) {
    documentos.push({
      tipo: 'NOTA',
      id: ordenId,
      nombre: `Nota de entrega ${orden.nota_entrega.numero}`,
      firmas: orden.nota_entrega.firmas,
    });
  }
  return Promise.all(
    documentos.map(async ({ firmas, ...d }) => {
      const fisico = (await firmadosEnFisico(prisma, d.tipo, [d.id])).has(d.id);
      const faltan = fisico
        ? []
        : FIRMANTES[d.tipo].filter(([rol]) => !firmas.some((f) => f.rol === rol)).map(([, q]) => q);
      return { ...d, fisico, faltan };
    }),
  );
}

export async function exigirDocumentosFirmados(prisma: PrismaService, ordenId: number) {
  const pendientes = (await documentosDeEntrega(prisma, ordenId)).filter((d) => d.faltan.length);
  if (!pendientes.length) return;
  const detalle = pendientes.map((d) => `${d.nombre} (falta: ${d.faltan.join(' y ')})`).join('; ');
  throw new BadRequestException(
    `No se puede entregar, hay documentos sin firmar: ${detalle}. Si firmaron en papel, suba el documento escaneado.`,
  );
}
