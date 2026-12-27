// Proformas — entidad formal vinculable a las órdenes de trabajo
// (flujograma: "se vincula el código de la proforma"). Página compartida
// por el módulo financiero (/financiero/proformas) y la recepción de
// equipos (/administrativo/proformas): ambas pueden crear, editar el estado
// y eliminar según el nivel de permiso (4 creación/actualización, 5
// eliminación).

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  FileSignature,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import api from '../../../core/api/axios';
import ProformaFormModal, {
  type ClienteProforma,
  type NuevaProforma,
} from '../components/ProformaFormModal';
import FirmarProformaModal, { ROL_FIRMA_LABEL } from '../components/FirmarProformaModal';
import type { AdicionalesDeOrden } from '../../administrativo/components/ProformasAdicionales';
import BotonEnviarCorreo from '../../../shared/components/molecules/BotonEnviarCorreo';
import FirmaFisica, { useFirmaFisica } from '../../../shared/components/molecules/FirmaFisica';
import {
  detalleItem,
  generarProformaPdf,
  type ItemProforma,
  type ProformaPdfDatos,
  type RolFirmaProforma,
} from '../../../shared/utils/proformaPdf';
import { mostrarPdf, prepararVentanaPdf } from '../../../shared/utils/notaEntregaPdf';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import { esUsuarioAdministrador, tienePermiso } from '../../../shared/utils/auth';
import { buildFileUrl } from '../../../shared/utils/backendUrl';
import {
  ESTADO_PROFORMA_LABEL,
  fmtFecha,
  fmtMoneda,
  inputCls,
  labelCls,
  rangoParaPeriodo,
} from './financieroUtils';
import {
  BarraFiltrosFinanciero,
  FILTROS_INICIALES,
  type FiltrosFinanciero,
} from '../components/BarraFiltrosFinanciero';

interface ClienteOption {
  id: number;
  nombre: string;
}

interface Proforma {
  id: number;
  numero: string;
  cliente_id: number;
  cliente: ClienteOption;
  fecha_emision: string;
  monto: number;
  estado: string;
  observaciones: string | null;
  archivo: string | null;
  archivo_nombre: string | null;
  representante: string | null;
  direccion: string | null;
  ruc: string | null;
  telefono: string | null;
  fax: string | null;
  email: string | null;
  iva_porcentaje: number | null;
  subtotal: number | null;
  iva: number | null;
  firma_servicio_cliente: string | null;
  firma_jefe_sec: string | null;
  updatedAt: string;
  codigo_verificacion: string;
  firmas: {
    id: number;
    rol: RolFirmaProforma;
    certificado_titular: string;
    createdAt: string;
  }[];
  items: (ItemProforma & { id: number })[];
  ordenes_trabajo: { id: number; orden_trabajo_fisica: string }[];
  /** RF-21: en una adicional, la orden donde se pidió el equipo extra. */
  orden_original?: { id: number; orden_trabajo_fisica: string } | null;
}

// Segmentos de estado de la proforma para la barra de filtros.
const OPCIONES_ESTADO_PROFORMA: { id: string; label: string }[] = [
  { id: 'todos', label: 'Todas' },
  { id: 'vigentes', label: 'Vigentes' },
  { id: 'vencidas', label: 'Vencidas' },
  { id: 'canceladas', label: 'Canceladas' },
];

/** Estado de proforma incluido en cada segmento (EMITIDA/ACEPTADA = vigente). */
function estadoProformaEnSegmento(estado: string, segmento: string): boolean {
  switch (segmento) {
    case 'vigentes':
      return estado === 'EMITIDA' || estado === 'ACEPTADA';
    case 'vencidas':
      return estado === 'VENCIDA';
    case 'canceladas':
      return estado === 'CANCELADA';
    default:
      return true;
  }
}

export default function ProformasPage() {
  const [busqueda, setBusqueda] = useState('');
  const [modalAbierto, setModalAbierto] = useState(false);
  const [editando, setEditando] = useState<Proforma | null>(null);
  // Filtros de la lista: estado (Todas/Vigentes/Vencidas/Canceladas) + rango
  // de fechas. Por defecto no ocultan nada.
  const [filtros, setFiltros] = useState<FiltrosFinanciero>(FILTROS_INICIALES);
  const hayFiltros =
    filtros.estado !== 'todos' ||
    filtros.periodo !== 'todos' ||
    busqueda.trim() !== '';
  // Deep link: el N° proforma del detalle de una orden (VistaDetalleOrden)
  // navega a esta pestaña con ?proforma=<id>; el detalle se abre al cargar.
  const [searchParams, setSearchParams] = useSearchParams();
  const proformaParam = searchParams.get('proforma');
  const [detalleId, setDetalleId] = useState<number | null>(null);
  const { alert, pedirMotivo } = useAlert();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  // Las proformas se gestionan desde dos módulos: 'Gestion Financiera'
  // (módulo financiero) y 'Recepcion Equipos' (recepción de equipos). La
  // visibilidad de las acciones sigue el esquema de niveles del backend:
  // 4 creación/actualización, 5 eliminación (además del grupo Administrador).
  const esAdmin = esUsuarioAdministrador();
  const puedeCrear =
    esAdmin ||
    tienePermiso('Gestion Financiera', 4) ||
    tienePermiso('Recepcion Equipos', 4);
  const puedeEliminar =
    esAdmin ||
    tienePermiso('Gestion Financiera', 5) ||
    tienePermiso('Recepcion Equipos', 5);

  const { data: proformas = [], isLoading } = useQuery<Proforma[]>({
    queryKey: ['proformas'],
    queryFn: async () => {
      const res = await api.get('/facturacion/proformas');
      return res.data;
    },
  });

  const { data: clientes = [] } = useQuery<ClienteProforma[]>({
    queryKey: ['clientes-opciones'],
    queryFn: async () => {
      const res = await api.get('/clientes-institucionales');
      return res.data;
    },
  });

  // RF-21: ?adicional=<orden> abre una proforma nueva enlazada a esa orden.
  const adicionalParam = searchParams.get('adicional');
  const { data: adicionalDe } = useQuery({
    queryKey: ['ordenes-adicionales', Number(adicionalParam)],
    queryFn: async () =>
      (await api.get<AdicionalesDeOrden>(`/facturacion/ordenes/${adicionalParam}/adicionales`)).data,
    enabled: !!adicionalParam,
  });
  const clienteAdicional = clientes.find((c) => c.id === adicionalDe?.raiz.cliente_id);
  const adicional =
    adicionalParam && adicionalDe && clienteAdicional && puedeCrear
      ? { orden: adicionalDe.raiz.orden_trabajo_fisica, cliente: clienteAdicional }
      : undefined;
  const cerrarNueva = () => {
    setModalAbierto(false);
    if (adicionalParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('adicional');
      setSearchParams(next, { replace: true });
    }
  };

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const rango =
      filtros.periodo === 'todos'
        ? {}
        : rangoParaPeriodo(filtros.periodo, filtros.fechaInicio, filtros.fechaFin);

    return proformas.filter((p) => {
      // 1) Estado (Todas / Vigentes / Vencidas / Canceladas)
      if (!estadoProformaEnSegmento(p.estado, filtros.estado)) return false;

      // 2) Rango de fechas sobre fecha_emision ('YYYY-MM-DD').
      if (rango.desde || rango.hasta) {
        const fecha = p.fecha_emision?.slice(0, 10);
        if (!fecha) return false;
        if (rango.desde && fecha < rango.desde) return false;
        if (rango.hasta && fecha > rango.hasta) return false;
      }

      // 3) Búsqueda de texto
      if (q) {
        return (
          p.numero.toLowerCase().includes(q) ||
          (p.cliente?.nombre ?? '').toLowerCase().includes(q) ||
          p.estado.toLowerCase().includes(q)
        );
      }

      return true;
    });
  }, [proformas, busqueda, filtros]);

  // Abre el detalle de la proforma indicada en la URL (?proforma=<id>), usado
  // como enlace desde el detalle de las órdenes de trabajo.
  useEffect(() => {
    if (!proformaParam) return;
    const pid = Number(proformaParam);
    if (
      Number.isInteger(pid) &&
      pid > 0 &&
      proformas.some((p) => p.id === pid)
    ) {
      setDetalleId(pid);
    }
  }, [proformaParam, proformas]);

  const cerrarDetalle = () => {
    setDetalleId(null);
    if (proformaParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('proforma');
      setSearchParams(next, { replace: true });
    }
  };

  const proformaDetalle =
    detalleId !== null
      ? proformas.find((p) => p.id === detalleId) ?? null
      : null;

  const crearMutation = useMutation({
    mutationFn: async ({ items, archivo, ...campos }: NuevaProforma) => {
      const fd = new FormData();
      Object.entries(campos).forEach(([clave, valor]) => {
        if (valor !== undefined && valor !== '') fd.append(clave, String(valor));
      });
      fd.append('items', JSON.stringify(items));
      if (archivo) fd.append('archivo', archivo);
      const res = await api.post('/facturacion/proformas', fd);
      return res.data as Proforma;
    },
    onSuccess: (creada) => {
      toast({ message: `Proforma ${creada.numero} creada correctamente.` });
      cerrarNueva();
      queryClient.invalidateQueries({ queryKey: ['ordenes-adicionales'] });
      // Se abre su detalle para generar el PDF de inmediato.
      queryClient.setQueryData<Proforma[]>(['proformas'], (previas = []) => [
        creada,
        ...previas,
      ]);
      setDetalleId(creada.id);
      queryClient.invalidateQueries({ queryKey: ['proformas'] });
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message: apiErr?.response?.data?.message || 'No se pudo crear la proforma.',
      });
    },
  });

  const editarMutation = useMutation({
    mutationFn: async ({
      id,
      motivo,
      datos: { items, archivo, ...campos },
    }: {
      id: number;
      motivo: string;
      datos: NuevaProforma;
    }) => {
      const fd = new FormData();
      Object.entries(campos).forEach(([clave, valor]) => {
        if (valor !== undefined && valor !== '') fd.append(clave, String(valor));
      });
      fd.append('items', JSON.stringify(items));
      if (archivo) fd.append('archivo', archivo);
      const res = await api.put(`/facturacion/proformas/${id}`, fd, { motivo });
      return res.data as Proforma;
    },
    onSuccess: (editada) => {
      toast({ message: `Proforma ${editada.numero} actualizada.` });
      setEditando(null);
      queryClient.setQueryData<Proforma[]>(['proformas'], (previas = []) =>
        previas.map((p) => (p.id === editada.id ? editada : p)),
      );
      setDetalleId(editada.id);
      queryClient.invalidateQueries({ queryKey: ['proformas'] });
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message: apiErr?.response?.data?.message || 'No se pudo actualizar la proforma.',
      });
    },
  });

  const handleEditar = (p: Proforma) => {
    cerrarDetalle();
    setEditando(p);
  };

  const guardarEdicion = async (id: number, datos: NuevaProforma) => {
    const motivo = await pedirMotivo({
      title: 'Editar proforma',
      message: proformas.find((p) => p.id === id)?.firmas?.length
        ? 'La proforma ya tiene firmas: al guardar se anulan y habrá que firmarla otra vez. Indique el motivo de la modificación.'
        : 'Indique el motivo de la modificación.',
      confirmLabel: 'Guardar cambios',
    });
    if (!motivo) return;
    editarMutation.mutate({ id, motivo, datos });
  };

  const cambiarEstado = useMutation({
    mutationFn: async ({ id, estado }: { id: number; estado: string }) => {
      const res = await api.patch(`/facturacion/proformas/${id}`, { estado });
      return res.data;
    },
    onSuccess: () => {
      toast({ message: 'Estado de la proforma actualizado.' });
      queryClient.invalidateQueries({ queryKey: ['proformas'] });
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message ||
          'No se pudo actualizar el estado de la proforma.',
      });
    },
  });

  const eliminar = useMutation({
    mutationFn: async ({ id, motivo }: { id: number; motivo: string }) => {
      await api.delete(`/facturacion/proformas/${id}`, { motivo });
      return id;
    },
    onSuccess: () => {
      toast({ message: 'Proforma eliminada.' });
      queryClient.invalidateQueries({ queryKey: ['proformas'] });
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message:
          apiErr?.response?.data?.message || 'No se pudo eliminar la proforma.',
      });
    },
  });

  const handleEliminar = async (p: Proforma) => {
    const motivo = await pedirMotivo({
      title: 'Eliminar proforma',
      message: `¿Eliminar la proforma ${p.numero}? Las órdenes que la referencian quedarán desvinculadas.`,
      confirmLabel: 'Eliminar',
    });
    if (!motivo) return;
    eliminar.mutate({ id: p.id, motivo });
  };

  if (isLoading) {
    return (
      <div className="flex h-64 items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando proformas…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Proformas</h1>
          <p className="text-sm text-muted-foreground">
            Cotizaciones previas del servicio, vinculables a las órdenes de
            trabajo.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              placeholder="Buscar proforma…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className={`${inputCls} pl-8`}
            />
          </div>
          {puedeCrear && (
            <button
              type="button"
              onClick={() => setModalAbierto(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Plus className="h-4 w-4" /> Nueva proforma
            </button>
          )}
        </div>
      </div>

      <BarraFiltrosFinanciero
        labelEstado="Estado"
        opcionesEstado={OPCIONES_ESTADO_PROFORMA}
        valores={filtros}
        onChange={setFiltros}
        busquedaActiva={busqueda.trim() !== ''}
        onLimpiarAdicional={() => setBusqueda('')}
      />

      <div className="overflow-x-auto rounded-lg border border-slate-300 bg-white">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-slate-700 text-white">
              <th className="px-3 py-2 text-left font-semibold">Número</th>
              <th className="px-3 py-2 text-left font-semibold">Cliente</th>
              <th className="px-3 py-2 text-left font-semibold">Fecha</th>
              <th className="px-3 py-2 text-right font-semibold">Monto</th>
              <th className="px-3 py-2 text-left font-semibold">Estado</th>
              <th className="px-3 py-2 text-left font-semibold">Órdenes vinculadas</th>
              <th className="px-3 py-2 text-left font-semibold">Archivo</th>
              <th className="px-3 py-2 text-left font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filtradas.map((p) => (
              <tr
                key={p.id}
                onClick={() => setDetalleId(p.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetalleId(p.id);
                  }
                }}
                tabIndex={0}
                title="Ver detalle de la proforma"
                className="cursor-pointer border-b border-slate-200 even:bg-slate-50 hover:bg-slate-100 focus:outline-none focus-visible:bg-slate-100"
              >
                <td className="px-3 py-2">
                  <button
                    type="button"
                    onClick={() => setDetalleId(p.id)}
                    title="Ver detalle de la proforma"
                    className="font-mono text-xs font-semibold text-foreground transition-colors hover:text-primary hover:underline"
                  >
                    {p.numero}
                    {p.orden_original && (
                      <span className="mt-0.5 block text-xs font-normal text-amber-700">
                        Adicional de OT #{p.orden_original.orden_trabajo_fisica}
                      </span>
                    )}
                  </button>
                </td>
                <td className="px-3 py-2">{p.cliente?.nombre || '—'}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {fmtFecha(p.fecha_emision)}
                </td>
                <td className="px-3 py-2 text-right font-semibold">
                  {fmtMoneda(p.monto)}
                </td>
                <td className="px-3 py-2">
                  {puedeCrear ? (
                    <select
                      value={p.estado}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        cambiarEstado.mutate({ id: p.id, estado: e.target.value })
                      }
                      className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-medium focus:outline-none"
                    >
                      {Object.entries(ESTADO_PROFORMA_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="inline-block rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
                      {ESTADO_PROFORMA_LABEL[p.estado] ?? p.estado}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {p.ordenes_trabajo.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {p.ordenes_trabajo.map((o) => (
                        <span
                          key={o.id}
                          className="inline-block rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700"
                        >
                          OT #{o.orden_trabajo_fisica}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {p.archivo ? (
                    <a
                      href={buildFileUrl(p.archivo) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      title={p.archivo_nombre || 'Ver archivo adjunto'}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100"
                    >
                      <Paperclip className="h-4 w-4" />
                    </a>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  {puedeCrear && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEditar(p);
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      title="Editar proforma"
                      className="mr-1.5 inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-slate-50 text-slate-600 transition-colors hover:bg-slate-100"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                  {puedeEliminar && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEliminar(p);
                      }}
                      title="Eliminar proforma"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-600 transition-colors hover:bg-red-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {filtradas.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                  {hayFiltros
                    ? 'No hay proformas que coincidan con los filtros.'
                    : 'Sin proformas registradas.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {proformas.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {filtradas.length} de {proformas.length} proformas
        </p>
      )}

      {(modalAbierto || adicional) && !isLoading && (
        <ProformaFormModal
          numerosExistentes={proformas.map((p) => p.numero)}
          clientes={clientes}
          firmantes={firmantesRecientes(proformas)}
          adicional={adicional}
          onClose={cerrarNueva}
          onSubmit={(payload) =>
            crearMutation.mutate(
              adicional
                ? { ...payload, orden_original_id: adicionalDe!.raiz.id }
                : payload,
            )
          }
          guardando={crearMutation.isPending}
        />
      )}

      {editando && (
        <ProformaFormModal
          key={editando.id}
          inicial={editando}
          clientes={clientes}
          firmantes={firmantesRecientes(proformas)}
          onClose={() => setEditando(null)}
          onSubmit={(payload) => void guardarEdicion(editando.id, payload)}
          guardando={editarMutation.isPending}
        />
      )}

      {proformaDetalle && (
        <ModalDetalleProforma
          proforma={proformaDetalle}
          onClose={cerrarDetalle}
          onEditar={puedeCrear ? () => handleEditar(proformaDetalle) : undefined}
        />
      )}
    </div>
  );
}

/** Firmantes de la proforma creada más recientemente. */
function firmantesRecientes(proformas: Proforma[]) {
  const ultima = proformas
    .filter((p) => p.firma_servicio_cliente || p.firma_jefe_sec)
    .reduce<Proforma | null>((max, p) => (!max || p.id > max.id ? p : max), null);
  return {
    servicio_cliente: ultima?.firma_servicio_cliente ?? '',
    jefe_sec: ultima?.firma_jefe_sec ?? '',
  };
}

function datosPdf(p: Proforma): ProformaPdfDatos {
  return {
    numero: p.numero,
    fecha_emision: p.fecha_emision,
    cliente: p.cliente?.nombre ?? '',
    representante: p.representante ?? '',
    direccion: p.direccion ?? '',
    ruc: p.ruc ?? '',
    telefono: p.telefono ?? '',
    fax: p.fax ?? '',
    email: p.email ?? '',
    items: p.items,
    subtotal: p.subtotal ?? 0,
    iva_porcentaje: p.iva_porcentaje ?? 0,
    iva: p.iva ?? 0,
    total: p.monto,
    observaciones: p.observaciones ?? '',
    firma_servicio_cliente: p.firma_servicio_cliente ?? '',
    firma_jefe_sec: p.firma_jefe_sec ?? '',
  };
}

// ---------------------------------------------------------------------------
// Modal de detalle (solo lectura) de una proforma
// ---------------------------------------------------------------------------
function ModalDetalleProforma({
  proforma,
  onClose,
  onEditar,
}: {
  proforma: Proforma;
  onClose: () => void;
  onEditar?: () => void;
}) {
  const { alert } = useAlert();
  const [generando, setGenerando] = useState(false);
  const [firmando, setFirmando] = useState(false);
  const queryClient = useQueryClient();
  const firmas = proforma.firmas ?? [];
  const { data: fisica } = useFirmaFisica('proforma', proforma.id);
  const firmaDe = (rol: RolFirmaProforma) => firmas.find((f) => f.rol === rol);
  // Primero firma Servicio al Cliente y después el Jefe del SEC y REM.
  const siguiente = (['SERVICIO_CLIENTE', 'JEFE_SEC'] as const).find((r) => !firmaDe(r));
  const nombreDe = (rol: RolFirmaProforma) =>
    (rol === 'SERVICIO_CLIENTE'
      ? proforma.firma_servicio_cliente
      : proforma.firma_jefe_sec) ?? '';

  const verPdf = async () => {
    const ventana = prepararVentanaPdf();
    setGenerando(true);
    try {
      const bytes = firmas.length
        ? new Uint8Array(
            (
              await api.get(`/facturacion/proformas/${proforma.id}/pdf-firmado`, {
                responseType: 'arraybuffer',
              })
            ).data as ArrayBuffer,
          )
        : await generarProformaPdf(datosPdf(proforma));
      mostrarPdf(bytes, `${proforma.numero}.pdf`, ventana);
    } catch {
      ventana?.close();
      void alert({ message: 'No se pudo abrir el PDF de la proforma.' });
    } finally {
      setGenerando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 py-10">
      <div className="w-[95vw] max-w-2xl rounded-xl border border-border bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <FileText className="h-4 w-4" /> Detalle de proforma
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-lg font-bold text-primary">
              {proforma.numero}
              {proforma.orden_original && (
                <span className="ml-2 text-xs font-normal text-amber-700">
                  Adicional de OT #{proforma.orden_original.orden_trabajo_fisica}
                </span>
              )}
            </span>
            <span className="inline-block rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
              {ESTADO_PROFORMA_LABEL[proforma.estado] ?? proforma.estado}
            </span>
          </div>
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className={labelCls}>Cliente</dt>
              <dd className="font-semibold">
                {proforma.cliente?.nombre || '—'}
              </dd>
            </div>
            <div>
              <dt className={labelCls}>Fecha de emisión</dt>
              <dd className="font-semibold">{fmtFecha(proforma.fecha_emision)}</dd>
            </div>
            <div>
              <dt className={labelCls}>Monto</dt>
              <dd className="font-semibold">{fmtMoneda(proforma.monto)}</dd>
            </div>
            <div>
              <dt className={labelCls}>Órdenes vinculadas</dt>
              <dd>
                {proforma.ordenes_trabajo.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {proforma.ordenes_trabajo.map((o) => (
                      <span
                        key={o.id}
                        className="inline-block rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700"
                      >
                        OT #{o.orden_trabajo_fisica}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">—</span>
                )}
              </dd>
            </div>
            {proforma.items.length > 0 && (
              <>
                <div>
                  <dt className={labelCls}>Representante</dt>
                  <dd className="font-semibold">{proforma.representante || '—'}</dd>
                </div>
                <div>
                  <dt className={labelCls}>RUC</dt>
                  <dd className="font-semibold">{proforma.ruc || '—'}</dd>
                </div>
                <div>
                  <dt className={labelCls}>Teléfono</dt>
                  <dd className="font-semibold">{proforma.telefono || '—'}</dd>
                </div>
                <div>
                  <dt className={labelCls}>E-mail</dt>
                  <dd className="break-all font-semibold">{proforma.email || '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className={labelCls}>Dirección</dt>
                  <dd className="font-semibold">{proforma.direccion || '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className={labelCls}>Ítems</dt>
                  <dd>
                    <ul className="divide-y divide-slate-200 rounded-md border border-slate-200">
                      {proforma.items.map((i) => (
                        <li key={i.id} className="flex justify-between gap-3 px-2 py-1.5">
                          <span className="whitespace-pre-wrap">
                            {i.cantidad} × {i.descripcion}
                            {detalleItem(i).map((linea) => (
                              <span key={linea} className="block text-xs text-muted-foreground">
                                {linea}
                              </span>
                            ))}
                          </span>
                          <span className="whitespace-nowrap font-semibold">
                            {fmtMoneda(i.cantidad * i.precio_unitario)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              </>
            )}
            {proforma.items.length > 0 && (
              <div className="sm:col-span-2">
                <dt className={labelCls}>Firmas electrónicas</dt>
                <dd>
                  <ul className="divide-y divide-slate-200 rounded-md border border-slate-200">
                    {(['SERVICIO_CLIENTE', 'JEFE_SEC'] as const).map((rol) => {
                      const hecha = firmaDe(rol);
                      return (
                        <li key={rol} className="flex flex-wrap justify-between gap-2 px-2 py-1.5">
                          <span>{ROL_FIRMA_LABEL[rol]}</span>
                          {hecha ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-4 w-4" />
                              {hecha.certificado_titular} · {fmtFecha(hecha.createdAt)}
                            </span>
                          ) : fisica ? (
                            <span className="font-semibold text-emerald-700">En el documento en físico</span>
                          ) : (
                            <span className="text-muted-foreground">
                              Pendiente{nombreDe(rol) && `: ${nombreDe(rol)}`}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {proforma.estado !== 'CANCELADA' && (
                    <div className="mt-2">
                      <FirmaFisica tipo="proforma" id={proforma.id} />
                    </div>
                  )}
                </dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className={labelCls}>Observaciones</dt>
              <dd className="whitespace-pre-wrap">
                {proforma.observaciones || '—'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className={labelCls}>Archivo adjunto</dt>
              <dd>
                {proforma.archivo ? (
                  <a
                    href={buildFileUrl(proforma.archivo) ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-primary hover:underline"
                  >
                    <Paperclip className="h-4 w-4" />
                    {proforma.archivo_nombre || 'Ver archivo'}
                  </a>
                ) : (
                  <span className="text-xs text-muted-foreground">—</span>
                )}
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            {onEditar &&
              siguiente &&
              proforma.items.length > 0 &&
              proforma.estado !== 'CANCELADA' && (
                <button
                  type="button"
                  onClick={() =>
                    nombreDe(siguiente)
                      ? setFirmando(true)
                      : void alert({
                          message: `Edite la proforma y escriba el nombre de quien firma como ${ROL_FIRMA_LABEL[siguiente]}.`,
                        })
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-white px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50"
                >
                  <FileSignature className="h-4 w-4" /> Firmar
                </button>
              )}
            {onEditar && (
              <button
                type="button"
                onClick={onEditar}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50"
              >
                <Pencil className="h-4 w-4" /> Editar
              </button>
            )}
            {proforma.items.length > 0 && (
              <button
                type="button"
                onClick={() => void verPdf()}
                disabled={generando}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
              >
                {generando ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Printer className="h-4 w-4" />
                )}
                Ver PDF
              </button>
            )}
            <BotonEnviarCorreo documento="proforma" id={proforma.id} />
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-muted-foreground hover:bg-slate-50"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
      {firmando && siguiente && (
        <FirmarProformaModal
          proformaId={proforma.id}
          version={proforma.updatedAt}
          rol={siguiente}
          codigoVerificacion={proforma.codigo_verificacion}
          firmante={nombreDe(siguiente)}
          yaFirmada={firmas.length > 0}
          datos={datosPdf(proforma)}
          onClose={() => setFirmando(false)}
          onFirmada={() => queryClient.invalidateQueries({ queryKey: ['proformas'] })}
        />
      )}
    </div>
  );
}