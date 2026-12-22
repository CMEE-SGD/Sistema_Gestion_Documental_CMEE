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

  const { _sum } = await prisma.factura.aggregate({
    where: {
      estado: { not: 'ANULADA' },
      orden_trabajo: { proforma_id: proforma.id },
    },
    _sum: { total: true },
  });
  const valor = Number(proforma.monto);
  const facturado = Number(_sum.total ?? 0);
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
