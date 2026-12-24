import type { OrdenTrabajoDetalle } from './VistaDetalleOrden';

/**
 * Si tiene sentido ofrecer la copia "Provisional": no a clientes militares (no
 * pagan) ni con el comprobante ya subido. El servidor revisa además el crédito
 * aprobado y las facturas pagadas.
 */
export const ofreceProvisional = (orden: OrdenTrabajoDetalle): boolean =>
  orden.cliente?.tipo !== 'MILITAR' && !orden.comprobante_ruta;
