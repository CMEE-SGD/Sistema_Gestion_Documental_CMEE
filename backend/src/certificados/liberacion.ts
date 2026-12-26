// Cuándo se libera el certificado original de una orden. Mientras no, el cliente
// solo puede recibir la copia "PROVISIONAL".
import { PrismaService } from '../prisma/prisma.service';
import { topeDeOrden } from '../facturacion/tope-orden';

export async function originalLiberado(prisma: PrismaService, ordenId: number): Promise<boolean> {
  const orden = await prisma.ordenTrabajo.findUnique({
    where: { id: ordenId },
    select: {
      condicion_pago: true,
      comprobante_ruta: true,
      monto_comprobante: true,
      cliente: { select: { tipo: true } },
      solicitudes_credito: { where: { estado: 'APROBADA' }, select: { id: true }, take: 1 },
      facturas: { where: { estado: { not: 'ANULADA' } }, select: { estado: true } },
      // RF-21: facturas de otra orden que también cobran esta.
      facturas_agrupadas: {
        where: { factura: { estado: { not: 'ANULADA' } } },
        select: { factura: { select: { estado: true } } },
      },
    },
  });
  if (!orden) return false;
  // A los clientes militares no se les cobra.
  if (orden.cliente?.tipo === 'MILITAR' || orden.condicion_pago === 'SIN_COSTO') return true;
  // Comprobante de pago registrado en la orden, o crédito aprobado (RF-10).
  if (orden.comprobante_ruta && orden.monto_comprobante != null) return true;
  if (orden.solicitudes_credito.length > 0) return true;
  // Cobro registrado en Financiero: todas sus facturas pagadas y, si la orden
  // se factura por partes, ya facturado todo su valor.
  const facturas = [...orden.facturas, ...orden.facturas_agrupadas.map((a) => a.factura)];
  if (facturas.length === 0 || facturas.some((f) => f.estado !== 'PAGADA')) {
    return false;
  }
  const tope = await topeDeOrden(prisma, ordenId);
  return !tope || tope.pendiente <= 0.005;
}
