// RF-22: al dividir una orden en varias facturas, la suma no puede superar su
// valor. La orden no guarda un valor propio: es el total de su proforma, que se
// comparte entre todas las órdenes ligadas a ella. Sin proforma no hay tope.
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export async function topeDeOrden(prisma: PrismaService, ordenId: number) {
  const orden = await prisma.ordenTrabajo.findUnique({
    where: { id: ordenId },
    select: { proforma: { select: { id: true, numero: true, monto: true } } },
  });
  const proforma = orden?.proforma;
  if (!proforma || Number(proforma.monto) <= 0) return null;

  // RF-21: de una factura que agrupa órdenes, a cada proforma le cuenta solo su
  // parte: el total menos lo de las órdenes agrupadas, o lo agrupado.
  const sinAnular = { estado: { not: 'ANULADA' as const } };
  const [propias, agrupadas] = await Promise.all([
    prisma.factura.findMany({
      where: { ...sinAnular, orden_trabajo: { proforma_id: proforma.id } },
      select: { total: true, ordenes_extra: { select: { monto: true } } },
    }),
    prisma.facturaOrdenExtra.aggregate({
      where: { factura: sinAnular, orden: { proforma_id: proforma.id } },
      _sum: { monto: true },
    }),
  ]);
  const valor = Number(proforma.monto);
  const facturado =
    Math.round(
      (propias.reduce(
        (s, f) => s + Number(f.total) - f.ordenes_extra.reduce((x, e) => x + Number(e.monto), 0),
        0,
      ) +
        Number(agrupadas._sum.monto ?? 0)) *
        100,
    ) / 100;
  return {
    proforma: proforma.numero,
    valor,
    facturado,
    pendiente: Math.max(0, Math.round((valor - facturado) * 100) / 100),
  };
}

export async function validarTope(prisma: PrismaService, ordenId: number, total: number) {
  const tope = await topeDeOrden(prisma, ordenId);
  // Medio centavo de margen por los redondeos.
  if (tope && tope.facturado + total > tope.valor + 0.005) {
    throw new BadRequestException(
      `La factura supera el valor de la orden. Proforma ${tope.proforma}: USD ${tope.valor.toFixed(2)}, ` +
        `ya facturado USD ${tope.facturado.toFixed(2)}, pendiente USD ${tope.pendiente.toFixed(2)}.`,
    );
  }
}
