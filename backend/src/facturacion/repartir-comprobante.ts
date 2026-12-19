// Una orden puede tener varias facturas y un solo comprobante de pago. Su
// monto se reparte entre ellas (de la más antigua a la más nueva, hasta cubrir
// el neto de cada una) para que el mismo dinero no cuente dos veces.
import { EstadoFactura } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export async function repartirComprobante(prisma: PrismaService, ordenId: number) {
  const orden = await prisma.ordenTrabajo.findUnique({
    where: { id: ordenId },
    select: { comprobante_ruta: true, comprobante_nombre: true, monto_comprobante: true },
  });
  if (!orden) return;
  const facturas = await prisma.factura.findMany({
    where: { orden_trabajo_id: ordenId, estado: { not: 'ANULADA' } },
    include: { pagos: { select: { monto: true } } },
    orderBy: { id: 'asc' },
  });

  let restante = Number(orden.monto_comprobante ?? 0);
  for (const [i, f] of facturas.entries()) {
    const neto = Number(f.total) - Number(f.retencion_iva) - Number(f.retencion_renta);
    // La última recibe todo lo que sobre, para no perder un pago en exceso.
    const asignado =
      i === facturas.length - 1 ? restante : Math.min(restante, Math.max(neto, 0));
    restante = Math.round((restante - asignado) * 100) / 100;

    const cobrado = f.pagos.reduce((s, p) => s + Number(p.monto), 0) + asignado;
    const estado: EstadoFactura =
      cobrado > 0.005
        ? neto - cobrado <= 0.005
          ? 'PAGADA'
          : 'PARCIAL'
        : f.estado === 'PAGADA' || f.estado === 'PARCIAL'
          ? 'EMITIDA'
          : f.estado;
    const conArchivo = i === 0 || asignado > 0;
    await prisma.factura.update({
      where: { id: f.id },
      data: {
        comprobante_ruta: conArchivo ? orden.comprobante_ruta : null,
        comprobante_nombre: conArchivo ? orden.comprobante_nombre : null,
        monto_comprobante: asignado > 0 ? asignado : null,
        estado,
      },
    });
  }
}
