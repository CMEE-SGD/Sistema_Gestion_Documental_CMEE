// PATCH: Componente read‑only que emula la cuadrícula densa del Excel legacy.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { X, Printer, ClipboardList, FileText, Loader2 } from 'lucide-react';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { mostrarPdf, prepararVentanaPdf } from '../../../shared/utils/notaEntregaPdf';
import ClienteDatosCard, {
  type ClienteDatos,
} from './ClienteDatosCard';
import VistaDetalleEquipo from './VistaDetalleEquipo';
import NotaEntregaModal, { useNotaEntrega } from './NotaEntregaModal';
import { urlFoto, type FotoEquipo } from './FotosEquipo';
import ProformasAdicionales from './ProformasAdicionales';
import FirmaOrdenTrabajo, { descargarPdfFirmado, useFirmasOrden } from './FirmaOrdenTrabajo';

// ---------------------------------------------------------------------------
// Tipos basados en el include del backend (recepcion-equipos.service.ts)
// ---------------------------------------------------------------------------

type ClienteResumen = ClienteDatos;

interface LaboratorioResumen {
  id: number;
  nombre: string;
  responsable_id: number | null;
}

interface TecnicoResumen {
  id: number;
  nombre: string;
  apellidos: string;
}

interface CertificadoResumen {
  id: number;
}

/** Otra fila del mismo equipo, calibrada en otro laboratorio. */
export interface EquipoEnlace {
  id: number;
  laboratorio: { id: number; nombre: string } | null;
}

/**
 * Nombres de los OTROS laboratorios en los que se calibra el mismo equipo
 * (cada laboratorio tiene su propia fila, enlazada a la principal).
 */
export function otrosLaboratorios(eq: {
  id: number;
  equipo_principal?: (EquipoEnlace & { equipos_adicionales: EquipoEnlace[] }) | null;
  equipos_adicionales?: EquipoEnlace[];
}): string[] {
  const principal = eq.equipo_principal;
  const enlaces = principal
    ? [principal, ...principal.equipos_adicionales]
    : (eq.equipos_adicionales ?? []);
  return enlaces
    .filter((e) => e.id !== eq.id)
    .map((e) => e.laboratorio?.nombre)
    .filter((n): n is string => !!n);
}

export interface EquipoResumen {
  fotos?: FotoEquipo[];
  equipo_principal?: (EquipoEnlace & { equipos_adicionales: EquipoEnlace[] }) | null;
  equipos_adicionales?: EquipoEnlace[];
  id: number;
  equipo_descripcion: string;
  marca: string | null;
  modelo: string | null;
  codigo_serie: string | null;
  codigo_cmee: string | null;
  accesorios: string | null;
  requerimientos_calibracion: string | null;
  /** Requerimiento de calibración general o específico (formato AC1.2.F1-3). */
  tipo_requerimiento?: 'GENERAL' | 'ESPECIFICO' | null;
  laboratorio_id: number;
  laboratorio: LaboratorioResumen | null;
  fecha_ingreso_laboratorio: string | null;
  fecha_calibracion?: string | null;
  fecha_proxima_calibracion?: string | null;
  estado: string;
  tecnico_id: number | null;
  tecnico: TecnicoResumen | null;
  certificados: CertificadoResumen[];
  historial_estado: {
    id: number;
    estado_anterior: string;
    estado_nuevo: string;
    accion: string;
    observaciones: string | null;
    createdAt: string;
    realizado_por_id: number;
  }[];
}

export interface OrdenTrabajoDetalle {
  id: number;
  orden_trabajo_fisica: string;
  n_proforma: string | null;
  proforma_id: number | null;
  fecha_ingreso: string;
  observaciones: string | null;
  recibe_responsable_id: number | null;
  cliente_id: number;
  cliente: ClienteResumen;
  equipos: EquipoResumen[];
  // Comprobante de pago/entrega subido por Servicio al Cliente en "Listo para
  // entrega" (la factura hereda estos datos).
  comprobante_ruta?: string | null;
  comprobante_nombre?: string | null;
  monto_comprobante?: number | string | null;
  comprobante_subido_at?: string | null;
  // Cómo paga el cliente (se fija al entregar). null = órdenes anteriores (contado).
  condicion_pago?: 'CONTADO' | 'CREDITO' | 'SIN_COSTO' | null;
  // Monto sin IVA de una orden entregada a crédito.
  monto_sin_iva?: number | string | null;
  // Datos del formato AC1.2.F1-3 (orden de trabajo impresa).
  forma_ingreso?: 'DIRECTO' | 'COURIER' | null;
  ingreso_empresa?: string | null;
  ingreso_guia?: string | null;
  tiempo_entrega_estimado?: string | null;
  firma_cliente_nombre?: string | null;
  firma_cliente_ci?: string | null;
  firma_cmee_nombre?: string | null;
  firma_cmee_ci?: string | null;
  recibe_responsable?: { id: number; nombre: string; apellidos: string; cedula_identidad: string | null } | null;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Constantes de estado con color
// ---------------------------------------------------------------------------

export const ESTADO_COLOR: Record<string, string> = {
  EN_ESPERA: 'bg-amber-100 text-amber-800 border-amber-300',
  EN_CALIBRACION: 'bg-blue-100 text-blue-800 border-blue-300',
  REVISION_OBT: 'bg-violet-100 text-violet-800 border-violet-300',
  PENDIENTE_FIRMA_TECNICO: 'bg-orange-100 text-orange-800 border-orange-300',
  REVISION_JEFE: 'bg-indigo-100 text-indigo-800 border-indigo-300',
  REVISION_DIRECTOR: 'bg-purple-100 text-purple-800 border-purple-300',
  LISTO_PARA_ENTREGA: 'bg-teal-100 text-teal-800 border-teal-300',
  FINALIZADO: 'bg-green-100 text-green-800 border-green-300',
};

export const ESTADO_LABEL: Record<string, string> = {
  EN_ESPERA: 'En espera',
  EN_CALIBRACION: 'En calibración',
  REVISION_OBT: 'Revisión OBT',
  PENDIENTE_FIRMA_TECNICO: 'Pendiente firma técnico',
  REVISION_JEFE: 'Revisión jefe',
  REVISION_DIRECTOR: 'Revisión director',
  LISTO_PARA_ENTREGA: 'Listo para entrega',
  FINALIZADO: 'Finalizado',
};

// ---------------------------------------------------------------------------
// Formateo de fecha
// ---------------------------------------------------------------------------

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleDateString('es-BO', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'UTC',
  });
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  orden: OrdenTrabajoDetalle;
  onClose: () => void;
  /** Reemplaza la tabla de equipos (p. ej. para asignar laboratorios). */
  seccionEquipos?: React.ReactNode;
  /** Se muestra al principio (p. ej. el valor de la orden, para el Director). */
  antes?: React.ReactNode;
  /** Para revisar sin intervenir: no ofrece firmar. */
  soloLectura?: boolean;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function VistaDetalleOrden({ orden, onClose, seccionEquipos, antes, soloLectura }: Props) {
  const { cliente, equipos } = orden;

  // Clic sobre un equipo dentro de la tabla → detalle de su calibración.
  const [detalleEquipoId, setDetalleEquipoId] = useState<number | null>(null);

  // Nota de entrega (formato AC1.2.F2-1): si la orden ya la tiene, se puede
  // consultar e imprimir desde aquí.
  const { data: notaInfo } = useNotaEntrega(orden.id, true);
  const [notaAbierta, setNotaAbierta] = useState(false);

  // PDF de la orden de trabajo (formato AC1.2.F1-3). La pestaña se abre en el
  // mismo clic; el PDF se arma después y se muestra en ella.
  const { alert } = useAlert();
  const [generandoOt, setGenerandoOt] = useState(false);
  const { data: firmas } = useFirmasOrden(orden.id);
  const imprimirOrdenTrabajo = async () => {
    const ventana = prepararVentanaPdf();
    setGenerandoOt(true);
    try {
      const { datosOrdenTrabajoPdf, generarOrdenTrabajoPdf } = await import(
        '../../../shared/utils/ordenTrabajoPdf'
      );
      const bytes = firmas?.firmas.length
        ? await descargarPdfFirmado(orden.id)
        : await generarOrdenTrabajoPdf(datosOrdenTrabajoPdf(orden));
      mostrarPdf(bytes, `orden-de-trabajo-${orden.orden_trabajo_fisica}.pdf`, ventana);
    } catch {
      ventana?.close();
      await alert({ message: 'No se pudo generar el PDF de la orden de trabajo.' });
    } finally {
      setGenerandoOt(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 py-4">
      {/* PATCH: mismo ancho del modal de edición */}
      <div className="bg-white text-foreground border border-border rounded-xl shadow-lg w-[95vw] max-w-[1800px] relative mx-4 flex flex-col">
        {/* ============================================================== */}
        {/* HEADER DEL MODAL */}
        {/* ============================================================== */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0 bg-muted/30">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">
              Orden de Trabajo N° <span className="text-red-600">{orden.orden_trabajo_fisica}</span>
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {notaInfo?.nota && (
              <button
                type="button"
                onClick={() => setNotaAbierta(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent"
              >
                <ClipboardList className="h-4 w-4" />
                Nota de entrega
              </button>
            )}
            <button
              type="button"
              onClick={imprimirOrdenTrabajo}
              disabled={generandoOt}
              title="Orden de trabajo en el formato AC1.2.F1-3, para imprimir y firmar"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent disabled:opacity-60"
            >
              {generandoOt ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
              Orden de trabajo (PDF)
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent"
            >
              <Printer className="h-4 w-4" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* ============================================================== */}
        {/* CONTENIDO */}
        {/* ============================================================== */}
        <div className="flex-1 overflow-auto p-6 space-y-6">
          {antes}
          <FirmaOrdenTrabajo orden={orden} soloLectura={soloLectura} />
          <ProformasAdicionales ordenId={orden.id} soloLectura={soloLectura} />
          {/* ---------------------------------------------------------- */}
          {/* CABECERA — Compact summary grid */}
          {/* ---------------------------------------------------------- */}
          {/* PATCH: fondo gris claro tipo "header info" de Excel */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-5">
            <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-slate-500">
              Datos Generales
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3 text-sm">
              <div>
                <span className="block text-xs font-medium text-slate-400 uppercase tracking-wide">
                  N° Orden Física
                </span>
                <span className="text-base font-bold text-red-600">
                  {orden.orden_trabajo_fisica}
                </span>
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-400 uppercase tracking-wide">
                  N° Proforma
                </span>
                {orden.proforma_id ? (
                  <Link
                    to={`/administrativo/proformas?proforma=${orden.proforma_id}`}
                    title="Ver detalle de la proforma"
                    className="text-base font-semibold text-primary hover:underline"
                  >
                    {orden.n_proforma || '—'}
                  </Link>
                ) : (
                  <span className="text-base font-semibold">
                    {orden.n_proforma || '—'}
                  </span>
                )}
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-400 uppercase tracking-wide">
                  Cliente / Unidad
                </span>
                <span className="text-base font-semibold">
                  {cliente?.nombre || '—'}
                </span>
                {cliente?.tipo && (
                  <span className="ml-2 text-xs text-muted-foreground">
                    ({cliente.tipo})
                  </span>
                )}
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-400 uppercase tracking-wide">
                  Fecha de Ingreso
                </span>
                <span className="text-base font-semibold">
                  {formatDate(orden.fecha_ingreso)}
                </span>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3 text-sm">
              {(
                [
                  ['Forma de ingreso', orden.forma_ingreso === 'COURIER' ? 'Courier' : orden.forma_ingreso === 'DIRECTO' ? 'Directo' : null],
                  ['Empresa / guía', [orden.ingreso_empresa, orden.ingreso_guia].filter(Boolean).join(' · ')],
                  ['Tiempo de entrega estimado', orden.tiempo_entrega_estimado],
                  ['Recibido por', orden.recibe_responsable ? `${orden.recibe_responsable.nombre} ${orden.recibe_responsable.apellidos}` : null],
                ] as const
              ).map(([etiqueta, valor]) =>
                valor ? (
                  <div key={etiqueta}>
                    <span className="block text-xs font-medium text-slate-400 uppercase tracking-wide">{etiqueta}</span>
                    <span className="font-semibold">{valor}</span>
                  </div>
                ) : null,
              )}
            </div>
            {orden.observaciones?.trim() && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <span className="block text-xs font-medium text-slate-400 uppercase tracking-wide">
                  Observaciones
                </span>
                <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                  {orden.observaciones}
                </p>
              </div>
            )}
          </div>

          {/* ---------------------------------------------------------- */}
          {/* CLIENTE — todos los datos del cliente / unidad solicitante */}
          {/* ---------------------------------------------------------- */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-5">
            <ClienteDatosCard cliente={cliente} />
          </div>

          {/* ---------------------------------------------------------- */}
          {/* DETALLE — Excel‑style dense grid */}
          {/* ---------------------------------------------------------- */}
          {/* PATCH: tabla con border-collapse, border-slate-300, padding ajustado */}
          {seccionEquipos ?? (
          <div>
            <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">
              Equipos Recibidos ({equipos.length})
            </h3>
            <div className="overflow-x-auto rounded-lg border border-slate-300">
              <table className="w-full border-collapse text-sm">
                <thead>
                  {/* PATCH: cabecera estilo Excel (fondo oscuro, texto blanco) */}
                  <tr className="bg-slate-700 text-white">
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">#</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Código CMEE</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Descripción</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Fotos</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Marca</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Modelo</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Serie</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Accesorios</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Req. Calibración</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Laboratorio</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">F. Ingreso Lab</th>
                    <th className="px-2 py-1.5 text-left font-semibold border-r border-slate-500">Estado</th>
                    <th className="px-2 py-1.5 text-left font-semibold">Técnico</th>
                  </tr>
                </thead>
                <tbody>
                  {equipos.map((eq, i) => (
                    <tr
                      key={eq.id}
                      className="border-b border-slate-200 even:bg-slate-50 hover:bg-slate-100"
                    >
                      <td className="px-2 py-1 border-r border-slate-200 text-muted-foreground text-xs align-top">
                        {i + 1}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 font-mono text-xs align-top">
                        {eq.codigo_cmee || '—'}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top font-medium">
                      <button
                        type="button"
                        onClick={() => setDetalleEquipoId(eq.id)}
                        title="Ver detalles de la calibración"
                        className="text-left font-medium text-foreground transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:underline"
                      >
                        {eq.equipo_descripcion}
                      </button>
                      {otrosLaboratorios(eq).length > 0 && (
                        <span className="mt-0.5 block text-[11px] font-medium text-sky-700">
                          También en: {otrosLaboratorios(eq).join(', ')}
                        </span>
                      )}
                    </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top">
                        <div className="flex flex-wrap gap-1">
                          {eq.fotos?.length
                            ? eq.fotos.map((f) => (
                                <a key={f.id} href={urlFoto(f)} target="_blank" rel="noreferrer" title={f.nombre_original}>
                                  <img src={urlFoto(f)} alt={f.nombre_original} className="h-9 w-9 rounded border border-slate-300 object-cover" />
                                </a>
                              ))
                            : '—'}
                        </div>
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top">
                        {eq.marca || '—'}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top">
                        {eq.modelo || '—'}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top font-mono text-xs">
                        {eq.codigo_serie || '—'}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top">
                        {eq.accesorios || '—'}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top">
                        {eq.requerimientos_calibracion || '—'}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top">
                        {eq.laboratorio?.nombre || 'Por asignar'}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top text-xs whitespace-nowrap">
                        {formatDate(eq.fecha_ingreso_laboratorio)}
                      </td>
                      <td className="px-2 py-1 border-r border-slate-200 align-top">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 text-xs font-medium ${
                            ESTADO_COLOR[eq.estado] || 'bg-gray-100 text-gray-700 border-gray-300'
                          }`}
                        >
                          {ESTADO_LABEL[eq.estado] || eq.estado}
                        </span>
                      </td>
                      <td className="px-2 py-1 align-top text-xs">
                        {eq.tecnico
                          ? `${eq.tecnico.nombre} ${eq.tecnico.apellidos}`
                          : '—'}
                      </td>
                    </tr>
                  ))}

                  {equipos.length === 0 && (
                    <tr>
                      <td
                        colSpan={13}
                        className="px-2 py-4 text-center text-muted-foreground"
                      >
                        No hay equipos registrados en esta orden.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      </div>

      {detalleEquipoId !== null && (
        <VistaDetalleEquipo
          orden={orden}
          equipoId={detalleEquipoId}
          onClose={() => setDetalleEquipoId(null)}
        />
      )}

      <NotaEntregaModal
        isOpen={notaAbierta}
        onClose={() => setNotaAbierta(false)}
        ordenId={orden.id}
        ordenFisica={orden.orden_trabajo_fisica}
        soloLectura={soloLectura}
      />
    </div>
  );
}
