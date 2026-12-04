// Tipos y etiquetas de las actas de entrega-recepción del inventario.

export type EstadoActa =
  | 'PENDIENTE_AUTORIZACION'
  | 'PENDIENTE_ENTREGA'
  | 'PENDIENTE_RECEPCION'
  | 'ENTREGADA'
  | 'ANULADA';

export type RolFirmaActa = 'AUTORIZA' | 'ENTREGA' | 'RECIBE';

export interface PersonaActa {
  id: number;
  grado: string | null;
  nombre: string;
  apellidos: string;
  cedula_identidad: string | null;
}

/** Persona elegible en un acta; sin acceso al módulo firma con un enlace. */
export interface Firmante extends PersonaActa {
  tiene_acceso: boolean;
}

/** Texto de la persona en las listas de selección. */
export const opcionFirmante = (p: Firmante) =>
  `${p.apellidos} ${p.nombre}${p.grado ? ` (${p.grado})` : ''}` +
  (p.tiene_acceso ? '' : p.cedula_identidad ? ' — firma con enlace' : ' — sin cédula registrada');

export const puedeSerElegido = (p: Firmante) => p.tiene_acceso || !!p.cedula_identidad;

export interface Acta {
  id: number;
  codigo: string;
  codigo_verificacion: string;
  estado: EstadoActa;
  motivo: string;
  destino: string;
  autoriza_id: number;
  entrega_id: number;
  recibe_id: number;
  autoriza: PersonaActa;
  entrega: PersonaActa;
  recibe: PersonaActa;
  creada_por: PersonaActa | null;
  fecha_entrega: string | null;
  anulada_motivo: string | null;
  anulada_en: string | null;
  createdAt: string;
  detalles: {
    id: number;
    cantidad: string;
    producto: { id: number; codigo: string; nombre: string; unidad: string; stock_actual: string };
  }[];
  firmas: {
    rol: RolFirmaActa;
    persona_id: number;
    titular_certificado: string;
    emisor: string;
    numero_serie: string;
    titular_coincide: boolean;
    por_enlace: boolean;
    firmado_en: string;
  }[];
}

export const ESTADO_ACTA_LABEL: Record<EstadoActa, string> = {
  PENDIENTE_AUTORIZACION: 'Pendiente de autorización',
  PENDIENTE_ENTREGA: 'Pendiente de entrega',
  PENDIENTE_RECEPCION: 'Pendiente de recepción',
  ENTREGADA: 'Entregada',
  ANULADA: 'Anulada',
};

export const ESTADO_ACTA_STYLE: Record<EstadoActa, string> = {
  PENDIENTE_AUTORIZACION: 'bg-amber-100 text-amber-800 border-amber-300',
  PENDIENTE_ENTREGA: 'bg-blue-100 text-blue-800 border-blue-300',
  PENDIENTE_RECEPCION: 'bg-indigo-100 text-indigo-800 border-indigo-300',
  ENTREGADA: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  ANULADA: 'bg-slate-100 text-slate-500 border-slate-300',
};

/** Pasos de firma en su orden obligatorio. */
export const PASOS_ACTA: { rol: RolFirmaActa; titulo: string; campo: 'autoriza' | 'entrega' | 'recibe'; estado: EstadoActa }[] = [
  { rol: 'AUTORIZA', titulo: 'Autoriza', campo: 'autoriza', estado: 'PENDIENTE_AUTORIZACION' },
  { rol: 'ENTREGA', titulo: 'Entrega', campo: 'entrega', estado: 'PENDIENTE_ENTREGA' },
  { rol: 'RECIBE', titulo: 'Recibe', campo: 'recibe', estado: 'PENDIENTE_RECEPCION' },
];

export const nombreCompleto = (p?: PersonaActa | null): string =>
  p ? [p.grado, p.nombre, p.apellidos].filter(Boolean).join(' ') : '—';

/** Dirección que codifica el QR del sello de firma. */
export const urlVerificacionActa = (codigoVerificacion: string) =>
  `${window.location.origin}/verificar-acta/${codigoVerificacion}`;

/** Paso que le toca firmar a la persona en este momento, si le toca alguno. */
export const pasoPendienteDe = (acta: Acta, personaId: number | null) =>
  PASOS_ACTA.find((p) => p.estado === acta.estado && acta[p.campo].id === personaId) ?? null;

export const personaActualId = (): number | null => {
  try {
    return JSON.parse(localStorage.getItem('usuario') || '{}').persona_id ?? null;
  } catch {
    return null;
  }
};
