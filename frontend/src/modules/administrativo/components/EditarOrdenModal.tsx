// Modal de edición directa de una orden de trabajo y sus equipos.
// Administrador: PATCH directo a /recepcion-equipos/:id (sin pasar por el
// flujo de estados). Edita la cabecera Y los datos de cada equipo; también
// permite agregar equipos nuevos y quitar los existentes (se envían en
// `equipos_eliminar`; el backend rechaza los que ya tienen certificados o factura).
// La fase de cada equipo no se
// toca desde aquí (se mueve con el flujo o con "cambiar fase" del admin).

import { useEffect, useState, useCallback, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X, Loader2, Plus, Trash2, UserPlus, Split } from 'lucide-react';
import api from '../../../core/api/axios';
import { useFirmasOrden } from './FirmaOrdenTrabajo';
import DatosIngresoOrden, {
  SelectTipoRequerimiento,
  cedulaErronea, datosIngresoPayload,
  datosIngresoVacios,
  type DatosIngreso,
} from './DatosIngresoOrden';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import type { OrdenTrabajoDetalle } from './VistaDetalleOrden';
import ClienteFormModal from './ClienteFormModal';

import FotosEquipo, { useMinimoFotos, type FotoEquipo } from './FotosEquipo';
import EquiposProformaPendientes from './EquiposProformaPendientes';
import {
  datosDeItem,
  pedirPendientes,
  type ItemPendiente,
  type PendientesProforma,
} from './equiposProforma';
import CampoFecha from '../../../shared/components/atoms/CampoFecha';
interface Props {
  orden: OrdenTrabajoDetalle | null;
  onClose: () => void;
}

interface ClienteOption {
  id: number;
  nombre: string;
}

interface LaboratorioOption {
  id: number;
  nombre: string;
}

interface SubAreaOption {
  id: number;
  codigo: string;
  nombre: string;
}

// Equipo editable — los valores de formulario son strings; `id` presente
// significa que es un equipo ya existente (se actualiza) y ausente que es
// uno nuevo (se crea).
interface EquipoEdit {
  id?: number;
  // Si la fila es "el mismo equipo en otro laboratorio": id de la fila principal.
  equipo_principal_id?: number | null;
  equipo_descripcion: string;
  marca: string;
  modelo: string;
  codigo_serie: string;
  codigo_cmee: string;
  accesorios: string;
  requerimientos_calibracion: string;
  tipo_requerimiento: string;
  laboratorio_id: string;
  sub_area_id: string;
  fecha_ingreso_laboratorio: string;
  fotos: FotoEquipo[];
  // Identifica la fila en pantalla (las nuevas aún no tienen `id`).
  uid: string;
  /** Ítem de la proforma que corresponde a la fila. */
  proforma_item?: number | null;
}

function toDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Datos del equipo físico: se mantienen iguales en las filas de un mismo equipo
// (una por laboratorio). Los requerimientos de calibración, el laboratorio y la
// fecha de ingreso son propios de cada laboratorio.
const CAMPOS_FISICOS: (keyof EquipoEdit)[] = [
  'equipo_descripcion',
  'marca',
  'modelo',
  'codigo_serie',
  'codigo_cmee',
  'accesorios',
];

function nuevoEquipoVacio(): EquipoEdit {
  return {
    equipo_descripcion: '',
    marca: '',
    modelo: '',
    codigo_serie: '',
    codigo_cmee: '',
    accesorios: '',
    requerimientos_calibracion: '',
    tipo_requerimiento: '',
    laboratorio_id: '',
    sub_area_id: '',
    fecha_ingreso_laboratorio: '',
    fotos: [],
    uid: Math.random().toString(36).slice(2, 10),
  };
}

// Equipo como viene en la orden a editar — el detalle del backend incluye
// sub_area_id aunque el tipo base de VistaDetalleOrden no lo declare.
type EquipoDetalleConSubArea = OrdenTrabajoDetalle['equipos'][number] & {
  sub_area_id?: number | null;
  equipo_principal_id?: number | null;
  proforma_item?: number | null;
};

export default function EditarOrdenModal({ orden, onClose }: Props) {
  // Número guardado de la orden: si lo asignó el sistema (OT-año-número), no se edita.
  const ordenNumeroOriginal = orden?.orden_trabajo_fisica ?? '';
  const queryClient = useQueryClient();
  const { alert, pedirMotivo } = useAlert();
  const { toast } = useToast();
  const minimoFotos = useMinimoFotos();

  const [clientes, setClientes] = useState<ClienteOption[]>([]);
  const [laboratorios, setLaboratorios] = useState<LaboratorioOption[]>([]);
  // Proformas del módulo financiero — catálogo silencioso: si el usuario no
  // tiene acceso al módulo financiero, el vínculo queda vacío sin romper nada.
  const [proformas, setProformas] = useState<
    { id: number; numero: string; cliente_id: number }[]
  >([]);

  const [equipos, setEquipos] = useState<EquipoEdit[]>([]);
  const [equiposEliminados, setEquiposEliminados] = useState<number[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isClienteModalOpen, setIsClienteModalOpen] = useState(false);

  // Sub-áreas por laboratorio — cargadas bajo demanda (igual que en el
  // formulario de creación).
  const [subAreasPorLab, setSubAreasPorLab] = useState<
    Record<number, SubAreaOption[]>
  >({});

  // Laboratorios cuyas sub-áreas ya se pidieron. Va en una ref y NO en el
  // estado a propósito: si `cargarSubAreas` dependiera de `subAreasPorLab`,
  // cambiaría de identidad cada vez que se cargan sub-áreas, y el efecto que
  // siembra el formulario (que la usa) se volvería a ejecutar y repondría los
  // datos originales de la orden, deshaciendo al instante lo que la persona
  // acababa de elegir — p. ej. el laboratorio de un equipo volvía al de antes
  // y se guardaba sin cambios.
  const subAreasPedidas = useRef<Set<number>>(new Set());

  const cargarSubAreas = useCallback(async (laboratorioId: number) => {
    if (subAreasPedidas.current.has(laboratorioId)) return;
    subAreasPedidas.current.add(laboratorioId);
    try {
      const res = await api.get(`/laboratorios/${laboratorioId}/sub-areas`);
      setSubAreasPorLab((prev) => ({ ...prev, [laboratorioId]: res.data }));
    } catch {
      // Sin sub-áreas para elegir; el equipo sigue asignado al laboratorio.
      // Se permite reintentar la próxima vez que se elija ese laboratorio.
      subAreasPedidas.current.delete(laboratorioId);
    }
  }, []);

  // ── Catálogos: se cargan al abrir el modal ──────────────────────────
  useEffect(() => {
    if (!orden) return;
    let activo = true;
    Promise.all([
      api.get('/clientes-institucionales'),
      api.get('/laboratorios'),
    ])
      .then(([resClientes, resLabs]) => {
        if (!activo) return;
        setClientes(resClientes.data);
        setLaboratorios(resLabs.data);
      })
      .catch(async (err: unknown) => {
        if (!activo) return;
        const apiErr = err as { response?: { data?: { message?: string } } };
        await alert({
          message:
            apiErr?.response?.data?.message ||
            'No se pudieron cargar los catálogos de clientes/laboratorios.',
        });
      });
    return () => {
      activo = false;
    };
  }, [orden, alert]);

  // Proformas del módulo financiero — catálogo silencioso (ver comentario
  // junto al estado): si el usuario no tiene acceso al módulo financiero, el
  // vínculo queda vacío sin romper el registro de la orden.
  useEffect(() => {
    api
      .get('/facturacion/proformas')
      .then((res) => setProformas(res.data))
      .catch(() => setProformas([]));
  }, []);

  const [header, setHeader] = useState({
    orden_trabajo_fisica: '',
    n_proforma: '',
    proforma_id: '',
    cliente_id: '',
    fecha_ingreso: '',
    observaciones: '',
  });
  // Datos del formato AC1.2.F1-3 (ingreso y firmas), opcionales.
  const [ingreso, setIngreso] = useState<DatosIngreso>(datosIngresoVacios);
  const { data: firmas } = useFirmasOrden(orden?.id);

  // ── Sembrar el formulario cuando llega la orden a editar ────────────
  useEffect(() => {
    if (!orden) return;
    setHeader({
      orden_trabajo_fisica: orden.orden_trabajo_fisica ?? '',
      n_proforma: orden.n_proforma ?? '',
      proforma_id: (orden as any).proforma_id
        ? String((orden as any).proforma_id)
        : '',
      cliente_id: orden.cliente_id ? String(orden.cliente_id) : '',
      fecha_ingreso: toDateInput(orden.fecha_ingreso),
      observaciones: orden.observaciones ?? '',
    });
    setIngreso({
      forma_ingreso: orden.forma_ingreso ?? '',
      ingreso_empresa: orden.ingreso_empresa ?? '',
      ingreso_guia: orden.ingreso_guia ?? '',
      tiempo_entrega_estimado: orden.tiempo_entrega_estimado ?? '',
      firma_cliente_nombre: orden.firma_cliente_nombre ?? '',
      firma_cliente_ci: orden.firma_cliente_ci ?? '',
      firma_cmee_nombre: orden.firma_cmee_nombre ?? '',
      firma_cmee_ci: orden.firma_cmee_ci ?? '',
    });

    const ordenEquipos = (orden.equipos ?? []) as EquipoDetalleConSubArea[];
    const filas: EquipoEdit[] = ordenEquipos.map((eq) => ({
      id: eq.id,
      equipo_principal_id: eq.equipo_principal_id ?? null,
      equipo_descripcion: eq.equipo_descripcion ?? '',
      marca: eq.marca ?? '',
      modelo: eq.modelo ?? '',
      codigo_serie: eq.codigo_serie ?? '',
      codigo_cmee: eq.codigo_cmee ?? '',
      accesorios: eq.accesorios ?? '',
      requerimientos_calibracion: eq.requerimientos_calibracion ?? '',
      tipo_requerimiento: eq.tipo_requerimiento ?? '',
      laboratorio_id: eq.laboratorio_id ? String(eq.laboratorio_id) : '',
      sub_area_id: eq.sub_area_id ? String(eq.sub_area_id) : '',
      fecha_ingreso_laboratorio: toDateInput(eq.fecha_ingreso_laboratorio),
      fotos: eq.fotos ?? [],
      uid: String(eq.id),
      proforma_item: eq.proforma_item ?? null,
    }));
    setEquipos(filas.length > 0 ? filas : [nuevoEquipoVacio()]);
    setEquiposEliminados([]);
    setErrors({});

    // Precargar sub-áreas de los laboratorios ya asignados
    for (const eq of ordenEquipos) {
      if (eq.laboratorio_id && eq.sub_area_id) {
        cargarSubAreas(eq.laboratorio_id);
      }
    }
  }, [orden, cargarSubAreas]);

  // RF-01: a una orden solo se le agregan equipos cotizados en su proforma.
  const [pendientes, setPendientes] = useState<(PendientesProforma & { id: string }) | null>(null);
  useEffect(() => {
    const id = header.proforma_id;
    if (!id) return;
    let vigente = true;
    pedirPendientes(Number(id))
      .then((datos) => vigente && setPendientes({ ...datos, id }))
      .catch(() => vigente && setPendientes(null));
    return () => {
      vigente = false;
    };
  }, [header.proforma_id, orden]);
  const cotizados =
    pendientes?.tiene_detalle && pendientes.id === header.proforma_id ? pendientes : null;

  const libresDeItem = (i: ItemPendiente) => {
    const original = orden as { proforma_id?: number | null; equipos?: EquipoDetalleConSubArea[] };
    // Lo que se quita de esta orden vuelve a estar libre.
    const liberados =
      String(original?.proforma_id) === header.proforma_id
        ? (original.equipos ?? []).filter(
            (e) =>
              equiposEliminados.includes(e.id) &&
              !e.equipo_principal_id &&
              e.proforma_item === i.orden,
          ).length
        : 0;
    const agregados = equipos.filter(
      (e) => !e.id && !e.equipo_principal_id && e.proforma_item === i.orden,
    ).length;
    return i.pendiente + liberados - agregados;
  };

  const mutation = useMutation({
    mutationFn: async (motivo: string) => {
      const res = await api.patch(`/recepcion-equipos/${orden!.id}`, {
        orden_trabajo_fisica: header.orden_trabajo_fisica.trim(),
        n_proforma: header.n_proforma.trim() || undefined,
        proforma_id: header.proforma_id
          ? Number(header.proforma_id)
          : undefined,
        cliente_id: Number(header.cliente_id),
        fecha_ingreso: header.fecha_ingreso || undefined,
        // null (no undefined) para que dejar el campo vacío lo borre.
        observaciones: header.observaciones.trim() || null,
        ...datosIngresoPayload(ingreso),
        equipos_eliminar:
          equiposEliminados.length > 0 ? equiposEliminados : undefined,
        equipos: equipos.map((eq) => ({
          id: eq.id ?? undefined,
          // Solo una fila NUEVA lleva el enlace a su equipo principal.
          equipo_principal_id:
            !eq.id && eq.equipo_principal_id ? eq.equipo_principal_id : undefined,
          proforma_item:
            !eq.id && !eq.equipo_principal_id ? (eq.proforma_item ?? undefined) : undefined,
          equipo_descripcion: eq.equipo_descripcion.trim(),
          marca: eq.marca.trim() || undefined,
          modelo: eq.modelo.trim() || undefined,
          codigo_serie: eq.codigo_serie.trim() || undefined,
          codigo_cmee: eq.codigo_cmee.trim() || undefined,
          accesorios: eq.accesorios.trim() || undefined,
          requerimientos_calibracion:
            eq.requerimientos_calibracion.trim() || undefined,
          tipo_requerimiento: eq.tipo_requerimiento || null,
          laboratorio_id: Number(eq.laboratorio_id),
          sub_area_id: eq.sub_area_id ? Number(eq.sub_area_id) : null,
          fecha_ingreso_laboratorio:
            eq.fecha_ingreso_laboratorio || undefined,
          foto_ids: eq.equipo_principal_id ? undefined : eq.fotos.map((f) => f.id),
        })),
      }, { motivo });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ordenes-trabajo'] });
      queryClient.invalidateQueries({ queryKey: ['bandeja-trabajo'] });
      toast({ message: 'Orden de trabajo actualizada correctamente.' });
      onClose();
    },
    onError: async (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      await alert({
        message:
          apiErr?.response?.data?.message ||
          'Error al actualizar la orden de trabajo',
      });
    },
  });

  if (!orden) return null;

  // ── Handlers de equipos (arreglo dinámico) ──────────────────────────
  const handleEquipoChange = (
    index: number,
    field: keyof EquipoEdit,
    value: string,
  ) => {
    if (field === 'laboratorio_id') {
      setEquipos((prev) =>
        prev.map((eq, i) =>
          i === index ? { ...eq, laboratorio_id: value, sub_area_id: '' } : eq,
        ),
      );
      if (value) cargarSubAreas(Number(value));
      return;
    }
    setEquipos((prev) => {
      const origen = prev[index];
      return prev.map((eq, i) => {
        if (i === index) return { ...eq, [field]: value };
        // Los datos del equipo físico se replican en sus otras filas.
        if (
          origen?.id &&
          !origen.equipo_principal_id &&
          eq.equipo_principal_id === origen.id &&
          CAMPOS_FISICOS.includes(field)
        ) {
          return { ...eq, [field]: value };
        }
        return eq;
      });
    });
  };

  const cambiarFotos = (uid: string, cambio: (fotos: FotoEquipo[]) => FotoEquipo[]) =>
    setEquipos((prev) => prev.map((eq) => (eq.uid === uid ? { ...eq, fotos: cambio(eq.fotos) } : eq)));

  const addEquipo = () => setEquipos((prev) => [...prev, nuevoEquipoVacio()]);

  // "Calibrar este mismo equipo en otro laboratorio": agrega una fila nueva
  // enlazada a la fila ya guardada, para elegir allí el otro laboratorio.
  const addOtroLaboratorio = (index: number) => {
    setEquipos((prev) => {
      const principal = prev[index];
      if (!principal?.id || principal.equipo_principal_id) return prev;
      const copia: EquipoEdit = {
        ...nuevoEquipoVacio(),
        equipo_principal_id: principal.id,
        equipo_descripcion: principal.equipo_descripcion,
        marca: principal.marca,
        modelo: principal.modelo,
        codigo_serie: principal.codigo_serie,
        codigo_cmee: principal.codigo_cmee,
        accesorios: principal.accesorios,
      };
      // Se coloca justo después de la última fila del mismo equipo.
      let ultimo = index;
      prev.forEach((eq, i) => {
        if (eq.equipo_principal_id === principal.id) ultimo = i;
      });
      return [...prev.slice(0, ultimo + 1), copia, ...prev.slice(ultimo + 1)];
    });
  };

  const removeEquipo = (index: number) => {
    const quitado = equipos[index];
    // Solo los equipos ya guardados (con id) hay que eliminarlos en el backend.
    if (quitado?.id) {
      setEquiposEliminados((prev) => [...prev, quitado.id as number]);
    }
    setEquipos((prev) =>
      prev.filter(
        (eq, i) =>
          i !== index &&
          // Las filas nuevas enlazadas al equipo que se quita se quitan con él.
          !(quitado?.id && !eq.id && eq.equipo_principal_id === quitado.id),
      ),
    );
  };

  // ── Validación ──────────────────────────────────────────────────────
  const validate = (): boolean => {
    const errs: Record<string, string> = {};

    if (!header.orden_trabajo_fisica.trim())
      errs.orden_trabajo_fisica = 'El número de orden es obligatorio';
    if (!header.cliente_id) errs.cliente_id = 'Seleccione un cliente';

    equipos.forEach((eq, i) => {
      if (!eq.equipo_descripcion.trim())
        errs[`equipos.${i}.equipo_descripcion`] = 'Descripción requerida';
      // Solo a los equipos nuevos; los antiguos pueden no tener fotos.
      if (!eq.id && !eq.equipo_principal_id && eq.fotos.length < minimoFotos)
        errs[`equipos.${i}.fotos`] = `Agregue al menos ${minimoFotos} foto(s)`;
      if (!eq.laboratorio_id)
        errs[`equipos.${i}.laboratorio_id`] = 'Seleccione un laboratorio';
      else {
        // Un mismo equipo no puede repetir laboratorio entre sus filas.
        const grupo = eq.equipo_principal_id ?? eq.id;
        const repetido =
          grupo != null &&
          equipos.some(
            (otro, j) =>
              j < i &&
              (otro.equipo_principal_id ?? otro.id) === grupo &&
              otro.laboratorio_id === eq.laboratorio_id,
          );
        if (repetido)
          errs[`equipos.${i}.laboratorio_id`] =
            'Este equipo ya se calibra en ese laboratorio';
      }
    });

    if (cedulaErronea(ingreso.firma_cliente_ci) || cedulaErronea(ingreso.firma_cmee_ci))
      errs.cedula = 'Cédula no válida';

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    // El motivo se pide DESPUÉS de validar, para no hacer escribir un motivo
    // y luego rechazar el formulario por un campo vacío.
    const motivo = await pedirMotivo({
      title: 'Guardar cambios',
      message: `Va a modificar la orden ${header.orden_trabajo_fisica.trim()}.`,
      confirmLabel: 'Guardar',
    });
    if (!motivo) return;
    mutation.mutate(motivo);
  };

  const inputClass = (field: string) =>
    `block w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
      errors[field] ? 'border-destructive' : 'border-input'
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto backdrop-blur-sm bg-black/40 py-4">
      <div className="bg-popover text-popover-foreground border border-border rounded-xl shadow-lg w-[95vw] max-w-[1500px] min-h-[85vh] relative mx-4 flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <h2 className="text-lg font-semibold">Editar Orden de Trabajo</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-6 overflow-auto p-6">
            <p className="text-sm text-muted-foreground">
              Edición directa de la orden y sus equipos. Los cambios se guardan
              de inmediato. La fase de cada equipo no se modifica aquí.
            </p>

            {/* ========================================================== */}
            {/* CABECERA */}
            {/* ========================================================== */}
            <div className="rounded-lg border border-border bg-white p-6 shadow-sm">
              <h2 className="mb-5 text-base font-semibold text-foreground">
                Datos de la Orden (Cabecera)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-foreground">
                    N° de orden <span className="text-destructive">*</span>
                  </label>
                  {/* El número que asigna el sistema (OT-año-número) no se edita;
                      las órdenes anteriores conservan su número a mano. */}
                  <input
                    type="text"
                    value={header.orden_trabajo_fisica}
                    readOnly={/^OT-\d{4}-\d+$/.test(ordenNumeroOriginal)}
                    title={
                      /^OT-\d{4}-\d+$/.test(ordenNumeroOriginal)
                        ? 'Número asignado por el sistema; no se puede cambiar'
                        : undefined
                    }
                    onChange={(e) =>
                      setHeader({ ...header, orden_trabajo_fisica: e.target.value })
                    }
                    className={`${inputClass('orden_trabajo_fisica')} font-bold text-red-600 read-only:bg-muted/40`}
                  />
                  {errors.orden_trabajo_fisica && (
                    <p className="mt-1 text-xs text-destructive">
                      {errors.orden_trabajo_fisica}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-foreground">
                    N° Proforma
                  </label>
                  <input
                    type="text"
                    value={header.n_proforma}
                    onChange={(e) =>
                      setHeader({ ...header, n_proforma: e.target.value })
                    }
                    className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <label className="mb-1.5 mt-2 block text-sm font-medium text-foreground">
                    Proforma (vínculo formal)
                  </label>
                  <select
                    value={header.proforma_id}
                    onChange={(e) => {
                      const id = e.target.value;
                      const pf = proformas.find((p) => p.id === Number(id));
                      setHeader((prev) => ({
                        ...prev,
                        proforma_id: id,
                        n_proforma: pf ? pf.numero : prev.n_proforma,
                      }));
                    }}
                    className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">— Sin proforma —</option>
                    {proformas
                      .filter((p) => String(p.cliente_id) === header.cliente_id)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.numero}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="block text-sm font-medium text-foreground">
                      Cliente / Unidad{' '}
                      <span className="text-destructive">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setIsClienteModalOpen(true)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Nuevo Cliente
                    </button>
                  </div>
                  <select
                    value={header.cliente_id}
                    onChange={(e) =>
                      setHeader({ ...header, cliente_id: e.target.value })
                    }
                    className={inputClass('cliente_id')}
                  >
                    <option value="">Seleccione un cliente…</option>
                    {clientes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                  {errors.cliente_id && (
                    <p className="mt-1 text-xs text-destructive">
                      {errors.cliente_id}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-foreground">
                    Fecha de Ingreso
                  </label>
                  <CampoFecha
                    value={header.fecha_ingreso}
                    onChange={(e) =>
                      setHeader({ ...header, fecha_ingreso: e.target.value })
                    }
                    className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>

              {/* Observaciones generales de la orden */}
              <div className="mt-4">
                <label className="mb-1.5 block text-sm font-medium text-foreground">
                  Observaciones
                </label>
                <textarea
                  rows={3}
                  placeholder="Notas adicionales sobre la recepción (opcional)…"
                  value={header.observaciones}
                  onChange={(e) =>
                    setHeader({ ...header, observaciones: e.target.value })
                  }
                  className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              {!!firmas?.firmas.length && (
                <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  Esta orden ya está firmada. Si cambia algo de lo que se imprime, las firmas y el documento
                  firmado se eliminan y habrá que firmar de nuevo.
                </p>
              )}
              <DatosIngresoOrden
                valor={ingreso}
                onChange={(c, v) => setIngreso((prev) => ({ ...prev, [c]: v }))}
              />
            </div>

            {/* ========================================================== */}
            {/* EQUIPOS */}
            {/* ========================================================== */}
            <div className="rounded-lg border border-border bg-white p-6 shadow-sm">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-base font-semibold text-foreground">
                  Equipos a Calibrar (Detalle)
                </h2>
                {!cotizados && (
                  <button
                    type="button"
                    onClick={addEquipo}
                    className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                  >
                    <Plus className="h-4 w-4" />
                    Agregar Equipo
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b-2 border-border text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-3 min-w-[140px]">Código CMEE</th>
                      <th className="px-3 py-3 min-w-[180px]">Descripción</th>
                      <th className="px-3 py-3 min-w-[110px]">Fotos</th>
                      <th className="px-3 py-3 min-w-[120px]">Marca</th>
                      <th className="px-3 py-3 min-w-[120px]">Modelo</th>
                      <th className="px-3 py-3 min-w-[120px]">Serie</th>
                      <th className="px-3 py-3 min-w-[150px]">Accesorios</th>
                      <th className="px-3 py-3 min-w-[150px]">Req. Calibración</th>
                      <th className="px-3 py-3 min-w-[180px]">Laboratorio Destino</th>
                      <th className="px-3 py-3 min-w-[150px]">Fecha Ingreso Lab</th>
                      <th className="px-3 py-3 min-w-[60px] text-center">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {equipos.map((eq, i) => (
                      <tr
                        key={eq.uid}
                        className={`border-b border-border transition-colors hover:bg-muted/50 ${
                          eq.equipo_principal_id ? 'bg-sky-50/60' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="text"
                            placeholder="CMEE26.002-2"
                            value={eq.codigo_cmee}
                            onChange={(e) =>
                              handleEquipoChange(i, 'codigo_cmee', e.target.value)
                            }
                            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="text"
                            placeholder="Nombre del equipo"
                            value={eq.equipo_descripcion}
                            onChange={(e) =>
                              handleEquipoChange(i, 'equipo_descripcion', e.target.value)
                            }
                            className={inputClass(`equipos.${i}.equipo_descripcion`)}
                          />
                          {errors[`equipos.${i}.equipo_descripcion`] && (
                            <p className="mt-1 text-xs text-destructive">
                              {errors[`equipos.${i}.equipo_descripcion`]}
                            </p>
                          )}
                          {eq.equipo_principal_id && (
                            <p className="mt-1 text-xs font-medium text-sky-700">
                              ↳ Mismo equipo, en otro laboratorio
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {!eq.equipo_principal_id && (
                            <FotosEquipo
                              fotos={eq.fotos}
                              onAdd={(foto) => cambiarFotos(eq.uid, (f) => [...f, foto])}
                              onRemove={(id) => cambiarFotos(eq.uid, (f) => f.filter((x) => x.id !== id))}
                            />
                          )}
                          {errors[`equipos.${i}.fotos`] && (
                            <p className="mt-1 text-xs text-destructive">{errors[`equipos.${i}.fotos`]}</p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="text"
                            placeholder="TAYLOR"
                            value={eq.marca}
                            onChange={(e) =>
                              handleEquipoChange(i, 'marca', e.target.value)
                            }
                            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="text"
                            placeholder="9810"
                            value={eq.modelo}
                            onChange={(e) =>
                              handleEquipoChange(i, 'modelo', e.target.value)
                            }
                            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="text"
                            placeholder="12110652"
                            value={eq.codigo_serie}
                            onChange={(e) =>
                              handleEquipoChange(i, 'codigo_serie', e.target.value)
                            }
                            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="text"
                            placeholder="CON SONDA"
                            value={eq.accesorios}
                            onChange={(e) =>
                              handleEquipoChange(i, 'accesorios', e.target.value)
                            }
                            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <SelectTipoRequerimiento
                            value={eq.tipo_requerimiento}
                            onChange={(v) => handleEquipoChange(i, 'tipo_requerimiento', v)}
                          />
                          <input
                            type="text"
                            placeholder="200seg, 600seg"
                            value={eq.requerimientos_calibracion}
                            onChange={(e) =>
                              handleEquipoChange(
                                i,
                                'requerimientos_calibracion',
                                e.target.value,
                              )
                            }
                            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <select
                            value={eq.laboratorio_id}
                            onChange={(e) =>
                              handleEquipoChange(i, 'laboratorio_id', e.target.value)
                            }
                            className={inputClass(`equipos.${i}.laboratorio_id`)}
                          >
                            <option value="">Seleccione…</option>
                            {laboratorios.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.nombre}
                              </option>
                            ))}
                          </select>
                          {errors[`equipos.${i}.laboratorio_id`] && (
                            <p className="mt-1 text-xs text-destructive">
                              {errors[`equipos.${i}.laboratorio_id`]}
                            </p>
                          )}
                          {(() => {
                            const opciones = eq.laboratorio_id
                              ? subAreasPorLab[Number(eq.laboratorio_id)]
                              : undefined;
                            if (!opciones || opciones.length < 2) return null;
                            return (
                              <select
                                value={eq.sub_area_id}
                                onChange={(e) =>
                                  handleEquipoChange(i, 'sub_area_id', e.target.value)
                                }
                                className="mt-1.5 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <option value="">Sub-área: sin especificar</option>
                                {opciones.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.nombre}
                                  </option>
                                ))}
                              </select>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <CampoFecha
                            value={eq.fecha_ingreso_laboratorio}
                            onChange={(e) =>
                              handleEquipoChange(
                                i,
                                'fecha_ingreso_laboratorio',
                                e.target.value,
                              )
                            }
                            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-center align-top">
                          {eq.id && !eq.equipo_principal_id && (
                            <button
                              type="button"
                              onClick={() => addOtroLaboratorio(i)}
                              className="mb-1 inline-flex items-center justify-center rounded-md p-2 text-muted-foreground transition-colors hover:bg-sky-100 hover:text-sky-700"
                              title="Calibrar este mismo equipo en otro laboratorio"
                            >
                              <Split className="h-5 w-5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeEquipo(i)}
                            disabled={equipos.length === 1}
                            className="inline-flex items-center justify-center rounded-md p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
                            title={eq.id ? 'Quitar de la edición' : 'Eliminar equipo'}
                          >
                            <Trash2 className="h-5 w-5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {cotizados && (
                <EquiposProformaPendientes
                  items={cotizados.items}
                  libres={libresDeItem}
                  onAgregar={(i) =>
                    setEquipos((prev) => [...prev, { ...nuevoEquipoVacio(), ...datosDeItem(i) }])
                  }
                />
              )}

              {equipos.length > 0 && (
                <div className="mt-4">
                  {!cotizados && (
                    <button
                      type="button"
                      onClick={addEquipo}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-primary sm:hidden"
                    >
                      <Plus className="h-4 w-4" />
                      Agregar otro equipo
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 rounded-b-xl bg-muted/30 p-4 border-t border-border shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={mutation.isPending}
              className="inline-flex items-center justify-center rounded-md bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary/80 disabled:pointer-events-none disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Guardando…
                </>
              ) : (
                'Guardar Cambios'
              )}
            </button>
          </div>
        </form>
      </div>

      <ClienteFormModal
        open={isClienteModalOpen}
        onClose={() => setIsClienteModalOpen(false)}
        onSuccess={(cliente) => {
          setHeader((prev) => ({ ...prev, cliente_id: String(cliente.id) }));
          setIsClienteModalOpen(false);
        }}
      />
    </div>
  );
}