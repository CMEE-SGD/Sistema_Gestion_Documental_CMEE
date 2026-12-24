// RF-01: los equipos de la orden salen de los ítems de su proforma.
import api from '../../../core/api/axios';

export interface ItemPendiente {
  orden: number;
  cantidad: number;
  pendiente: number;
  descripcion: string;
  marca: string | null;
  modelo: string | null;
  rango: string | null;
  puntos_calibracion: string | null;
  puntos_por_defecto: boolean;
}

export interface PendientesProforma {
  numero: string;
  tiene_detalle: boolean;
  items: ItemPendiente[];
}

export const pedirPendientes = async (proformaId: number) =>
  (await api.get<PendientesProforma>(`/recepcion-equipos/proforma/${proformaId}/pendientes`)).data;

/** Datos con los que nace la fila de un equipo cotizado. */
export function datosDeItem(i: ItemPendiente) {
  const puntos = i.puntos_por_defecto
    ? 'Puntos por defecto'
    : i.puntos_calibracion && `Puntos: ${i.puntos_calibracion}`;
  return {
    proforma_item: i.orden,
    equipo_descripcion: i.descripcion.slice(0, 200),
    marca: i.marca ?? '',
    modelo: i.modelo ?? '',
    requerimientos_calibracion: [i.rango && `Rango: ${i.rango}`, puntos].filter(Boolean).join('. '),
    tipo_requerimiento: i.puntos_por_defecto ? 'GENERAL' : i.puntos_calibracion ? 'ESPECIFICO' : '',
  };
}
