// Una orden puede tener varias facturas y un solo comprobante de pago. Su
// monto se reparte entre ellas (de la más antigua a la más nueva, hasta cubrir
// el neto de cada una) para que el mismo dinero no cuente dos veces.
import { EstadoFactura } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

//
// RF-21: a una factura que agrupa órdenes se le suma además el comprobante de
// cada orden agrupada.
export async function repartirComprobante(prisma: PrismaService, deOrdenId: number) {
  // El comprobante de una orden agrupada va a la factura de la orden principal.
  const agrupada = await prisma.facturaOrdenExtra.findFirst({
    where: { orden_id: deOrdenId, factura: { estado: { not: 'ANULADA' } } },
    select: { factura: { select: { orden_trabajo_id: true } } },
  });
  const ordenId = agrupada?.factura.orden_trabajo_id ?? deOrdenId;
  const orden = await prisma.ordenTrabajo.findUnique({
    where: { id: ordenId },
    select: { comprobante_ruta: true, comprobante_nombre: true, monto_comprobante: true },
  });
  if (!orden) return;
  const facturas = await prisma.factura.findMany({
    where: { orden_trabajo_id: ordenId, estado: { not: 'ANULADA' } },
    include: {
      pagos: { select: { monto: true } },
      ordenes_extra: {
        select: {
          orden: { select: { comprobante_ruta: true, comprobante_nombre: true, monto_comprobante: true } },
        },
      },
    },
    orderBy: { id: 'asc' },
  });

  let restante = Number(orden.monto_comprobante ?? 0);
  for (const [i, f] of facturas.entries()) {
    const neto = Number(f.total) - Number(f.retencion_iva) - Number(f.retencion_renta);
    // La última recibe todo lo que sobre, para no perder un pago en exceso.
    const asignado =
      i === facturas.length - 1 ? restante : Math.min(restante, Math.max(neto, 0));
    restante = Math.round((restante - asignado) * 100) / 100;

    const deAgrupadas = f.ordenes_extra.reduce((s, e) => s + Number(e.orden.monto_comprobante ?? 0), 0);
    const porComprobante = Math.round((asignado + deAgrupadas) * 100) / 100;
    const cobrado = f.pagos.reduce((s, p) => s + Number(p.monto), 0) + porComprobante;
    const estado: EstadoFactura =
      cobrado > 0.005
        ? neto - cobrado <= 0.005
          ? 'PAGADA'
          : 'PARCIAL'
        : f.estado === 'PAGADA' || f.estado === 'PARCIAL'
          ? 'EMITIDA'
          : f.estado;
    const archivo =
      (orden.comprobante_ruta && (i === 0 || asignado > 0) ? orden : null) ??
      f.ordenes_extra.find((e) => e.orden.comprobante_ruta)?.orden;
    await prisma.factura.update({
      where: { id: f.id },
      data: {
        comprobante_ruta: archivo?.comprobante_ruta ?? null,
        comprobante_nombre: archivo?.comprobante_nombre ?? null,
        monto_comprobante: porComprobante > 0 ? porComprobante : null,
        estado,
      },
    });
  }
}
