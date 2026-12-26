// Facturación — Fase B/C del flujograma.
// - La encargada del sistema financiero emite la factura en su sistema y aquí
//   se IMPORTAN los datos desde el XML (subtotal/IVA/total, detalle, RUC).
// - También hay alta manual.
// - Cobros: pagos (efectivo/transferencia/cheque) y compensación (entrega de
//   equipos). Nota de entrega vinculada a la factura.

import { fechaHoy } from '../../../shared/utils/fechaHoy';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Eye,
  Loader2,
  Plus,
  Receipt,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import AvisoDatosCliente from '../../../shared/components/atoms/AvisoDatosCliente';
import { datosFaltantes } from '../../../shared/utils/datosCliente';
import { useToast } from '../../../shared/components/molecules/Toast';
import { esUsuarioAdministrador } from '../../../shared/utils/auth';
import {
  badgeClass,
  ESTADO_FACTURA_LABEL,
  ESTADO_FACTURA_STYLE,
  fmtFecha,
  fmtMoneda,
  inputCls,
  labelCls,
  METODO_PAGO_LABEL,
  PLAZOS_CREDITO,
  rangoParaPeriodo,
} from './financieroUtils';
import {
  BarraFiltrosFinanciero,
  FILTROS_INICIALES,
  type FiltrosFinanciero,
} from '../components/BarraFiltrosFinanciero';
import OrdenesAgrupables, { type OrdenAgrupable } from '../components/OrdenesAgrupables';

import CampoFecha from '../../../shared/components/atoms/CampoFecha';
export interface ClienteOption {
  id: number;
  nombre: string;
  ruc?: string | null;
  email?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  representante?: string | null;
}

/** RF-14: datos que le faltan a la ficha del cliente elegido. */
function faltantesDe(clientes: ClienteOption[], id: number | '') {
  const cliente = clientes.find((c) => c.id === id);
  return cliente ? datosFaltantes(cliente) : [];
}

export interface FacturaResumen {
  id: number;
  numero: string;
  clave_acceso: string | null;
  numero_autorizacion: string | null;
  fecha_autorizacion: string | null;
  ambiente: string | null;
  info_adicional?: Record<string, string> | null;
  ruta_xml: string | null;
  nombre_original_xml: string | null;
  cliente_id: number;
  cliente: ClienteOption;
  /** Orden de trabajo que dio origen a la factura (solo lectura). */
  orden_trabajo?: {
    id: number;
    orden_trabajo_fisica: string;
  } | null;
  /** RF-21: otras órdenes cobradas en la misma factura. */
  ordenes_extra?: { orden: { id: number; orden_trabajo_fisica: string } }[];
  // Comprobante de entrega (foto/PDF) y monto que registró Servicio al
  // Cliente en la orden; la factura lo hereda al crearse.
  comprobante_ruta?: string | null;
  comprobante_nombre?: string | null;
  monto_comprobante?: number | null;
  razon_social_cliente: string | null;
  ruc_cliente: string | null;
  fecha_emision: string;
  fecha_vencimiento: string;
  subtotal: number;
  iva: number;
  total: number;
  // Retenciones (Ecuador): el cliente retiene IVA (sobre el IVA) y RENTA
  // (sobre el subtotal) al pagar; el saldo por cobrar es
  // total − retención_iva − retención_renta − pagos. `retenciones` = XML.
  retencion_iva: number;
  porcentaje_retencion_iva: number;
  retencion_renta: number;
  porcentaje_retencion_renta: number;
  retenciones?: Array<{
    codigo: string;
    codigoPorcentaje: string;
    baseImponible: number;
    porcentajeRetener: number;
    valorRetenido: number;
  }> | null;
  // Comprobante de retención (codDoc 07) almacenado: ruta para descargarlo y
  // nombre original del XML (el archivo se guarda al guardar la retención).
  retencion_ruta: string | null;
  retencion_nombre: string | null;
  pagado: number;
  saldo: number;
  estado: string;
  estado_cartera: string;
  plazo_dias: number;
  notas: string | null;
  dias_vencida: number;
  dias_restantes: number;
}

// Segmentos de estado de la factura para la barra de filtros.
const OPCIONES_ESTADO_FACTURA: { id: string; label: string }[] = [
  { id: 'todos', label: 'Todas' },
  { id: 'por_cobrar', label: 'Por cobrar' },
  { id: 'cobradas', label: 'Cobradas' },
  { id: 'anuladas', label: 'Anuladas' },
];

/** Estado de factura incluido en cada segmento (por cobrar = EMITIDA/PARCIAL). */
function estadoFacturaEnSegmento(estado: string, segmento: string): boolean {
  switch (segmento) {
    case 'por_cobrar':
      return estado === 'EMITIDA' || estado === 'PARCIAL';
    case 'cobradas':
      return estado === 'PAGADA';
    case 'anuladas':
      return estado === 'ANULADA';
    default:
      return true;
  }
}

export default function FacturasPage() {
  const [busqueda, setBusqueda] = useState('');
  const [tipoModal, setTipoModal] = useState<
    'xml' | 'manual' | 'elegir' | null
  >(null);
  // Filtros de la lista: estado (Por cobrar/Cobradas/Anuladas) + rango de
  // fechas. Por defecto no ocultan nada.
  const [filtros, setFiltros] = useState<FiltrosFinanciero>(FILTROS_INICIALES);
  const hayFiltros =
    filtros.estado !== 'todos' ||
    filtros.periodo !== 'todos' ||
    busqueda.trim() !== '';
  const { alert, pedirMotivo } = useAlert();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const esAdmin = esUsuarioAdministrador();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  // Contexto de vinculación: llega desde "Facturar" en los listados de
  // recepción (orden completa con todos sus equipos FINALIZADO).
  const ordenContext = searchParams.get('orden_id')
    ? Number(searchParams.get('orden_id'))
    : null;
  const clienteContext = searchParams.get('cliente_id')
    ? Number(searchParams.get('cliente_id'))
    : null;

  // Datos de la orden vinculada (número físico, cliente y equipos) para
  // mostrar el contexto y precargar el detalle de la factura manual.
  const { data: ordenContextoData } = useQuery({
    queryKey: ['orden-factura-contexto', ordenContext],
    queryFn: async () => {
      const res = await api.get(`/facturacion/ordenes/${ordenContext}`);
      return res.data as {
        id: number;
        orden_trabajo_fisica: string;
        comprobante_ruta?: string | null;
        comprobante_nombre?: string | null;
        monto_comprobante?: number | string | null;
        condicion_pago?: 'CONTADO' | 'CREDITO' | 'SIN_COSTO' | null;
        monto_sin_iva?: number | string | null;
        facturas?: { id: number; numero: string; total: number | string }[];
        tope?: { proforma: string; valor: number; facturado: number; pendiente: number } | null;
        /** RF-21: ya se cobró en la factura de otra orden. */
        agrupada?: boolean;
        agrupables?: OrdenAgrupable[];
        cliente?: { id: number; nombre: string };
        equipos?: Array<{
          id: number;
          equipo_descripcion: string;
          estado: string;
        }>;
      };
    },
    enabled: ordenContext !== null,
    retry: 1,
  });

  const limpiarContextoOrden = () => {
    setSearchParams({}, { replace: true });
  };

  // La orden vinculada habilita la factura solo si TODOS sus equipos están
  // FINALIZADO (misma condición que valida el backend al crear/importar).
  const contextoOrdenFacturable = useMemo(() => {
    const equipos = ordenContextoData?.equipos ?? [];
    if (ordenContextoData?.agrupada) return false;
    return equipos.length > 0 && equipos.every((e) => e.estado === 'FINALIZADO');
  }, [ordenContextoData]);

  // Al llegar con el contexto de una orden (p. ej. desde la notificación
  // "lista para facturar", o el botón "Facturar" de la bandeja):
  // - tipo=xml|manual → abre directo ese modal (elección ya hecha).
  // - sin tipo → muestra el modal de elección "manual o extraer XML".
  // Solo si la orden habilita la factura (todos sus equipos FINALIZADO).
  const tipoContexto = searchParams.get('tipo');
  const contextoAutoAbierto = useRef<number | null>(null);
  useEffect(() => {
    if (
      ordenContext !== null &&
      ordenContextoData &&
      contextoOrdenFacturable &&
      contextoAutoAbierto.current !== ordenContext
    ) {
      contextoAutoAbierto.current = ordenContext;
      setTipoModal(
        tipoContexto === 'xml'
          ? 'xml'
          : tipoContexto === 'manual'
            ? 'manual'
            : 'elegir',
      );
    }
  }, [ordenContext, ordenContextoData, contextoOrdenFacturable, tipoContexto]);

  const { data: facturas = [], isLoading } = useQuery<FacturaResumen[]>({
    queryKey: ['facturas'],
    queryFn: async () => {
      const res = await api.get('/facturacion/facturas');
      return res.data;
    },
  });

  const { data: clientes = [] } = useQuery<ClienteOption[]>({
    queryKey: ['clientes-opciones'],
    queryFn: async () => {
      const res = await api.get('/clientes-institucionales');
      return res.data;
    },
  });

  const eliminar = useMutation({
    mutationFn: async ({ id, motivo }: { id: number; motivo: string }) => {
      await api.delete(`/facturacion/facturas/${id}`, { motivo });
      return id;
    },
    onSuccess: () => {
      toast({ message: 'Factura eliminada.' });
      queryClient.invalidateQueries({ queryKey: ['facturas'] });
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message: apiErr?.response?.data?.message || 'No se pudo eliminar la factura.',
      });
    },
  });

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const rango =
      filtros.periodo === 'todos'
        ? {}
        : rangoParaPeriodo(filtros.periodo, filtros.fechaInicio, filtros.fechaFin);

    return facturas.filter((f) => {
      // 1) Estado (Todas / Por cobrar / Cobradas / Anuladas)
      if (!estadoFacturaEnSegmento(f.estado, filtros.estado)) return false;

      // 2) Rango de fechas sobre fecha_emision ('YYYY-MM-DD').
      if (rango.desde || rango.hasta) {
        const fecha = f.fecha_emision?.slice(0, 10);
        if (!fecha) return false;
        if (rango.desde && fecha < rango.desde) return false;
        if (rango.hasta && fecha > rango.hasta) return false;
      }

      // 3) Búsqueda de texto
      if (q) {
        return (
          f.numero.toLowerCase().includes(q) ||
          (f.cliente?.nombre ?? '').toLowerCase().includes(q) ||
          (f.estado ?? '').toLowerCase().includes(q)
        );
      }

      return true;
    });
  }, [facturas, busqueda, filtros]);

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando facturas…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Facturación</h1>
          <p className="text-sm text-muted-foreground">
            Facturas emitidas por el sistema financiero (importadas desde el
            XML) o registradas manualmente, con nota de entrega y cobros.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              placeholder="Buscar factura…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className={`${inputCls} pl-8`}
            />
          </div>
          <button
            type="button"
            onClick={() => setTipoModal('xml')}
            className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm font-medium text-sky-800 hover:bg-sky-100"
          >
            <UploadCloud className="h-4 w-4" /> Importar XML
          </button>
          <button
            type="button"
            onClick={() => setTipoModal('manual')}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" /> Registrar manual
          </button>
        </div>
      </div>

      <BarraFiltrosFinanciero
        labelEstado="Estado"
        opcionesEstado={OPCIONES_ESTADO_FACTURA}
        valores={filtros}
        onChange={setFiltros}
        busquedaActiva={busqueda.trim() !== ''}
        onLimpiarAdicional={() => setBusqueda('')}
      />

      {ordenContext !== null && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border p-4 ${
            contextoOrdenFacturable
              ? 'border-emerald-300 bg-emerald-50'
              : 'border-amber-300 bg-amber-50'
          }`}
        >
          <div className="flex items-start gap-3">
            <span
              className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-full ${
                contextoOrdenFacturable
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-700'
              }`}
            >
              <Receipt className="h-4 w-4" />
            </span>
            <div>
              <p
                className={`text-sm font-semibold ${
                  contextoOrdenFacturable
                    ? 'text-emerald-900'
                    : 'text-amber-900'
                }`}
              >
                {contextoOrdenFacturable
                  ? 'Orden de trabajo lista para facturar'
                  : 'La orden aún no habilita su factura'}
              </p>
              <p
                className={`mt-0.5 text-sm ${
                  contextoOrdenFacturable
                    ? 'text-emerald-800'
                    : 'text-amber-800'
                }`}
              >
                {ordenContextoData
                  ? contextoOrdenFacturable
                    ? ordenContextoData.facturas?.length
                      ? `La Orden #${ordenContextoData.orden_trabajo_fisica} ya tiene ${ordenContextoData.facturas.length} factura(s): ${ordenContextoData.facturas.map((f) => `${f.numero} (${fmtMoneda(Number(f.total))})`).join(", ")}. Registre solo lo que falta facturar y quite del detalle lo ya cobrado.`
                      : `La factura quedará vinculada a la Orden #${ordenContextoData.orden_trabajo_fisica} de ${ordenContextoData.cliente?.nombre ?? 'su cliente'}. Todos sus equipos están en FINALIZADO.`
                    : ordenContextoData.agrupada
                      ? `La Orden #${ordenContextoData.orden_trabajo_fisica} ya se cobró junto con otra en la factura ${ordenContextoData.facturas?.map((f) => f.numero).join(', ')}.`
                      : `La Orden #${ordenContextoData.orden_trabajo_fisica} tiene equipos que aún no están en FINALIZADO. El sistema rechazará la factura hasta completarlos.`
                  : 'Cargando datos de la orden vinculada…'}
              </p>
              {ordenContextoData?.tope && (
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  Proforma {ordenContextoData.tope.proforma}:{' '}
                  {fmtMoneda(ordenContextoData.tope.valor)} · Facturado{' '}
                  {fmtMoneda(ordenContextoData.tope.facturado)} ·{' '}
                  {ordenContextoData.tope.pendiente > 0
                    ? `Pendiente ${fmtMoneda(ordenContextoData.tope.pendiente)}`
                    : 'Ya está facturada por completo'}
                </p>
              )}
              {contextoOrdenFacturable && (
                <p className="mt-1 text-xs text-emerald-700">
                  Use "Registrar manual" para precargar el detalle con los
                  equipos de la orden, o "Importar XML" para absorber el
                  comprobante del sistema financiero.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={limpiarContextoOrden}
            title="Quitar contexto de orden"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
              contextoOrdenFacturable
                ? 'text-emerald-700 hover:bg-emerald-100'
                : 'text-amber-700 hover:bg-amber-100'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-slate-700 text-white">
              <th className="px-3 py-2 text-left font-semibold">Factura</th>
              <th className="px-3 py-2 text-left font-semibold">Cliente</th>
              <th className="px-3 py-2 text-left font-semibold">Emisión</th>
              <th className="px-3 py-2 text-left font-semibold">Vencimiento</th>
              <th className="px-3 py-2 text-right font-semibold">Total</th>
              <th className="px-3 py-2 text-right font-semibold">Saldo</th>
              <th className="px-3 py-2 text-right font-semibold">
                Retenciones
              </th>
              <th className="px-3 py-2 text-left font-semibold">Estado</th>
              <th className="px-3 py-2 text-left font-semibold">Origen</th>
              <th className="px-3 py-2 text-left font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filtradas.map((f) => (
              <tr
                key={f.id}
                onClick={() => navigate(`/financiero/facturas/${f.id}`)}
                className="cursor-pointer border-b border-slate-200 transition-colors even:bg-slate-50 hover:bg-slate-100"
              >
                <td className="px-3 py-2 font-mono text-xs font-semibold">
                  {f.numero}
                </td>
                <td className="px-3 py-2">{f.cliente?.nombre || '—'}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {fmtFecha(f.fecha_emision)}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {fmtFecha(f.fecha_vencimiento)}
                </td>
                <td className="px-3 py-2 text-right font-semibold">
                  {fmtMoneda(f.total)}
                </td>
                <td
                  className={`px-3 py-2 text-right font-semibold ${
                    f.saldo > 0.005 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {fmtMoneda(f.saldo)}
                </td>
                <td
                  className="px-3 py-2 text-right"
                  title={`IVA ${fmtMoneda(f.retencion_iva)}${
                    f.porcentaje_retencion_iva > 0
                      ? ` (${f.porcentaje_retencion_iva}%)`
                      : ''
                  } · Renta ${fmtMoneda(f.retencion_renta)}${
                    f.porcentaje_retencion_renta > 0
                      ? ` (${f.porcentaje_retencion_renta}%)`
                      : ''
                  }`}
                >
                  {f.retencion_iva + f.retencion_renta > 0.005 ? (
                    <span className="font-semibold text-rose-700">
                      {fmtMoneda(f.retencion_iva + f.retencion_renta)}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <span className={badgeClass(ESTADO_FACTURA_STYLE[f.estado])}>
                    {ESTADO_FACTURA_LABEL[f.estado] || f.estado}
                  </span>
                  {f.estado_cartera === 'VENCIDA' && (
                    <span className={`ml-1 ${badgeClass('border-red-300 bg-red-100 text-red-700')}`}>
                      +{f.dias_vencida}d
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {f.ruta_xml ? (
                    <span className={badgeClass('border-emerald-300 bg-emerald-100 text-emerald-800')}>
                      XML
                    </span>
                  ) : (
                    <span className={badgeClass('border-slate-300 bg-slate-100 text-slate-700')}>
                      Manual
                    </span>
                  )}
                  {f.orden_trabajo && (
                    <span
                      className={`ml-1 ${badgeClass('border-sky-300 bg-sky-100 text-sky-800')}`}
                      title={`Vincular a la Orden de Trabajo #${f.orden_trabajo.orden_trabajo_fisica}`}
                    >
                      Orden #{f.orden_trabajo.orden_trabajo_fisica}
                    </span>
                  )}
                  {!!f.ordenes_extra?.length && (
                    <span
                      className={`ml-1 ${badgeClass('border-sky-300 bg-sky-100 text-sky-800')}`}
                      title={`También cobra: ${f.ordenes_extra.map((e) => `#${e.orden.orden_trabajo_fisica}`).join(', ')}`}
                    >
                      +{f.ordenes_extra.length}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/financiero/facturas/${f.id}`);
                      }}
                      title="Ver detalle y cobros"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-muted-foreground hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" /> Detalle
                    </button>
                    {esAdmin && (
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const motivo = await pedirMotivo({
                            title: 'Eliminar factura',
                            message: `¿Eliminar la factura ${f.numero}? Se eliminarán sus pagos, notas de entrega y compensaciones.`,
                            confirmLabel: 'Eliminar',
                          });
                          if (!motivo) return;
                          eliminar.mutate({ id: f.id, motivo });
                        }}
                        title="Eliminar factura"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {filtradas.length === 0 && (
              <tr>
                <td colSpan={10} className="px-3 py-6 text-center text-muted-foreground">
                  {hayFiltros
                    ? 'No hay facturas que coincidan con los filtros.'
                    : 'Sin facturas registradas.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {facturas.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {filtradas.length} de {facturas.length} facturas
        </p>
      )}

      {tipoModal === 'elegir' && (
        <ModalElegirModoFactura
          ordenFisica={ordenContextoData?.orden_trabajo_fisica}
          clienteNombre={ordenContextoData?.cliente?.nombre}
          montoComprobante={
            !ordenContextoData?.facturas?.length &&
            ordenContextoData?.monto_comprobante != null
              ? Number(ordenContextoData.monto_comprobante)
              : null
          }
          comprobanteRuta={ordenContextoData?.comprobante_ruta}
          montoSinIva={
            !ordenContextoData?.facturas?.length &&
            ordenContextoData?.condicion_pago === 'CREDITO' &&
            ordenContextoData?.monto_sin_iva != null
              ? Number(ordenContextoData.monto_sin_iva)
              : null
          }
          onElegir={(modo) => setTipoModal(modo)}
          onClose={() => setTipoModal(null)}
        />
      )}
      {tipoModal === 'xml' && (
        <ModalImportarXml
          clientes={clientes}
          clienteInicial={clienteContext ?? ordenContextoData?.cliente?.id ?? undefined}
          ordenId={ordenContext ?? undefined}
          ordenFisica={ordenContextoData?.orden_trabajo_fisica}
          agrupables={ordenContextoData?.agrupables}
          onClose={() => setTipoModal(null)}
          onImportado={() => {
            setTipoModal(null);
            queryClient.invalidateQueries({ queryKey: ['facturas'] });
            limpiarContextoOrden();
          }}
        />
      )}
      {tipoModal === 'manual' && (
        <ModalFacturaManual
          clientes={clientes}
          clienteInicial={clienteContext ?? ordenContextoData?.cliente?.id ?? undefined}
          ordenId={ordenContext ?? undefined}
          ordenFisica={ordenContextoData?.orden_trabajo_fisica}
          equiposIniciales={ordenContextoData?.equipos}
          agrupables={ordenContextoData?.agrupables}
          montoComprobante={
            !ordenContextoData?.facturas?.length &&
            ordenContextoData?.monto_comprobante != null
              ? Number(ordenContextoData.monto_comprobante)
              : null
          }
          comprobanteRuta={ordenContextoData?.comprobante_ruta}
          comprobanteNombre={ordenContextoData?.comprobante_nombre}
          onClose={() => setTipoModal(null)}
          onCreada={() => {
            setTipoModal(null);
            queryClient.invalidateQueries({ queryKey: ['facturas'] });
            limpiarContextoOrden();
          }}
        />
      )}
    </div>
  );
}

// ===========================================================================
// Elección de modo al llegar con el contexto de una orden
// (p. ej. desde la notificación "lista para facturar"): registrar manual o
// extraer los datos del XML de la factura electrónica.
// ===========================================================================

function ModalElegirModoFactura({
  ordenFisica,
  clienteNombre,
  montoComprobante,
  comprobanteRuta,
  montoSinIva,
  onElegir,
  onClose,
}: {
  ordenFisica?: string;
  clienteNombre?: string;
  montoComprobante?: number | null;
  comprobanteRuta?: string | null;
  montoSinIva?: number | null;
  onElegir: (modo: 'manual' | 'xml') => void;
  onClose: () => void;
}) {
  const monto =
    montoComprobante != null && Number(montoComprobante) > 0
      ? Number(montoComprobante)
      : null;

  return (
    <ModalShell titulo="Facturar la orden" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          La Orden #{ordenFisica ?? '—'}
          {clienteNombre ? ` de ${clienteNombre}` : ''} está lista para
          facturar. ¿Cómo desea registrar la factura?
        </p>

        {monto == null && montoSinIva != null && montoSinIva > 0 && (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Pago pendiente (crédito) — monto sin IVA{' '}
            <span className="font-semibold">{fmtMoneda(montoSinIva)}</span>.
            El comprobante lo registrará Recepción cuando el cliente pague.
          </p>
        )}

        {monto != null && (
          <p className="rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900">
            Registro de pago registrado — monto{' '}
            <span className="font-semibold">{fmtMoneda(monto)}</span>
            {comprobanteRuta && (
              <>
                {' · '}
                <a
                  href={comprobanteRuta}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-sky-700"
                >
                  Ver comprobante de pago
                </a>
              </>
            )}
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onElegir('manual')}
            className="flex flex-col items-start gap-2 rounded-xl border-2 border-slate-200 bg-white p-4 text-left transition-colors hover:border-primary hover:bg-primary/5"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Plus className="h-5 w-5" />
            </span>
            <span className="font-semibold text-foreground">
              Registrar manual
            </span>
            <span className="text-xs text-muted-foreground">
              Registre la factura a mano. El detalle se precarga con los equipos
              de la orden y el monto del comprobante.
            </span>
          </button>

          <button
            type="button"
            onClick={() => onElegir('xml')}
            className="flex flex-col items-start gap-2 rounded-xl border-2 border-slate-200 bg-white p-4 text-left transition-colors hover:border-sky-500 hover:bg-sky-50"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-100 text-sky-700">
              <UploadCloud className="h-5 w-5" />
            </span>
            <span className="font-semibold text-foreground">
              Extraer desde XML
            </span>
            <span className="text-xs text-muted-foreground">
              Suba el XML de la factura electrónica y el sistema absorbe número,
              cliente, subtotal, IVA, total y retención.
            </span>
          </button>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-muted-foreground hover:bg-slate-50"
          >
            Ahora no
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

// ===========================================================================
// Importar XML (Fase B)
// ===========================================================================

function ModalImportarXml({
  clientes,
  clienteInicial,
  ordenId,
  ordenFisica,
  agrupables = [],
  onClose,
  onImportado,
}: {
  clientes: ClienteOption[];
  clienteInicial?: number;
  ordenId?: number;
  ordenFisica?: string;
  agrupables?: OrdenAgrupable[];
  onClose: () => void;
  onImportado: () => void;
}) {
  const [extras, setExtras] = useState<number[]>(() =>
    agrupables.filter((o) => o.adicional).map((o) => o.id),
  );
  const [archivo, setArchivo] = useState<File | null>(null);
  const [clienteId, setClienteId] = useState<number | ''>(clienteInicial ?? '');
  const [plazo, setPlazo] = useState(30);
  const { toast } = useToast();
  const { alert } = useAlert();
  const queryClient = useQueryClient();

  const importar = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('file', archivo as File);
      fd.append('cliente_id', String(clienteId));
      fd.append('plazo_dias', String(plazo));
      if (ordenId !== undefined) {
        fd.append('orden_trabajo_id', String(ordenId));
        if (extras.length) fd.append('ordenes_extra', extras.join(','));
      }
      const res = await api.post('/facturacion/facturas/importar-xml', fd);
      return res.data;
    },
    onSuccess: (factura) => {
      toast({
        message: `Factura ${factura.numero} importada correctamente desde el XML.`,
      });
      queryClient.invalidateQueries({ queryKey: ['facturas'] });
      queryClient.removeQueries({ queryKey: ['orden-factura-contexto'] });
      onImportado();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo importar el XML de la factura.',
      });
    },
  });

  const invalido = !archivo || clienteId === '';

  return (
    <ModalShell titulo="Importar factura desde XML" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Suba el XML de la factura electrónica generado por el sistema de la
          encargada financiera. El sistema extrae número, clave de acceso,
          cliente, fechas, subtotal, IVA, total, el detalle de ítems y, si el
          XML trae la sección{' '}
          <span className="font-mono">&lt;retenciones&gt;</span>, las
          retenciones de IVA y RENTA (se descuentan del saldo por cobrar).
        </p>
        {ordenId !== undefined && (
          <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            La factura quedará vinculada a la Orden #{ordenFisica ?? ordenId}.
          </p>
        )}
        <OrdenesAgrupables ordenes={agrupables} elegidas={extras} onChange={setExtras} />
        <div>
          <label className={labelCls}>Archivo XML *</label>
          <input
            type="file"
            accept=".xml,text/xml"
            onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            className={`${inputCls} file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-medium`}
          />
          {archivo && (
            <p className="mt-1 text-xs text-muted-foreground">
              {archivo.name} ({(archivo.size / 1024).toFixed(1)} KB)
            </p>
          )}
        </div>
        <div>
          <label className={labelCls}>Cliente (cuenta interna) *</label>
          <select
            className={inputCls}
            value={clienteId}
            onChange={(e) =>
              setClienteId(e.target.value ? Number(e.target.value) : '')
            }
          >
            <option value="">Seleccione un cliente…</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
          <AvisoDatosCliente faltan={faltantesDe(clientes, clienteId)} />
        </div>
        <div>
          <label className={labelCls}>Plazo de crédito (días)</label>
          <select
            className={inputCls}
            value={plazo}
            onChange={(e) => setPlazo(Number(e.target.value))}
          >
            {PLAZOS_CREDITO.map((p) => (
              <option key={p} value={p}>
                {p} días
              </option>
            ))}
          </select>
          {plazo > 30 && (
            <p className="mt-1 text-xs text-amber-700">
              Requiere la aprobación del Director (Créditos).
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-muted-foreground hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={invalido || importar.isPending}
            onClick={() => importar.mutate()}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {importar.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Importar y absorber datos
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

// ===========================================================================
// Alta manual
// ===========================================================================

interface FilaDetalle {
  concepto: string;
  cantidad: number;
  precio: number;
  /** Equipo que cobra la línea, cuando la factura sale de una orden. */
  equipo_recepcion_id?: number;
}

function ModalFacturaManual({
  clientes,
  clienteInicial,
  ordenId,
  ordenFisica,
  equiposIniciales,
  agrupables = [],
  montoComprobante,
  comprobanteRuta,
  comprobanteNombre,
  onClose,
  onCreada,
}: {
  clientes: ClienteOption[];
  clienteInicial?: number;
  ordenId?: number;
  ordenFisica?: string;
  equiposIniciales?: Array<{ id: number; equipo_descripcion: string }>;
  agrupables?: OrdenAgrupable[];
  /** Monto registrado en el comprobante de entrega (Servicio al Cliente). */
  montoComprobante?: number | null;
  comprobanteRuta?: string | null;
  comprobanteNombre?: string | null;
  onClose: () => void;
  onCreada: () => void;
}) {
  // RF-21: las órdenes adicionales del mismo trabajo vienen ya marcadas.
  const [extras, setExtras] = useState<number[]>(() =>
    agrupables.filter((o) => o.adicional).map((o) => o.id),
  );
  const ordenesElegidas = agrupables.filter((o) => extras.includes(o.id));
  const equiposDisponibles = [
    ...(equiposIniciales ?? []),
    ...ordenesElegidas.flatMap((o) => o.equipos),
  ];
  // Los comprobantes de todas las órdenes que entran en la factura.
  const sumaComprobantes =
    Number(montoComprobante ?? 0) +
    ordenesElegidas.reduce((s, o) => s + Number(o.monto_comprobante ?? 0), 0);
  const montoBase = sumaComprobantes > 0 ? Math.round(sumaComprobantes * 100) / 100 : null;
  const [numero, setNumero] = useState('');
  const [clienteId, setClienteId] = useState<number | ''>(clienteInicial ?? '');
  const [fecha, setFecha] = useState(fechaHoy);
  const [plazo, setPlazo] = useState(30);
  const [iva, setIva] = useState('');
  const [retPct, setRetPct] = useState('0');
  const [retMonto, setRetMonto] = useState('0');
  const [notas, setNotas] = useState('');
  const [filas, setFilas] = useState<FilaDetalle[]>(() => {
    if (equiposDisponibles.length > 0) {
      return equiposDisponibles.map((eq) => ({
        concepto: eq.equipo_descripcion,
        cantidad: 1,
        precio: 0,
        equipo_recepcion_id: eq.id,
      }));
    }
    if (montoBase != null) {
      return [{ concepto: 'Servicios de calibración', cantidad: 1, precio: montoBase }];
    }
    return [{ concepto: '', cantidad: 1, precio: 0 }];
  });
  const { toast } = useToast();
  const { alert } = useAlert();
  const queryClient = useQueryClient();

  const subtotal = filas.reduce((s, f) => s + f.cantidad * f.precio, 0);
  const ivaN = iva === '' ? 0 : Number(iva);
  const total = subtotal + (Number.isNaN(ivaN) ? 0 : ivaN);
  // Retención de IVA: se descuenta del saldo por cobrar (el cliente retiene
  // al pagar). Al elegir un % se calcula automáticamente sobre el IVA.
  const retN = retMonto === '' ? 0 : Number(retMonto);
  const retValido = Number.isFinite(retN) && retN >= 0 ? retN : 0;
  const netoPorCobrar = Math.max(0, total - retValido);
  // Retención calculada para el % elegido: % × IVA (referencia al digitar).
  const retAuto =
    Math.round((Number.isNaN(ivaN) ? 0 : ivaN) * (Number(retPct) / 100) * 100) /
    100;

  const aplicarRetPct = (pct: number) => {
    setRetPct(String(pct));
    if (pct > 0) {
      const base = Number.isNaN(ivaN) ? 0 : ivaN;
      setRetMonto(String(Math.round(base * (pct / 100) * 100) / 100));
    } else {
      setRetMonto('0');
    }
  };

  const actualizarFila = (i: number, campo: keyof FilaDetalle, valor: string | number) => {
    setFilas((prev) => prev.map((f, idx) => (idx === i ? { ...f, [campo]: valor } : f)));
  };

  const crear = useMutation({
    mutationFn: async () => {
      const res = await api.post('/facturacion/facturas', {
        numero: numero.trim() || undefined,
        cliente_id: Number(clienteId),
        orden_trabajo_id: ordenId,
        ordenes_extra: extras.length ? extras : undefined,
        fecha_emision: fecha,
        plazo_dias: plazo,
        subtotal,
        iva: Number.isNaN(ivaN) ? 0 : ivaN,
        total,
        retencion_iva: retValido,
        porcentaje_retencion_iva: Number(retPct) || 0,
        notas: notas.trim() || undefined,
        detalle: filas
          .filter((f) => f.concepto.trim())
          .map((f) => ({
            concepto: f.concepto,
            cantidad: f.cantidad,
            precio_unitario: f.precio,
            equipo_recepcion_id: f.equipo_recepcion_id,
          })),
      });
      return res.data;
    },
    onSuccess: () => {
      toast({ message: 'Factura registrada correctamente.' });
      queryClient.invalidateQueries({ queryKey: ['facturas'] });
      queryClient.removeQueries({ queryKey: ['orden-factura-contexto'] });
      onCreada();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message || 'No se pudo registrar la factura.',
      });
    },
  });

  const invalido = clienteId === '' || filas.every((f) => !f.concepto.trim());

  // RF-01: de una orden solo se pueden cobrar sus equipos. Los que se quitaron
  // (porque van en otra factura) se pueden volver a agregar.
  const nombreEquipo = (id: number) =>
    equiposDisponibles.find((e) => e.id === id)?.equipo_descripcion;
  const equiposQuitados = equiposDisponibles.filter(
    (e) => !filas.some((f) => f.equipo_recepcion_id === e.id),
  );

  // Marcar una orden agrega sus equipos al detalle; desmarcarla los quita.
  const elegirOrdenes = (ids: number[]) => {
    const agregadas = agrupables.filter((o) => ids.includes(o.id) && !extras.includes(o.id));
    const fuera = new Set(
      agrupables
        .filter((o) => extras.includes(o.id) && !ids.includes(o.id))
        .flatMap((o) => o.equipos.map((e) => e.id)),
    );
    setFilas((prev) => [
      ...prev.filter((f) => f.equipo_recepcion_id === undefined || !fuera.has(f.equipo_recepcion_id)),
      ...agregadas.flatMap((o) =>
        o.equipos.map((e) => ({
          concepto: e.equipo_descripcion,
          cantidad: 1,
          precio: 0,
          equipo_recepcion_id: e.id,
        })),
      ),
    ]);
    setExtras(ids);
  };

  return (
    <ModalShell titulo="Registrar factura manualmente" onClose={onClose}>
      <div className="space-y-4">
        {ordenId !== undefined && (
          <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            La factura quedará vinculada a la Orden #{ordenFisica ?? ordenId}.
            {equiposIniciales && equiposIniciales.length > 0
              ? ' El detalle se precargó con los equipos de la orden (ajuste precios si corresponde).'
              : ''}
          </p>
        )}
        <OrdenesAgrupables ordenes={agrupables} elegidas={extras} onChange={elegirOrdenes} />
        {montoBase != null && (
          <div className="rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium">
                  Comprobante de entrega registrado por Servicio al Cliente
                </p>
                <p className="text-sky-800">
                  Monto: <span className="font-semibold">{fmtMoneda(montoBase)}</span>
                  {comprobanteRuta && (
                    <>
                      {' · '}
                      <a
                        href={comprobanteRuta}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 underline hover:text-sky-700"
                      >
                        Ver comprobante de pago
                        {comprobanteNombre ? ` (${comprobanteNombre})` : ''}
                      </a>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setFilas((prev) => {
                    if (!equiposIniciales?.length) {
                      return [{ concepto: 'Servicios de calibración', cantidad: 1, precio: montoBase }];
                    }
                    // Se reparte entre los equipos, en centavos para que sume exacto.
                    const centavos = Math.round(montoBase * 100);
                    const parte = Math.floor(centavos / prev.length);
                    return prev.map((f, i) => ({
                      ...f,
                      precio: (i === prev.length - 1 ? centavos - parte * i : parte) / 100,
                    }));
                  })
                }
                className="shrink-0 rounded-md border border-sky-400 bg-white px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
              >
                Usar monto como total
              </button>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Número (opcional)</label>
            <input
              className={inputCls}
              placeholder="Se genera FAC-2026-NNNN si se omite"
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Cliente *</label>
            <select
              className={inputCls}
              value={clienteId}
              onChange={(e) =>
                setClienteId(e.target.value ? Number(e.target.value) : '')
              }
            >
              <option value="">Seleccione un cliente…</option>
              {clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
            <AvisoDatosCliente faltan={faltantesDe(clientes, clienteId)} />
          </div>
          <div>
            <label className={labelCls}>Fecha de emisión</label>
            <CampoFecha
              className={inputCls}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Plazo de crédito</label>
            <select
              className={inputCls}
              value={plazo}
              onChange={(e) => setPlazo(Number(e.target.value))}
            >
              {PLAZOS_CREDITO.map((p) => (
                <option key={p} value={p}>
                  {p} días
                </option>
              ))}
            </select>
            {plazo > 30 && (
              <p className="mt-1 text-xs text-amber-700">
                Requiere la aprobación del Director (Créditos).
              </p>
            )}
          </div>
        </div>

        {/* Detalle */}
        <div>
          <label className={labelCls}>Detalle de ítems *</label>
          <div className="mt-1 overflow-x-auto rounded-md border border-slate-300">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-slate-100 text-slate-600">
                  <th className="px-2 py-1.5 text-left font-semibold">Concepto</th>
                  <th className="w-20 px-2 py-1.5 text-right font-semibold">Cant.</th>
                  <th className="w-32 px-2 py-1.5 text-right font-semibold">P. Unitario</th>
                  <th className="w-32 px-2 py-1.5 text-right font-semibold">Total</th>
                  <th className="w-10 px-2 py-1.5"></th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f, i) => (
                  <tr key={i} className="border-t border-slate-200">
                    <td className="px-2 py-1">
                      <input
                        className={`${inputCls} border-transparent focus:border-primary`}
                        placeholder="Concepto del servicio"
                        value={f.concepto}
                        onChange={(e) => actualizarFila(i, 'concepto', e.target.value)}
                      />
                      {f.equipo_recepcion_id !== undefined && (
                        <span className="block px-2.5 text-[11px] text-muted-foreground">
                          Equipo de la orden: {nombreEquipo(f.equipo_recepcion_id)}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        min={1}
                        className={`${inputCls} border-transparent text-right focus:border-primary`}
                        value={f.cantidad}
                        readOnly={f.equipo_recepcion_id !== undefined}
                        onChange={(e) =>
                          actualizarFila(i, 'cantidad', Number(e.target.value))
                        }
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        className={`${inputCls} border-transparent text-right focus:border-primary`}
                        value={f.precio}
                        onChange={(e) =>
                          actualizarFila(i, 'precio', Number(e.target.value))
                        }
                      />
                    </td>
                    <td className="px-2 py-1 text-right font-semibold">
                      {fmtMoneda(f.cantidad * f.precio)}
                    </td>
                    <td className="px-2 py-1">
                      <button
                        type="button"
                        onClick={() =>
                          setFilas((prev) => prev.filter((_, idx) => idx !== i))
                        }
                        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            {equiposQuitados.map((eq) => (
              <button
                key={eq.id}
                type="button"
                onClick={() =>
                  setFilas((prev) => [
                    ...prev,
                    {
                      concepto: eq.equipo_descripcion,
                      cantidad: 1,
                      precio: 0,
                      equipo_recepcion_id: eq.id,
                    },
                  ])
                }
                className="mt-1 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-muted-foreground hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" /> {eq.equipo_descripcion}
              </button>
            ))}
            {!equiposIniciales?.length && (
              <button
                type="button"
                onClick={() =>
                  setFilas((prev) => [...prev, { concepto: '', cantidad: 1, precio: 0 }])
                }
                className="mt-1 inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-muted-foreground hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" /> Agregar ítem
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className={labelCls}>Subtotal</label>
            <div className="mt-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-right font-semibold">
              {fmtMoneda(subtotal)}
            </div>
          </div>
          <div>
            <label className={labelCls}>IVA</label>
            <input
              type="number"
              min={0}
              step="0.01"
              className={inputCls}
              placeholder="0,00"
              value={iva}
              onChange={(e) => setIva(e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Total</label>
            <div className="mt-1 rounded-md border border-slate-300 bg-slate-100 px-2.5 py-1.5 text-right font-bold">
              {fmtMoneda(total)}
            </div>
          </div>
        </div>

        {/* Retención de IVA (Ecuador) */}
        <div className="rounded-md border border-rose-200 bg-rose-50 p-3">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-rose-700">
            Retención de IVA — se descuenta del saldo por cobrar
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={labelCls}>% Retención</label>
              <select
                className={inputCls}
                value={retPct}
                onChange={(e) => aplicarRetPct(Number(e.target.value))}
              >
                <option value="0">Sin retención</option>
                <option value="10">10% (bienes, C.E.)</option>
                <option value="20">20% (servicios, C.E.)</option>
                <option value="30">30% (bienes/servicios)</option>
                <option value="70">70% (servicios/consultoría)</option>
                <option value="100">100% (persona natural)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Monto retenido</label>
              <input
                type="number"
                min={0}
                step="0.01"
                className={inputCls}
                value={retMonto}
                onChange={(e) => setRetMonto(e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Neto por cobrar</label>
              <div className="mt-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 text-right font-bold text-emerald-700">
                {fmtMoneda(netoPorCobrar)}
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-rose-600">
            Al elegir un % se calcula automáticamente:{' '}
            {retPct}% × IVA {fmtMoneda(Number.isNaN(ivaN) ? 0 : ivaN)} ={' '}
            {fmtMoneda(retAuto)}. Ajuste el monto si el comprobante difiere.
          </p>
        </div>

        <div>
          <label className={labelCls}>Notas</label>
          <textarea
            className={`${inputCls} min-h-[60px]`}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-muted-foreground hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={invalido || crear.isPending}
            onClick={() => crear.mutate()}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {crear.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Guardar factura
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

// ===========================================================================
// Shell genérico de modales
// ===========================================================================

function ModalShell({
  titulo,
  onClose,
  children,
}: {
  titulo: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 py-10">
      <div className="w-[95vw] max-w-3xl rounded-xl border border-border bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h3 className="text-base font-semibold">{titulo}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
