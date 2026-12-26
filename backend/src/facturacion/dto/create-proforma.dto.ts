export interface ProformaItemDto {
  cantidad: number;
  descripcion: string;
  precio_unitario: number;
  marca: string;
  modelo: string;
  rango: string;
  /** Se omite cuando se marcan los puntos por defecto. */
  puntos_calibracion?: string;
  puntos_por_defecto?: boolean;
}

/**
 * Proforma según el formato AC1.1.F3-2. Llega como multipart, así que el
 * servicio valida los campos (los montos se calculan allí, desde los ítems).
 */
export class CreateProformaDto {
  /** Número de proforma; si se omite se genera SAC-NNNN-CMEE-<año>. */
  numero?: string;
  cliente_id: number;
  /** RF-21: orden donde se pidió el equipo extra (proforma adicional). */
  orden_original_id?: number;
  fecha_emision?: string;
  representante?: string;
  direccion?: string;
  ruc?: string;
  telefono?: string;
  fax?: string;
  email?: string;
  iva_porcentaje?: number;
  observaciones?: string;
  firma_servicio_cliente?: string;
  firma_jefe_sec?: string;
  items: ProformaItemDto[];
}
