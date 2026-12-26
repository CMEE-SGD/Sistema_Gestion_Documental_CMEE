// RF-01: la orden de trabajo recibe los equipos que se cotizaron en su
// proforma; un equipo extra necesita una proforma adicional.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Ítems de la proforma y cuántas unidades de cada uno faltan por recibir. */
export async function equiposPendientes(
  prisma: PrismaService,
  proformaId: number,
  /** Equipos que se están quitando: su unidad vuelve a estar libre. */
  excluir: number[] = [],
) {
  const proforma = await prisma.proforma.findUnique({
    where: { id: proformaId },
    select: {
      numero: true,
      items: {
        orderBy: { orden: 'asc' },
        select: {
          orden: true,
          cantidad: true,
          descripcion: true,
          marca: true,
          modelo: true,
          rango: true,
          puntos_calibracion: true,
          puntos_por_defecto: true,
        },
      },
    },
  });
  if (!proforma) throw new NotFoundException('La proforma seleccionada no existe.');

  // Las filas "en otro laboratorio" son el mismo equipo: no cuentan.
  const recibidos = await prisma.equipoRecepcion.findMany({
    where: {
      id: { notIn: excluir },
      equipo_principal_id: null,
      proforma_item: { not: null },
      orden_trabajo: { proforma_id: proformaId },
    },
    select: { proforma_item: true },
  });

  return {
    numero: proforma.numero,
    // Las proformas antiguas sin ítems no limitan los equipos.
    tiene_detalle: proforma.items.length > 0,
    items: proforma.items.map((i) => ({
      ...i,
      pendiente: Math.max(
        0,
        i.cantidad - recibidos.filter((r) => r.proforma_item === i.orden).length,
      ),
    })),
  };
}

export async function validarEquiposDeLaProforma(
  prisma: PrismaService,
  proformaId: number,
  nuevos: { equipo_descripcion: string; proforma_item?: number }[],
  excluir: number[] = [],
) {
  if (nuevos.length === 0) return;
  const { numero, tiene_detalle, items } = await equiposPendientes(prisma, proformaId, excluir);
  if (!tiene_detalle) return;

  const libres = new Map(items.map((i) => [i.orden, i.pendiente]));
  for (const equipo of nuevos) {
    const quedan = equipo.proforma_item == null ? undefined : libres.get(equipo.proforma_item);
    if (quedan === undefined) {
      throw new BadRequestException(
        `"${equipo.equipo_descripcion}" no está en la proforma ${numero}. Un equipo extra necesita una proforma adicional (botón "Proforma adicional" en el detalle de la orden original).`,
      );
    }
    if (quedan <= 0) {
      throw new BadRequestException(
        `La proforma ${numero} no tiene más unidades por recibir de "${equipo.equipo_descripcion}".`,
      );
    }
    libres.set(equipo.proforma_item as number, quedan - 1);
  }
}
