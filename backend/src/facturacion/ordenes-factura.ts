// RF-21: una factura puede cobrar, además de su orden, otras órdenes del mismo
// cliente (típicamente las adicionales por equipos pedidos en sitio).
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { topeDeOrden } from './tope-orden';

const centavos = (n: number) => Math.round(n * 100) / 100;

/** La orden donde empezó el trabajo: ella misma si no es adicional. */
export async function ordenOriginal(prisma: PrismaService, ordenId: number): Promise<number> {
  const orden = await prisma.ordenTrabajo.findUnique({
    where: { id: ordenId },
    select: { proforma: { select: { orden_original_id: true } } },
  });
  return orden?.proforma?.orden_original_id ?? ordenId;
}

/**
 * Órdenes del mismo cliente que se pueden cobrar junto con `ordenId`: entregadas,
 * con costo y sin factura. `adicional` marca las del mismo trabajo.
 */
export async function ordenesAgrupables(prisma: PrismaService, ordenId: number) {
  const orden = await prisma.ordenTrabajo.findUnique({
    where: { id: ordenId },
    select: { cliente_id: true },
  });
  if (!orden) return [];
  const sinAnular = { estado: { not: 'ANULADA' as const } };
  const otras = await prisma.ordenTrabajo.findMany({
    where: {
      id: { not: ordenId },
      cliente_id: orden.cliente_id,
      // `not` por sí solo dejaría fuera las órdenes sin condición de pago.
      OR: [{ condicion_pago: null }, { condicion_pago: { not: 'SIN_COSTO' } }],
      equipos: { some: {}, every: { estado: 'FINALIZADO' } },
      facturas: { none: sinAnular },
      facturas_agrupadas: { none: { factura: sinAnular } },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      orden_trabajo_fisica: true,
      monto_comprobante: true,
      equipos: { orderBy: { id: 'asc' }, select: { id: true, equipo_descripcion: true } },
    },
  });
  const raiz = await ordenOriginal(prisma, ordenId);
  return Promise.all(
    otras.map(async (o) => ({
      ...o,
      adicional: (await ordenOriginal(prisma, o.id)) === raiz,
      // Del mismo trabajo, puede ser la orden donde empezó.
      original: o.id === raiz,
      valor: (await topeDeOrden(prisma, o.id))?.pendiente ?? null,
    })),
  );
}

/**
 * Comprueba que el total quepa en las proformas de las órdenes y dice cuánto
 * corresponde a cada orden agrupada (lo demás es de la principal).
 */
export async function repartirValor(
  prisma: PrismaService,
  principalId: number,
  extraIds: number[],
  total: number,
) {
  const topes = await Promise.all([principalId, ...extraIds].map((id) => topeDeOrden(prisma, id)));
  // Varias órdenes pueden salir de una proforma: su valor cuenta una sola vez.
  const libre = new Map(topes.filter(Boolean).map((t) => [t!.proforma, t!.pendiente]));
  if (topes.every(Boolean)) {
    const disponible = centavos([...libre.values()].reduce((s, v) => s + v, 0));
    if (total > disponible + 0.005) {
      throw new BadRequestException(
        `La factura supera el valor de las órdenes: quedan por facturar USD ${disponible.toFixed(2)} ` +
          `entre ${[...libre.keys()].join(' y ')}.`,
      );
    }
  }
  let resto = total;
  return extraIds.map((orden_id, i) => {
    const tope = topes[i + 1];
    const monto = tope ? centavos(Math.min(libre.get(tope.proforma)!, resto)) : 0;
    if (tope) libre.set(tope.proforma, centavos(libre.get(tope.proforma)! - monto));
    resto = centavos(resto - monto);
    return { orden_id, monto };
  });
}
