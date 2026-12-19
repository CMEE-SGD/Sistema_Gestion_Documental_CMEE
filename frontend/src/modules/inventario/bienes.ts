// Tipos, etiquetas y documento de los bienes en préstamo.
import { PersonaActa, RolFirmaActa, PASOS_ACTA } from './actas';
import { generarDocumentoActa } from './actaEntregaPdf';

export type EstadoBien = 'EN_BODEGA' | 'RESERVADO' | 'PRESTADO' | 'EN_REVISION' | 'RETENIDO' | 'DE_BAJA';
export type EstadoPrestamo =
  | 'PENDIENTE_AUTORIZACION' | 'PENDIENTE_ENTREGA' | 'PENDIENTE_RECEPCION'
  | 'PRESTADO' | 'EN_REVISION' | 'RETENIDO' | 'CERRADO' | 'ANULADO';
export type Dictamen = 'BUENAS_CONDICIONES' | 'CON_NOVEDADES' | 'DANADO' | 'INCOMPLETO';

export interface Bien {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string;
  marca: string;
  modelo: string;
  numero_serie: string;
  ubicacion: string;
  estado: EstadoBien;
  prestamos?: {
    id: number;
    codigo: string;
    estado: EstadoPrestamo;
    destino?: string;
    createdAt?: string;
    fecha_entrega?: string | null;
    fecha_cierre?: string | null;
    recibe: PersonaActa;
  }[];
}

export interface Informe {
  id: number;
  dictamen: Dictamen;
  estado_fisico: string;
  funcionamiento: string;
  accesorios_completos: boolean;
  serie_coincide: boolean;
  observaciones: string;
  titular_certificado: string;
  titular_coincide: boolean;
  resolucion: 'PENDIENTE' | 'ACEPTADO' | 'RECHAZADO';
  comentario: string | null;
  resuelto_en: string | null;
  createdAt: string;
  tecnico: PersonaActa;
  resuelto_por: PersonaActa | null;
}

export interface Prestamo {
  id: number;
  codigo: string;
  codigo_verificacion: string;
  estado: EstadoPrestamo;
  destino: string;
  condicion_entrega: string;
  autoriza_id: number;
  entrega_id: number;
  recibe_id: number;
  tecnico_id: number | null;
  autoriza: PersonaActa;
  entrega: PersonaActa;
  recibe: PersonaActa;
  tecnico: PersonaActa | null;
  fecha_entrega: string | null;
  fecha_devolucion: string | null;
  observacion_devolucion: string | null;
  fecha_cierre: string | null;
  motivo_cierre: string | null;
  createdAt: string;
  bien: Bien;
  firmas: { rol: RolFirmaActa; persona_id: number; titular_certificado: string; titular_coincide: boolean; por_enlace: boolean; firmado_en: string }[];
  informes: Informe[];
}

export const ESTADO_BIEN: Record<EstadoBien, { texto: string; estilo: string }> = {
  EN_BODEGA: { texto: 'En bodega', estilo: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  RESERVADO: { texto: 'Reservado', estilo: 'bg-amber-100 text-amber-800 border-amber-300' },
  PRESTADO: { texto: 'Prestado', estilo: 'bg-blue-100 text-blue-800 border-blue-300' },
  EN_REVISION: { texto: 'En revisión', estilo: 'bg-indigo-100 text-indigo-800 border-indigo-300' },
  RETENIDO: { texto: 'Retenido', estilo: 'bg-red-100 text-red-700 border-red-300' },
  DE_BAJA: { texto: 'De baja', estilo: 'bg-slate-100 text-slate-500 border-slate-300' },
};

export const ESTADO_PRESTAMO: Record<EstadoPrestamo, { texto: string; estilo: string }> = {
  PENDIENTE_AUTORIZACION: { texto: 'Pendiente de autorización', estilo: ESTADO_BIEN.RESERVADO.estilo },
  PENDIENTE_ENTREGA: { texto: 'Pendiente de entrega', estilo: ESTADO_BIEN.RESERVADO.estilo },
  PENDIENTE_RECEPCION: { texto: 'Pendiente de recepción', estilo: ESTADO_BIEN.RESERVADO.estilo },
  PRESTADO: { texto: 'Prestado', estilo: ESTADO_BIEN.PRESTADO.estilo },
  EN_REVISION: { texto: 'En revisión', estilo: ESTADO_BIEN.EN_REVISION.estilo },
  RETENIDO: { texto: 'Retenido con novedad', estilo: ESTADO_BIEN.RETENIDO.estilo },
  CERRADO: { texto: 'Cerrado', estilo: ESTADO_BIEN.EN_BODEGA.estilo },
  ANULADO: { texto: 'Anulado', estilo: ESTADO_BIEN.DE_BAJA.estilo },
};

export const DICTAMEN_LABEL: Record<Dictamen, string> = {
  BUENAS_CONDICIONES: 'En buenas condiciones',
  CON_NOVEDADES: 'Con novedades',
  DANADO: 'Dañado',
  INCOMPLETO: 'Incompleto',
};

/** Qué se espera de `personaId` en este préstamo (null si nada). */
export const tareaPendiente = (p: Prestamo, personaId: number | null, puedeResolver: boolean): string | null => {
  const paso = PASOS_ACTA.find((x) => x.estado === p.estado);
  if (paso) return p[paso.campo].id === personaId ? 'Le toca firmar' : null;
  if (p.estado !== 'EN_REVISION') return null;
  const pendiente = p.informes.some((i) => i.resolucion === 'PENDIENTE');
  if (!pendiente) return p.tecnico_id === personaId ? 'Suba su informe' : null;
  return puedeResolver && p.tecnico_id !== personaId && p.recibe_id !== personaId ? 'Revise el informe' : null;
};

export const OBSERVACION_PRESTAMO =
  'El bien se entrega en las condiciones registradas en la presente acta. Quien lo recibe queda como su custodio y se compromete a usarlo únicamente para fines institucionales, conservarlo y devolverlo en buenas condiciones, completo y con sus accesorios, cuando se le requiera, salvo el desgaste normal por el uso. Deberá informar por escrito de inmediato cualquier novedad, daño o pérdida. La devolución se aceptará únicamente con el informe técnico que certifique su estado. En caso de daño o pérdida atribuible a mal uso o negligencia, se procederá conforme a la normativa vigente.';

export const generarActaPrestamoPdf = (p: Prestamo) =>
  generarDocumentoActa({
    titulo: 'ACTA DE ENTREGA-RECEPCIÓN DE BIENES EN CUSTODIA',
    codigo: p.codigo,
    campos: [
      ['Fecha de emisión:', p.createdAt.slice(0, 10)],
      ['Destino:', p.destino],
      ['Plazo:', 'Indefinido, hasta su devolución'],
    ],
    introduccion: 'Se entrega en calidad de préstamo el siguiente bien:',
    columnas: [
      { titulo: 'Código', ancho: 80 },
      { titulo: 'Bien', ancho: 175 },
      { titulo: 'Marca', ancho: 80 },
      { titulo: 'Modelo', ancho: 80 },
      { titulo: 'N.º de serie', ancho: 100 },
    ],
    filas: [[p.bien.codigo, p.bien.nombre, p.bien.marca, p.bien.modelo, p.bien.numero_serie]],
    notas: [
      { titulo: 'Condición en que se entrega:', texto: p.condicion_entrega, destacado: true },
      { titulo: 'OBSERVACIÓN:', texto: OBSERVACION_PRESTAMO, destacado: true },
    ],
    firmantes: p,
  });
