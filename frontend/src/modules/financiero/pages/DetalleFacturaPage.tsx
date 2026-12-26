// Detalle de factura — página completa dentro del módulo financiero
// (/financiero/facturas/:id), abierta en "ventana nueva" desde el listado de
// facturación. Se presenta como una FACTURA FÍSICA (documento) para facilitar
// la lectura; debajo quedan las acciones operativas del sistema: cobros
// (pagos + compensación), nota de entrega y cambio de estado.

import { fechaHoy } from '../../../shared/utils/fechaHoy';
import BotonEnviarCorreo from '../../../shared/components/molecules/BotonEnviarCorreo';
import { type ReactNode, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  Calculator,
  CheckCircle2,
  Clock4,
  FileDown,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  ShieldQuestion,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import {
  esUsuarioAdministrador,
  getPuesto,
  tienePermiso,
} from '../../../shared/utils/auth';
import { useConfiguracionGeneral } from '../../../shared/hooks/useConfiguracionGeneral';
import { buildFileUrl } from '../../../shared/utils/backendUrl';
import {
  badgeClass,
  ESTADO_FACTURA_LABEL,
  ESTADO_FACTURA_STYLE,
  fmtFecha,
  fmtMoneda,
  inputCls,
  labelCls,
  METODO_PAGO_LABEL,
} from './financieroUtils';
import { type FacturaResumen } from './FacturasPage';

import CampoFecha from '../../../shared/components/atoms/CampoFecha';
// ---------------------------------------------------------------------------
// Tipos del detalle
// ---------------------------------------------------------------------------

interface EquipoRef {
  id: number;
  equipo_descripcion: string;
  codigo_serie: string | null;
}

interface DetalleItem {
  id: number;
  concepto: string;
  cantidad: number;
  precio_unitario: number;
  valor_total: number;
  equipo_recepcion: EquipoRef | null;
}

interface PersonaResumen {
  id: number;
  nombre: string;
  apellidos: string;
}

interface PagoDetalle {
  id: number;
  monto: number;
  fecha: string;
  metodo: string;
  referencia: string | null;
  observaciones: string | null;
  ruta_comprobante: string | null;
  registrado_por: PersonaResumen | null;
  compensacion: { id: number } | null;
}

interface NotaEntregaDetalle {
  id: number;
  numero: string;
  fecha: string;
  recibido_por: string | null;
  fecha_entrega: string | null;
  observaciones: string | null;
  archivo_ruta: string | null;
  archivo_nombre: string | null;
  entregado_por: PersonaResumen | null;
}

interface CompensacionDetalle {
  id: number;
  descripcion_equipo: string | null;
  autorizacion_previa: boolean;
  ruta_factura_compra: string | null;
  ruta_acta: string | null;
  descuento_autorizado: number | null;
  observaciones: string | null;
}

interface SolicitudCompensacionDetalle {
  id: number;
  estado: 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';
  observaciones: string | null;
  resuelto_at: string | null;
  createdAt: string;
  solicitado_por: PersonaResumen | null;
  resuelto_por: PersonaResumen | null;
}

/** Orden de trabajo de la que salió la factura, con su proforma y equipos. */
interface OrdenOrigen {
  id: number;
  orden_trabajo_fisica: string;
  n_proforma: string | null;
  cliente: { id: number; nombre: string };
  equipos: (EquipoRef & { marca: string | null; modelo: string | null })[];
}

interface FacturaDetalle extends FacturaResumen {
  orden_trabajo?: OrdenOrigen | null;
  /** RF-21: otras órdenes cobradas en esta factura, con su parte del total. */
  ordenes_extra?: { monto: number | string; orden: Omit<OrdenOrigen, 'cliente'> }[];
  detalle: DetalleItem[];
  pagos: PagoDetalle[];
  notas_entrega: NotaEntregaDetalle[];
  compensaciones: CompensacionDetalle[];
  solicitud_compensacion: SolicitudCompensacionDetalle | null;
}

// Detalle de una retención del comprobante (codigo 2 = IVA, 1 = RENTA).
type RetencionDetalle = NonNullable<FacturaResumen['retenciones']>[number];

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

export default function DetalleFacturaPage() {
  const { id } = useParams<{ id: string }>();
  const facturaId = Number(id);
  const navigate = useNavigate();
  const { toast } = useToast();
  const { alert, pedirMotivo } = useAlert();
  const queryClient = useQueryClient();
  const esAdmin = esUsuarioAdministrador();
  const esDirector = esAdmin || getPuesto().toLowerCase().includes('director');
  const { nombreInstitucion } = useConfiguracionGeneral();
  // Los cobros siguen el esquema del módulo: 4 = crear/editar, 5 = eliminar.
  const puedeEditarCobros = esAdmin || tienePermiso('Gestion Financiera', 4);
  const puedeEliminarCobros = esAdmin || tienePermiso('Gestion Financiera', 5);
  const [formCobro, setFormCobro] = useState<'pago' | null>(null);
  const [pagoEditandoId, setPagoEditandoId] = useState<number | null>(null);
  const [editandoComprobante, setEditandoComprobante] = useState(false);
  const [modalAutorizacion, setModalAutorizacion] = useState(false);

  const { data: factura, isLoading } = useQuery<FacturaDetalle>({
    queryKey: ['factura', facturaId],
    queryFn: async () => {
      const res = await api.get(`/facturacion/facturas/${facturaId}`);
      return res.data;
    },
    enabled: facturaId > 0,
  });

  const refrescar = () => {
    queryClient.invalidateQueries({ queryKey: ['factura', facturaId] });
    queryClient.invalidateQueries({ queryKey: ['facturas'] });
    queryClient.invalidateQueries({ queryKey: ['cartera'] });
  };

  const solicitarAutorizacion = useMutation({
    mutationFn: async () => {
      const res = await api.post(
        `/facturacion/facturas/${facturaId}/compensacion/solicitar`,
      );
      return res.data;
    },
    onSuccess: () => {
      toast({
        message:
          'Solicitud enviada al Director. Se notificará para su aprobación.',
      });
      setModalAutorizacion(false);
      refrescar();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      setModalAutorizacion(false);
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo enviar la solicitud de autorización.',
      });
    },
  });

  const resolverAutorizacion = useMutation({
    mutationFn: async (estado: 'APROBADA' | 'RECHAZADA') => {
      const res = await api.post(
        `/facturacion/facturas/${facturaId}/compensacion/autorizar`,
        { estado },
      );
      return res.data;
    },
    onSuccess: (_, estado) => {
      toast({
        message:
          estado === 'APROBADA'
            ? 'Compensación autorizada. El formulario ya está habilitado.'
            : 'Solicitud de compensación rechazada.',
      });
      refrescar();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo registrar la resolución de la solicitud.',
      });
    },
  });

  const cambiarEstado = useMutation({
    mutationFn: async ({
      estado,
      motivo,
    }: {
      estado: string;
      motivo: string;
    }) => {
      const res = await api.patch(
        `/facturacion/facturas/${facturaId}`,
        { estado },
        { motivo },
      );
      return res.data;
    },
    onSuccess: () => {
      toast({ message: 'Estado de la factura actualizado.' });
      refrescar();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo actualizar el estado de la factura.',
      });
    },
  });

  // Cambiar el estado a mano (p. ej. Anulada) exige motivo: queda en la bitácora.
  const handleCambiarEstado = async (estado: string) => {
    const motivo = await pedirMotivo({
      title: 'Cambiar estado de la factura',
      message: `Va a cambiar el estado de la factura a "${estado}".`,
      confirmLabel: 'Cambiar',
    });
    if (!motivo) return;
    cambiarEstado.mutate({ estado, motivo });
  };

  const eliminarPago = useMutation({
    mutationFn: async ({
      pago,
      motivo,
    }: {
      pago: PagoDetalle;
      motivo: string;
    }) => {
      const res = await api.delete(
        `/facturacion/facturas/${facturaId}/pagos/${pago.id}`,
        { motivo },
      );
      return res.data;
    },
    onSuccess: () => {
      toast({ message: 'Pago eliminado correctamente.' });
      setPagoEditandoId(null);
      refrescar();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message || 'No se pudo eliminar el pago.',
      });
    },
  });

  const confirmarEliminarPago = async (pago: PagoDetalle) => {
    const motivo = await pedirMotivo({
      title: 'Eliminar pago',
      message: pago.compensacion
        ? `¿Eliminar el pago de ${fmtMoneda(pago.monto)}? Proviene de una compensación (entrega de equipos) y se eliminará también esa compensación.`
        : `¿Eliminar el pago de ${fmtMoneda(pago.monto)} del ${fmtFecha(pago.fecha)}?`,
      confirmLabel: 'Eliminar',
    });
    if (!motivo) return;
    eliminarPago.mutate({ pago, motivo });
  };

  if (!(facturaId > 0)) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('/financiero/facturas')}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" /> Volver a facturación
        </button>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Identificador de factura no válido.
        </div>
      </div>
    );
  }

  if (isLoading || !factura) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando factura…
      </div>
    );
  }

  const rucEmisor = factura.info_adicional?.['RUC Proveedor'] || '—';

  return (
    <div className="space-y-4">
      {/* Barra superior: navegación y acciones */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/financiero/facturas')}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" /> Volver
          </button>
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold">
              Factura {factura.numero}
              <span className={badgeClass(ESTADO_FACTURA_STYLE[factura.estado])}>
                {ESTADO_FACTURA_LABEL[factura.estado] || factura.estado}
              </span>
              {factura.estado_cartera === 'VENCIDA' && (
                <span className={badgeClass('border-red-300 bg-red-100 text-red-700')}>
                  {factura.dias_vencida} día(s) vencida
                </span>
              )}
            </h1>
            <p className="text-sm text-muted-foreground">
              Vista previa de la factura como documento.
            </p>
          </div>
        </div>
        {factura.ruta_xml && (
          <a
            href={buildFileUrl(factura.ruta_xml) ?? ''}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-100"
          >
            <FileDown className="h-3.5 w-3.5" /> Ver XML
          </a>
        )}
        {factura.ruta_xml && factura.estado !== 'ANULADA' && (
          <BotonEnviarCorreo documento="factura" id={factura.id} />
        )}
        {false && (factura as any)?.comprobante_ruta && (
          <a
            href={buildFileUrl((factura as any).comprobante_ruta) ?? ''}
            target="_blank"
            rel="noreferrer"
            title="Registro de pago registrado"
            className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-sm font-medium text-sky-800 hover:bg-sky-100"
          >
            <FileDown className="h-3.5 w-3.5" /> Ver comprobante de pago
            {(factura as any)?.monto_comprobante != null
              ? ` (${fmtMoneda((factura as any).monto_comprobante)})`
              : ''}
          </a>
        )}
      </div>

      {/* ============ DOCUMENTO: FACTURA FÍSICA ============ */}
      <div className="overflow-x-auto">
        <div className="mx-auto max-w-4xl rounded-xl border border-slate-300 bg-white p-6 shadow-sm">
          {/* Cabecera del documento: emisor + número */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-800 pb-4">
            <div>
              <p className="text-lg font-bold uppercase leading-tight text-slate-900">
                {nombreInstitucion}
              </p>
              <p className="mt-1 text-sm text-slate-600">
                RUC: <span className="font-medium">{rucEmisor}</span>
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-extrabold tracking-widest text-red-700">
                FACTURA
              </p>
              <p className="mt-1 text-sm font-semibold">Nº {factura.numero}</p>
              {factura.ambiente && (
                <p className="text-xs text-slate-500">
                  Ambiente: {factura.ambiente}
                </p>
              )}
            </div>
          </div>

          {/* Fechas y estado del documento */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-slate-200 py-4 text-sm sm:grid-cols-4">
            <FieldDoc label="Fecha de emisión" valor={fmtFecha(factura.fecha_emision)} />
            <FieldDoc label="Fecha de vencimiento" valor={fmtFecha(factura.fecha_vencimiento)} />
            <FieldDoc label="Plazo" valor={`${factura.plazo_dias} días`} />
            <FieldDoc
              label="Estado"
              valor={ESTADO_FACTURA_LABEL[factura.estado] || factura.estado}
            />
          </div>

          {/* Cliente */}
          <div className="border-b border-slate-200 py-4 text-sm">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
              Cliente / Comprador
            </p>
            <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-3">
              <FieldDoc
                label="Razón social"
                valor={
                  factura.razon_social_cliente ||
                  factura.cliente?.nombre ||
                  '—'
                }
              />
              <FieldDoc label="RUC / Cédula" valor={factura.ruc_cliente || '—'} />
              <FieldDoc
                label="Cliente interno"
                valor={factura.cliente?.nombre || '—'}
              />
              {factura.orden_trabajo && (
                <>
                  <FieldDoc
                    label="Orden de trabajo"
                    valor={factura.orden_trabajo.orden_trabajo_fisica}
                  />
                  <FieldDoc label="Proforma" valor={factura.orden_trabajo.n_proforma || '—'} />
                  {factura.ordenes_extra?.map((e) => (
                    <FieldDoc
                      key={e.orden.id}
                      label="También cobra"
                      valor={`OT ${e.orden.orden_trabajo_fisica} · Proforma ${e.orden.n_proforma || '—'} · USD ${Number(e.monto).toFixed(2)}`}
                    />
                  ))}
                  {factura.orden_trabajo.cliente.id !== factura.cliente?.id && (
                    <FieldDoc
                      label="Cliente de la orden"
                      valor={factura.orden_trabajo.cliente.nombre}
                    />
                  )}
                </>
              )}
            </div>
          </div>

          {factura.orden_trabajo && (
            <div className="pt-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {factura.ordenes_extra?.length ? 'Equipos de las órdenes' : 'Equipos de la orden'}
              </p>
              <ul className="mt-1 list-disc pl-5 text-sm text-slate-800">
                {[
                  ...factura.orden_trabajo.equipos,
                  ...(factura.ordenes_extra ?? []).flatMap((x) => x.orden.equipos),
                ].map((e) => (
                  <li key={e.id}>
                    {[
                      e.equipo_descripcion,
                      e.marca,
                      e.modelo,
                      e.codigo_serie && `Serie ${e.codigo_serie}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Detalle de ítems */}
          <div className="py-4">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-slate-800 text-left text-xs uppercase tracking-wide text-slate-600">
                  <th className="py-1.5 pr-2 text-right font-bold">Cant.</th>
                  <th className="px-2 py-1.5 font-bold">Descripción</th>
                  <th className="px-2 py-1.5 text-right font-bold">
                    P. Unitario
                  </th>
                  <th className="py-1.5 pl-2 text-right font-bold">Total</th>
                </tr>
              </thead>
              <tbody>
                {factura.detalle.map((d) => (
                  <tr key={d.id} className="border-b border-slate-200 align-top">
                    <td className="py-2 pr-2 text-right">{d.cantidad}</td>
                    <td className="px-2 py-2">
                      {d.concepto}
                      {d.equipo_recepcion && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          (equipo: {d.equipo_recepcion.equipo_descripcion})
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right">
                      {fmtMoneda(d.precio_unitario)}
                    </td>
                    <td className="py-2 pl-2 text-right font-semibold">
                      {fmtMoneda(d.valor_total)}
                    </td>
                  </tr>
                ))}
                {factura.detalle.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-4 text-center text-muted-foreground"
                    >
                      Sin ítems registrados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Totales */}
          <div className="flex justify-end border-t-2 border-slate-800 pt-4">
            <div className="w-full max-w-xs space-y-1.5 text-sm">
              <RowTotal label="Subtotal" valor={fmtMoneda(factura.subtotal)} />
              <RowTotal label="IVA" valor={fmtMoneda(factura.iva)} />
              {factura.retencion_iva > 0.005 && (
                <RowTotal
                  label={`Retención IVA${
                    factura.porcentaje_retencion_iva > 0
                      ? ` (${factura.porcentaje_retencion_iva}%)`
                      : ''
                  }`}
                  valor={`- ${fmtMoneda(factura.retencion_iva)}`}
                />
              )}
              {factura.retencion_renta > 0.005 && (
                <RowTotal
                  label={`Retención RENTA${
                    factura.porcentaje_retencion_renta > 0
                      ? ` (${factura.porcentaje_retencion_renta}%)`
                      : ''
                  }`}
                  valor={`- ${fmtMoneda(factura.retencion_renta)}`}
                />
              )}
              <div className="flex items-baseline justify-between border-t-2 border-slate-800 pt-1.5 text-base font-extrabold text-slate-900">
                <span>TOTAL</span>
                <span>{fmtMoneda(factura.total)}</span>
              </div>
              <div className="flex items-baseline justify-between border-t border-dashed border-slate-300 pt-1.5 text-emerald-700">
                <span>Pagado</span>
                <span className="font-semibold">{fmtMoneda(factura.pagado)}</span>
              </div>
              <div
                className={`flex items-baseline justify-between ${
                  factura.saldo > 0.005 ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                <span>Saldo pendiente</span>
                <span className="font-semibold">{fmtMoneda(factura.saldo)}</span>
              </div>
            </div>
          </div>

          {/* Clave de acceso y autorización SRI */}
          <div className="mt-5 grid grid-cols-1 gap-x-4 gap-y-1.5 border-t border-slate-200 pt-4 text-xs text-slate-600 sm:grid-cols-2">
            {factura.clave_acceso && (
              <p className={labelCls}>
                Clave de acceso
                <span className="mt-0.5 block break-all font-mono text-[11px] text-slate-800">
                  {factura.clave_acceso}
                </span>
              </p>
            )}
            {factura.numero_autorizacion && (
              <p className={labelCls}>
                Nº de autorización SRI
                <span className="mt-0.5 block break-all font-mono text-[11px] text-slate-800">
                  {factura.numero_autorizacion}
                </span>
              </p>
            )}
            {factura.fecha_autorizacion && (
              <p className={labelCls}>
                Fecha de autorización
                <span className="mt-0.5 block text-[11px] text-slate-800">
                  {new Date(factura.fecha_autorizacion).toLocaleString('es-EC')}
                </span>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ============ RETENCIÓN DE IVA (editable) ============ */}
      <div className="mx-auto max-w-4xl">
        <Seccion titulo="Retención de IVA">
          <PanelRetencion
            facturaId={facturaId}
            factura={factura}
            onGuardado={refrescar}
          />
        </Seccion>
      </div>

      {/* ============ GESTIÓN DEL SISTEMA ============ */}
      <div className="mx-auto max-w-4xl space-y-4">
        {/* Cobros */}
        <Seccion titulo="Cobros">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <h4 className="mb-2 text-sm font-semibold text-slate-700">
                Pagos registrados
              </h4>
              <ul className="space-y-2">
                {factura.pagos.map((p) => {
                  const esCompensacion = !!p.compensacion;
                  const enEdicion = pagoEditandoId === p.id;
                  return (
                    <li
                      key={p.id}
                      className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {fmtMoneda(p.monto)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {fmtFecha(p.fecha)} ·{' '}
                              {METODO_PAGO_LABEL[p.metodo] || p.metodo}
                            </span>
                          </div>
                          {(p.referencia || p.observaciones) && (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {p.referencia}
                              {p.referencia && p.observaciones ? ' — ' : ''}
                              {p.observaciones}
                            </p>
                          )}
                          {p.registrado_por && (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Registrado por: {p.registrado_por.nombre}{' '}
                              {p.registrado_por.apellidos}
                            </p>
                          )}
                          {p.ruta_comprobante && (
                            <a
                              href={buildFileUrl(p.ruta_comprobante) ?? ''}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sky-700 underline"
                            >
                              <FileDown className="h-3 w-3" /> Comprobante
                            </a>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {puedeEditarCobros && !esCompensacion && (
                            <button
                              type="button"
                              title={
                                enEdicion ? 'Cancelar edición' : 'Editar pago'
                              }
                              onClick={() =>
                                setPagoEditandoId(enEdicion ? null : p.id)
                              }
                              className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {puedeEliminarCobros && (
                            <button
                              type="button"
                              title="Eliminar pago"
                              onClick={() => confirmarEliminarPago(p)}
                              disabled={eliminarPago.isPending}
                              className="rounded p-1 text-red-500 hover:bg-red-100 hover:text-red-700 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      {enEdicion && (
                        <FormPago
                          facturaId={factura.id}
                          saldo={factura.saldo + Number(p.monto)}
                          pago={p}
                          onCreado={() => setPagoEditandoId(null)}
                          onCancelar={() => setPagoEditandoId(null)}
                        />
                      )}
                    </li>
                  );
                })}
                {factura.pagos.length === 0 && !(factura as any).comprobante_ruta && !(factura as any).monto_comprobante && (
                  <li className="rounded-md border border-dashed border-slate-300 px-3 py-3 text-center text-xs text-muted-foreground">
                    Sin pagos registrados todavía.
                  </li>
                )}
                {((factura as any)?.comprobante_ruta || (factura as any)?.monto_comprobante != null) && (
                  <li className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">
                            {(factura as any)?.monto_comprobante != null
                              ? fmtMoneda((factura as any).monto_comprobante)
                              : 'Pago registrado'}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            Comprobante de pago
                          </span>
                        </div>
                        {(factura as any)?.comprobante_ruta && (
                          <a
                            href={buildFileUrl((factura as any).comprobante_ruta) ?? ''}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sky-700 underline"
                          >
                            <FileDown className="h-3 w-3" /> Ver comprobante de pago
                          </a>
                        )}
                      </div>
                      {puedeEditarCobros && factura.estado !== 'ANULADA' && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            title={
                              editandoComprobante
                                ? 'Cancelar edición'
                                : 'Editar comprobante'
                            }
                            onClick={() => setEditandoComprobante((v) => !v)}
                            className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    {editandoComprobante && (
                      <FormComprobantePago
                        facturaId={factura.id}
                        montoActual={
                          (factura as any)?.monto_comprobante != null
                            ? Number((factura as any).monto_comprobante)
                            : null
                        }
                        rutaActual={(factura as any)?.comprobante_ruta ?? null}
                        onGuardado={() => {
                          setEditandoComprobante(false);
                          refrescar();
                        }}
                        onCancelar={() => setEditandoComprobante(false)}
                      />
                    )}
                  </li>
                )}
              </ul>

              {factura.estado !== 'ANULADA' && factura.saldo > 0.005 && (
                <div className="mt-3">
                  {formCobro === 'pago' ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Nuevo cobro
                        </span>
                        <button
                          type="button"
                          onClick={() => setFormCobro(null)}
                          className="text-xs font-medium text-muted-foreground underline hover:text-slate-700"
                        >
                          Cancelar
                        </button>
                      </div>
                      <FormPago
                        facturaId={factura.id}
                        saldo={factura.saldo}
                        onCreado={() => {
                          refrescar();
                          setFormCobro(null);
                        }}
                      />
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setFormCobro('pago')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-slate-400 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-4 w-4" /> Agregar cobro
                    </button>
                  )}
                </div>
              )}
            </div>

            <div>
              <h4 className="mb-2 text-sm font-semibold text-slate-700">
                Compensación (pago con entrega de equipos)
              </h4>
              <ul className="space-y-2">
                {factura.compensaciones.map((c) => (
                  <li
                    key={c.id}
                    className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                  >
                    <p className="font-semibold">
                      {c.descripcion_equipo || 'Entrega de equipos'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Autorización previa:{' '}
                      {c.autorizacion_previa ? 'sí' : 'no'} · Valor acordado:{' '}
                      {c.descuento_autorizado
                        ? fmtMoneda(c.descuento_autorizado)
                        : '—'}
                    </p>
                    {(c.ruta_acta || c.ruta_factura_compra) && (
                      <div className="mt-1 flex gap-3 text-xs">
                        {c.ruta_acta && (
                          <a
                            href={buildFileUrl(c.ruta_acta) ?? ''}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-sky-700 underline"
                          >
                            Acta de compensación
                          </a>
                        )}
                        {c.ruta_factura_compra && (
                          <a
                            href={buildFileUrl(c.ruta_factura_compra) ?? ''}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-sky-700 underline"
                          >
                            Factura de compra
                          </a>
                        )}
                      </div>
                    )}
                  </li>
                ))}
                {factura.compensaciones.length === 0 && (
                  <li className="rounded-md border border-dashed border-slate-300 px-3 py-3 text-center text-xs text-muted-foreground">
                    Sin compensaciones registradas.
                  </li>
                )}
              </ul>

              {factura.estado !== 'ANULADA' && factura.saldo > 0.005 && (
                <div className="mt-3 space-y-3">
                  {factura.solicitud_compensacion?.estado === 'APROBADA' ? (
                    <>
                      <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <p className="font-semibold">
                            Autorización concedida por el Director
                          </p>
                          <p className="mt-0.5 text-emerald-700">
                            {factura.solicitud_compensacion.resuelto_por
                              ? `Aprobada por ${factura.solicitud_compensacion.resuelto_por.nombre} ${factura.solicitud_compensacion.resuelto_por.apellidos}`
                              : 'Aprobada por el Director'}{' '}
                            el{' '}
                            {fmtFecha(
                              factura.solicitud_compensacion.resuelto_at,
                            )}
                            . Ya puede registrar la compensación.
                          </p>
                        </div>
                      </div>
                      <FormCompensacion
                        facturaId={factura.id}
                        saldo={factura.saldo}
                        onCreada={refrescar}
                      />
                    </>
                  ) : factura.solicitud_compensacion?.estado ===
                    'PENDIENTE' ? (
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      <p className="flex items-center gap-1.5 font-semibold">
                        <Clock4 className="h-4 w-4" />
                        Autorización pendiente del Director
                      </p>
                      <p className="mt-0.5 text-amber-700">
                        Solicitada el{' '}
                        {fmtFecha(factura.solicitud_compensacion.createdAt)}
                        {factura.solicitud_compensacion.solicitado_por
                          ? ` por ${factura.solicitud_compensacion.solicitado_por.nombre} ${factura.solicitud_compensacion.solicitado_por.apellidos}`
                          : ''}
                        . El formulario se habilitará una vez aprobada.
                      </p>
                      {esDirector && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={resolverAutorizacion.isPending}
                            onClick={() =>
                              resolverAutorizacion.mutate('APROBADA')
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {resolverAutorizacion.isPending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            Aprobar autorización
                          </button>
                          <button
                            type="button"
                            disabled={resolverAutorizacion.isPending}
                            onClick={() =>
                              resolverAutorizacion.mutate('RECHAZADA')
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-60"
                          >
                            <Ban className="h-3.5 w-3.5" /> Rechazar
                          </button>
                        </div>
                      )}
                    </div>
                  ) : factura.solicitud_compensacion?.estado === 'RECHAZADA' ? (
                    <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                      <p className="flex items-center gap-1.5 font-semibold">
                        <X className="h-4 w-4" />
                        Solicitud rechazada por el Director
                      </p>
                      {factura.solicitud_compensacion.observaciones && (
                        <p className="mt-0.5 text-red-600">
                          Motivo:{' '}
                          {factura.solicitud_compensacion.observaciones}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => setModalAutorizacion(true)}
                        className="mt-2 inline-flex items-center gap-1 rounded-md border border-red-300 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-100"
                      >
                        <ShieldQuestion className="h-3.5 w-3.5" />
                        Solicitar nuevamente
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setModalAutorizacion(true)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-slate-400 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-4 w-4" /> Agregar compensación (requiere
                      autorización)
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </Seccion>

        {/* Nota de entrega */}
        <Seccion titulo="Nota de entrega">
          <ul className="space-y-2">
            {factura.notas_entrega.map((n) => (
              <li
                key={n.id}
                className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold">{n.numero}</span>
                  <span className="text-xs text-muted-foreground">
                    {fmtFecha(n.fecha_entrega || n.fecha)}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Recibido por: {n.recibido_por || '—'}
                  {n.entregado_por
                    ? ` · Entregó: ${n.entregado_por.nombre} ${n.entregado_por.apellidos}`
                    : ''}
                </p>
                {n.observaciones && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {n.observaciones}
                  </p>
                )}
                {n.archivo_ruta && (
                  <a
                    href={buildFileUrl(n.archivo_ruta) ?? ''}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sky-700 underline"
                  >
                    <FileDown className="h-3 w-3" /> Ver adjunto de la nota
                  </a>
                )}
              </li>
            ))}
            {factura.notas_entrega.length === 0 && (
              <li className="rounded-md border border-dashed border-slate-300 px-3 py-3 text-center text-xs text-muted-foreground">
                Sin nota de entrega registrada.
              </li>
            )}
          </ul>
          <FormNotaEntrega facturaId={factura.id} onCreada={refrescar} />
        </Seccion>

        {/* Estado / acciones */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-300 p-4">
          <div className="flex items-center gap-3">
            <span className={labelCls}>Cambiar estado</span>
            <select
              value={factura.estado}
              onChange={(e) => handleCambiarEstado(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:outline-none"
            >
              <option value="EMITIDA">Emitida</option>
              <option value="PARCIAL">Pago parcial</option>
              <option value="PAGADA">Cobrada</option>
              <option value="ANULADA">Anulada</option>
            </select>
            <span className="text-xs text-muted-foreground">
              PARCIAL / PAGADA se recalculan solos al registrar cobros.
            </span>
          </div>
          {esAdmin && (
            <button
              type="button"
              onClick={async () => {
                const motivo = await pedirMotivo({
                  title: 'Eliminar factura',
                  message: `¿Eliminar la factura ${factura.numero}? Se eliminarán sus pagos, notas de entrega y compensaciones.`,
                  confirmLabel: 'Eliminar',
                });
                if (!motivo) return;
                await api.delete(`/facturacion/facturas/${factura.id}`, {
                  motivo,
                });
                toast({ message: 'Factura eliminada.' });
                refrescar();
                navigate('/financiero/facturas');
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-100"
            >
              <Trash2 className="h-4 w-4" /> Eliminar factura
            </button>
          )}
        </div>

        {/* Modal: solicitud de autorización al Director para compensar */}
        {modalAutorizacion && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <ShieldQuestion className="h-5 w-5 text-amber-600" />
                  <h3 className="text-base font-semibold text-slate-800">
                    Autorización del Director
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setModalAutorizacion(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Cerrar"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                El registro de una compensación (pago con entrega de equipos)
                requiere la autorización previa del Director. Al enviar la
                solicitud, el Director recibirá una notificación para revisar y
                aprobar la compensación; el formulario se habilitará una vez
                aprobada.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalAutorizacion(false)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={solicitarAutorizacion.isPending}
                  onClick={() => solicitarAutorizacion.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {solicitarAutorizacion.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  Solicitar autorización
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function FieldDoc({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </span>
      <p className="mt-0.5 font-medium text-slate-800">{valor}</p>
    </div>
  );
}

function RowTotal({ label, valor }: { label: string; valor: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <span className="text-slate-600">{label}</span>
      <span className="font-semibold text-slate-800">{valor}</span>
    </div>
  );
}

function Seccion({
  titulo,
  children,
}: {
  titulo: string;
  children: ReactNode;
}) {
  return (
    <div>
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold uppercase tracking-wide text-slate-500">
        {titulo}
      </h3>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Retención de IVA — panel editable en el detalle de la factura
// ---------------------------------------------------------------------------

function PanelRetencion({
  facturaId,
  factura,
  onGuardado,
}: {
  facturaId: number;
  factura: FacturaDetalle;
  onGuardado: () => void;
}) {
  const [pct, setPct] = useState(
    String(factura.porcentaje_retencion_iva || 0),
  );
  const [monto, setMonto] = useState(String(factura.retencion_iva || 0));
  const [pctR, setPctR] = useState(
    String(factura.porcentaje_retencion_renta || 0),
  );
  const [montoR, setMontoR] = useState(String(factura.retencion_renta || 0));
  const [retenciones, setRetenciones] = useState<RetencionDetalle[]>(
    factura.retenciones ?? [],
  );
  // XML del comprobante subido (se adjunta al guardar para almacenarlo).
  const [archivoRet, setArchivoRet] = useState<File | null>(null);
  const { toast } = useToast();
  const { alert } = useAlert();

  // Sincroniza si el detalle se recarga (otro panel guarda/cambia datos).
  useEffect(() => {
    setPct(String(factura.porcentaje_retencion_iva || 0));
    setMonto(String(factura.retencion_iva || 0));
    setPctR(String(factura.porcentaje_retencion_renta || 0));
    setMontoR(String(factura.retencion_renta || 0));
    setRetenciones(factura.retenciones ?? []);
  }, [
    factura.porcentaje_retencion_iva,
    factura.retencion_iva,
    factura.porcentaje_retencion_renta,
    factura.retencion_renta,
    factura.retenciones,
  ]);

  const montoN = Number(monto);
  const montoValido = Number.isFinite(montoN) && montoN >= 0 ? montoN : 0;
  const pctN = Number(pct) || 0;
  const montoRN = Number(montoR);
  const montoRValido = Number.isFinite(montoRN) && montoRN >= 0 ? montoRN : 0;
  const pctRN = Number(pctR) || 0;
  const totalRetenido = montoValido + montoRValido;

  // Guarda la retención (endpoint dedicado, exento de motivo: es la captura
  // del comprobante que emite el cliente). Multipart: los valores + el XML del
  // comprobante (si se subió) para almacenarlo y poder descargarlo después.
  const guardar = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('retencion_iva', String(montoValido));
      fd.append('porcentaje_retencion_iva', String(pctN));
      fd.append('retencion_renta', String(montoRValido));
      fd.append('porcentaje_retencion_renta', String(pctRN));
      fd.append('retenciones', JSON.stringify(retenciones));
      if (archivoRet) fd.append('file', archivoRet);
      const res = await api.patch(
        `/facturacion/facturas/${facturaId}/retencion`,
        fd,
      );
      return res.data;
    },
    onSuccess: () => {
      toast({ message: 'Retención de IVA actualizada.' });
      setArchivoRet(null);
      onGuardado();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message || 'No se pudo guardar la retención.',
      });
    },
  });

  // Extrae la retención del comprobante del SRI (codDoc 07) y prellena los
  // campos. No guarda: el usuario confirma con "Guardar retención".
  const extraer = useMutation({
    mutationFn: async (archivo: File) => {
      const fd = new FormData();
      fd.append('file', archivo);
      const res = await api.post(
        '/facturacion/facturas/parse-retencion-xml',
        fd,
      );
      return res.data as {
        retencion_iva: number;
        porcentaje_retencion_iva: number;
        retencion_renta: number;
        porcentaje_retencion_renta: number;
        retenciones: RetencionDetalle[];
        num_doc_sustento: string | null;
        razon_social_sujeto_retenido: string | null;
      };
    },
    onSuccess: (datos) => {
      setPct(String(datos.porcentaje_retencion_iva || 0));
      setMonto(String(datos.retencion_iva || 0));
      setPctR(String(datos.porcentaje_retencion_renta || 0));
      setMontoR(String(datos.retencion_renta || 0));
      setRetenciones(datos.retenciones ?? []);
      toast({
        message: `Retención extraída del comprobante${
          datos.num_doc_sustento ? ` (doc. ${datos.num_doc_sustento})` : ''
        }. Revise y pulse "Guardar retención".`,
      });
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo leer el XML del comprobante de retención.',
      });
    },
  });

  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
      <p className="mb-3 text-sm text-rose-800">
        Las retenciones (IVA y RENTA) las aplica el cliente (agente de
        retención) al pagar. La cartera por cobrar se calcula como{' '}
        <span className="font-semibold">
          total − retención IVA − retención RENTA − pagos
        </span>
        . Suba el comprobante de retención del SRI y se toman de allí
        automáticamente; luego confirme con{' '}
        <span className="font-semibold">Guardar retención</span>.
      </p>

      <div className="mb-3 flex flex-col gap-2 rounded-md border border-rose-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs text-rose-800">
          <span className="font-semibold">Extraer desde XML.</span> Comprobante
          de retención del SRI (codDoc 07, .xml).
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          {factura.retencion_ruta && (
            <a
              href={buildFileUrl(factura.retencion_ruta) ?? ''}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
            >
              <FileDown className="h-4 w-4" /> Ver comprobante
            </a>
          )}
          <label
            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-rose-300 bg-white px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 ${
              extraer.isPending ? 'cursor-not-allowed opacity-60' : ''
            }`}
          >
            {extraer.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UploadCloud className="h-4 w-4" />
            )}
            Subir XML de retención
            <input
              type="file"
              accept=".xml,text/xml"
              className="hidden"
              disabled={extraer.isPending}
              onChange={(e) => {
                const archivo = e.target.files?.[0];
                if (archivo) {
                  setArchivoRet(archivo);
                  extraer.mutate(archivo);
                }
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {retenciones.length > 0 && (
        <div className="mb-3 overflow-x-auto rounded-md border border-rose-200 bg-white">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-rose-100 text-rose-800">
                <th className="px-2 py-1.5 text-left font-semibold">Tipo</th>
                <th className="px-2 py-1.5 text-right font-semibold">%</th>
                <th className="px-2 py-1.5 text-right font-semibold">Base</th>
                <th className="px-2 py-1.5 text-right font-semibold">
                  Retenido
                </th>
              </tr>
            </thead>
            <tbody>
              {retenciones.map((r, i) => (
                <tr key={i} className="border-t border-rose-100">
                  <td className="px-2 py-1">
                    {r.codigo === '2'
                      ? 'IVA'
                      : r.codigo === '1'
                        ? 'RENTA'
                        : `Código ${r.codigo}`}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {r.porcentajeRetener > 0
                      ? `${r.porcentajeRetener}%`
                      : '—'}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {fmtMoneda(r.baseImponible)}
                  </td>
                  <td className="px-2 py-1 text-right font-semibold">
                    {fmtMoneda(r.valorRetenido)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/*
        La retención se toma únicamente del comprobante del SRI: no hay campos
        para digitar el % ni el monto a mano. Se muestran en solo lectura para
        revisarlos antes de confirmar.
      */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div>
          <p className={labelCls}>% Retención IVA</p>
          <div className="mt-1 rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-700">
            {pctN}%
          </div>
        </div>
        <div>
          <p className={labelCls}>Retención IVA ($)</p>
          <div className="mt-1 rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-right text-sm font-semibold text-slate-700">
            {fmtMoneda(montoValido)}
          </div>
        </div>
        <div>
          <p className={labelCls}>% Retención RENTA</p>
          <div className="mt-1 rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-700">
            {pctRN}%
          </div>
        </div>
        <div>
          <p className={labelCls}>Retención RENTA ($)</p>
          <div className="mt-1 rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-right text-sm font-semibold text-slate-700">
            {fmtMoneda(montoRValido)}
          </div>
        </div>
        <div>
          <p className={labelCls}>Total retenido ($)</p>
          <div className="mt-1 rounded-md border border-rose-300 bg-rose-100 px-2.5 py-1.5 text-right text-sm font-bold text-rose-800">
            {fmtMoneda(totalRetenido)}
          </div>
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={guardar.isPending}
          onClick={() => guardar.mutate()}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {guardar.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Calculator className="h-4 w-4" />
          )}
          Guardar retención
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formularios
// ---------------------------------------------------------------------------

function FormPago({
  facturaId,
  saldo,
  onCreado,
  pago,
  onCancelar,
}: {
  facturaId: number;
  saldo: number;
  onCreado: () => void;
  pago?: PagoDetalle;
  onCancelar?: () => void;
}) {
  const esEdicion = !!pago;
  const [monto, setMonto] = useState(pago ? String(Number(pago.monto)) : ''); // '0' no: vacío
  const [fecha, setFecha] = useState(
    pago?.fecha?.slice(0, 10) ?? fechaHoy(),
  );
  const [metodo, setMetodo] = useState(pago?.metodo ?? 'EFECTIVO');
  const [referencia, setReferencia] = useState(pago?.referencia ?? '');
  const [observaciones, setObservaciones] = useState(pago?.observaciones ?? '');
  const [comprobante, setComprobante] = useState<File | null>(null);
  const { toast } = useToast();
  const { alert, pedirMotivo } = useAlert();
  const queryClient = useQueryClient();

  const guardar = useMutation({
    mutationFn: async (motivo?: string) => {
      const fd = new FormData();
      fd.append('monto', String(Number(monto)));
      fd.append('fecha', fecha);
      fd.append('metodo', metodo);
      fd.append('referencia', referencia.trim());
      fd.append('observaciones', observaciones.trim());
      if (comprobante) fd.append('comprobante', comprobante);
      const res = esEdicion
        ? await api.patch(
            `/facturacion/facturas/${facturaId}/pagos/${pago!.id}`,
            fd,
            motivo ? { motivo } : undefined,
          )
        : await api.post(`/facturacion/facturas/${facturaId}/pagos`, fd);
      return res.data;
    },
    onSuccess: () => {
      toast({
        message: esEdicion
          ? 'Pago actualizado correctamente.'
          : 'Pago registrado correctamente.',
      });
      if (!esEdicion) {
        setMonto('');
        setReferencia('');
        setObservaciones('');
        setComprobante(null);
      }
      queryClient.invalidateQueries({ queryKey: ['factura', facturaId] });
      queryClient.invalidateQueries({ queryKey: ['facturas'] });
      queryClient.invalidateQueries({ queryKey: ['cartera'] });
      onCreado();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          (esEdicion
            ? 'No se pudo actualizar el pago.'
            : 'No se pudo registrar el pago.'),
      });
    },
  });

  const montoN = monto === '' ? NaN : Number(monto);
  const invalido = Number.isNaN(montoN) || montoN <= 0 || montoN > saldo + 0.005;

  return (
    <form
      className="mt-3 rounded-md border border-dashed border-slate-300 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        let motivo: string | undefined;
        if (esEdicion) {
          motivo =
            (await pedirMotivo({
              title: 'Editar pago',
              message: 'Va a modificar este pago de la factura.',
              confirmLabel: 'Guardar',
            })) ?? undefined;
          if (!motivo) return;
        }
        guardar.mutate(motivo);
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {esEdicion ? 'Editar pago' : 'Registrar pago'} (disponible:{' '}
          {fmtMoneda(saldo)})
        </p>
        {esEdicion && onCancelar && (
          <button
            type="button"
            onClick={onCancelar}
            className="text-xs font-medium text-muted-foreground underline hover:text-slate-700"
          >
            Cancelar
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div>
          <label className={labelCls}>Monto *</label>
          <input
            type="number"
            min={0}
            step="0.01"
            className={inputCls}
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Fecha</label>
          <CampoFecha
            className={inputCls}
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Forma *</label>
          <select
            className={inputCls}
            value={metodo}
            onChange={(e) => setMetodo(e.target.value)}
          >
            <option value="EFECTIVO">Efectivo</option>
            <option value="TRANSFERENCIA">Transferencia</option>
            <option value="CHEQUE">Cheque</option>
            <option value="COMPENSACION">Entrega de equipos</option>
          </select>
        </div>
        <div className="col-span-2">
          <label className={labelCls}>Referencia (Nº comprobante/transferencia)</label>
          <input
            className={inputCls}
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Comprobante (PDF o imagen)</label>
          <input
            type="file"
            accept=".pdf,image/*"
            onChange={(e) => setComprobante(e.target.files?.[0] ?? null)}
            className={`${inputCls} file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs`}
          />
          {esEdicion && pago?.ruta_comprobante && !comprobante && (
            <p className="mt-1 text-xs text-muted-foreground">
              Comprobante actual:{' '}
              <a
                href={buildFileUrl(pago.ruta_comprobante) ?? ''}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-sky-700 underline"
              >
                ver
              </a>
              . Se conserva si no subes otro.
            </p>
          )}
        </div>
        <div className="col-span-2">
          <label className={labelCls}>Observaciones</label>
          <input
            className={inputCls}
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
          />
        </div>
      </div>
      <button
        type="submit"
        disabled={invalido || guardar.isPending}
        className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {guardar.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        {esEdicion ? 'Guardar cambios' : 'Registrar pago'}
      </button>
      {!Number.isNaN(montoN) && montoN > saldo + 0.005 && (
        <p className="mt-1 text-xs text-red-600">
          El monto excede el saldo disponible ({fmtMoneda(saldo)}).
        </p>
      )}
    </form>
  );
}

function FormComprobantePago({
  facturaId,
  montoActual,
  rutaActual,
  onGuardado,
  onCancelar,
}: {
  facturaId: number;
  montoActual: number | null;
  rutaActual: string | null;
  onGuardado: () => void;
  onCancelar: () => void;
}) {
  const [monto, setMonto] = useState(
    montoActual != null && montoActual > 0 ? String(montoActual) : '',
  );
  const [comprobante, setComprobante] = useState<File | null>(null);
  const { toast } = useToast();
  const { alert } = useAlert();
  const queryClient = useQueryClient();

  const guardar = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('monto', String(Number(monto)));
      if (comprobante) fd.append('comprobante', comprobante);
      const res = await api.patch(
        `/facturacion/facturas/${facturaId}/comprobante`,
        fd,
      );
      return res.data;
    },
    onSuccess: () => {
      toast({ message: 'Comprobante de pago actualizado correctamente.' });
      queryClient.invalidateQueries({ queryKey: ['factura', facturaId] });
      queryClient.invalidateQueries({ queryKey: ['facturas'] });
      queryClient.invalidateQueries({ queryKey: ['cartera'] });
      onGuardado();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo actualizar el comprobante de pago.',
      });
    },
  });

  const montoN = monto === '' ? NaN : Number(monto);
  const invalido = Number.isNaN(montoN) || montoN < 0;

  return (
    <form
      className="mt-3 rounded-md border border-dashed border-sky-300 bg-white/60 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        guardar.mutate();
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Editar comprobante de pago
        </p>
        <button
          type="button"
          onClick={onCancelar}
          className="text-xs font-medium text-muted-foreground underline hover:text-slate-700"
        >
          Cancelar
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={labelCls}>Monto *</label>
          <input
            type="number"
            min={0}
            step="0.01"
            className={inputCls}
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>
            Reemplazar comprobante (PDF o imagen)
          </label>
          <input
            type="file"
            accept=".pdf,image/*"
            onChange={(e) => setComprobante(e.target.files?.[0] ?? null)}
            className={`${inputCls} file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs`}
          />
        </div>
      </div>
      {rutaActual && !comprobante && (
        <p className="mt-1 text-xs text-muted-foreground">
          Archivo actual:{' '}
          <a
            href={buildFileUrl(rutaActual) ?? ''}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-sky-700 underline"
          >
            ver
          </a>
          . Se conserva si no subes otro.
        </p>
      )}
      <button
        type="submit"
        disabled={invalido || guardar.isPending}
        className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {guardar.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        Guardar cambios
      </button>
    </form>
  );
}

function FormCompensacion({
  facturaId,
  saldo,
  onCreada,
}: {
  facturaId: number;
  saldo: number;
  onCreada: () => void;
}) {
  const [descripcion, setDescripcion] = useState('');
  const [descuento, setDescuento] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [facturaCompra, setFacturaCompra] = useState<File | null>(null);
  const [acta, setActa] = useState<File | null>(null);
  const { toast } = useToast();
  const { alert } = useAlert();
  const queryClient = useQueryClient();

  const registrar = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('descripcion_equipo', descripcion.trim());
      // El formulario solo se habilita tras la aprobación del Director, por
      // lo que la autorización previa queda registrada implícitamente.
      fd.append('autorizacion_previa', 'true');
      fd.append('observaciones', observaciones.trim());
      if (descuento !== '') fd.append('descuento_autorizado', descuento);
      if (facturaCompra) fd.append('factura_compra', facturaCompra);
      if (acta) fd.append('acta', acta);
      const res = await api.post(
        `/facturacion/facturas/${facturaId}/compensacion`,
        fd,
      );
      return res.data;
    },
    onSuccess: () => {
      toast({
        message:
          'Compensación registrada: la factura quedó abonada por entrega de equipos.',
      });
      setDescripcion('');
      setDescuento('');
      setObservaciones('');
      setFacturaCompra(null);
      setActa(null);
      queryClient.invalidateQueries({ queryKey: ['factura', facturaId] });
      queryClient.invalidateQueries({ queryKey: ['facturas'] });
      queryClient.invalidateQueries({ queryKey: ['cartera'] });
      onCreada();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo registrar la compensación.',
      });
    },
  });

  const descN = descuento === '' ? undefined : Number(descuento);
  const excede =
    descN !== undefined && !Number.isNaN(descN) && descN > saldo + 0.005;

  return (
    <form
      className="mt-3 rounded-md border border-dashed border-slate-300 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        registrar.mutate();
      }}
    >
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Compensar con equipos (saldo: {fmtMoneda(saldo)})
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="col-span-2">
          <label className={labelCls}>Descripción de los equipos entregados</label>
          <input
            className={inputCls}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Valor acordado (USD)</label>
          <input
            type="number"
            min={0}
            step="0.01"
            className={inputCls}
            value={descuento}
            onChange={(e) => setDescuento(e.target.value)}
          />
          {excede && (
            <p className="mt-1 text-xs text-red-600">
              Excede el saldo pendiente ({fmtMoneda(saldo)}).
            </p>
          )}
        </div>
        <div>
          <label className={labelCls}>Factura de compra (PDF)</label>
          <input
            type="file"
            accept=".pdf,image/*"
            onChange={(e) => setFacturaCompra(e.target.files?.[0] ?? null)}
            className={`${inputCls} file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs`}
          />
        </div>
        <div>
          <label className={labelCls}>Acta de compensación (PDF)</label>
          <input
            type="file"
            accept=".pdf,image/*"
            onChange={(e) => setActa(e.target.files?.[0] ?? null)}
            className={`${inputCls} file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs`}
          />
        </div>
        <div className="col-span-2">
          <label className={labelCls}>Observaciones</label>
          <input
            className={inputCls}
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
          />
        </div>
      </div>
      <button
        type="submit"
        disabled={registrar.isPending || excede}
        className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {registrar.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        Registrar compensación
      </button>
    </form>
  );
}

function FormNotaEntrega({
  facturaId,
  onCreada,
}: {
  facturaId: number;
  onCreada: () => void;
}) {
  const [recibidoPor, setRecibidoPor] = useState('');
  const [fechaEntrega, setFechaEntrega] = useState(fechaHoy);
  const [observaciones, setObservaciones] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const { toast } = useToast();
  const { alert } = useAlert();
  const queryClient = useQueryClient();

  const registrar = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      if (recibidoPor.trim()) fd.append('recibido_por', recibidoPor.trim());
      fd.append('fecha_entrega', fechaEntrega);
      if (observaciones.trim()) fd.append('observaciones', observaciones.trim());
      if (archivo) fd.append('archivo', archivo);
      const res = await api.post(
        `/facturacion/facturas/${facturaId}/nota-entrega`,
        fd,
      );
      return res.data;
    },
    onSuccess: () => {
      toast({ message: 'Nota de entrega registrada.' });
      setRecibidoPor('');
      setObservaciones('');
      setArchivo(null);
      queryClient.invalidateQueries({ queryKey: ['factura', facturaId] });
      onCreada();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo registrar la nota de entrega.',
      });
    },
  });

  return (
    <form
      className="mt-3 grid grid-cols-1 gap-2 rounded-md border border-dashed border-slate-300 p-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        registrar.mutate();
      }}
    >
      <div>
        <label className={labelCls}>Recibido por *</label>
        <input
          className={inputCls}
          value={recibidoPor}
          onChange={(e) => setRecibidoPor(e.target.value)}
        />
      </div>
      <div>
        <label className={labelCls}>Fecha de entrega</label>
        <CampoFecha
          className={inputCls}
          value={fechaEntrega}
          onChange={(e) => setFechaEntrega(e.target.value)}
        />
      </div>
      <div className="sm:col-span-1">
        <label className={labelCls}>Observaciones</label>
        <input
          className={inputCls}
          value={observaciones}
          onChange={(e) => setObservaciones(e.target.value)}
        />
      </div>
      <div className="sm:col-span-3">
        <label className={labelCls}>Adjunto (imagen o PDF)</label>
        <input
          type="file"
          accept=".pdf,image/*"
          onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
          className={`${inputCls} file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs`}
        />
      </div>
      <div className="sm:col-span-3">
        <button
          type="submit"
          disabled={!recibidoPor.trim() || registrar.isPending}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {registrar.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Registrar nota de entrega
        </button>
      </div>
    </form>
  );
}
