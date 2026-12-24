import { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, Trash2, Loader2, UserPlus, Split } from 'lucide-react';
import api from '../../../core/api/axios';
import DatosIngresoOrden, {
  SelectTipoRequerimiento,
  cedulaErronea, datosIngresoPayload,
  datosIngresoVacios,
  type DatosIngreso,
} from './DatosIngresoOrden';
import { getUsuarioActual } from '../../../shared/hooks/useAuth';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import ClienteFormModal, {
  type ClienteInstitucionalCreado,
} from './ClienteFormModal';

import FotosEquipo, { useMinimoFotos, type FotoEquipo } from './FotosEquipo';
import EquiposProformaPendientes from './EquiposProformaPendientes';
import { datosDeItem, pedirPendientes, type PendientesProforma } from './equiposProforma';
import CampoFecha from '../../../shared/components/atoms/CampoFecha';
// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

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

interface EquipoForm {
  // Identificador interno de la fila y, si es "el mismo equipo en otro
  // laboratorio", el de la fila principal a la que está enlazada.
  uid: string;
  principalUid?: string;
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
  /** Ítem de la proforma del que salió la fila. */
  proforma_item?: number;
}

interface HeaderForm {
  orden_trabajo_fisica: string;
  n_proforma: string;
  proforma_id: string;
  cliente_id: string;
  fecha_ingreso: string;
  recibe_responsable_id: string;
  observaciones: string;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  onSuccess: () => void;
  onCancel: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

// Datos del equipo físico: se copian y se mantienen iguales en todas las filas
// del mismo equipo (una por laboratorio). Los requerimientos de calibración, el
// laboratorio y la fecha de ingreso son propios de cada laboratorio.
const CAMPOS_FISICOS: (keyof EquipoForm)[] = [
  'equipo_descripcion',
  'marca',
  'modelo',
  'codigo_serie',
  'codigo_cmee',
  'accesorios',
];

const nuevoUid = () => Math.random().toString(36).slice(2, 10);

const equipoVacio = (): EquipoForm => ({
  uid: nuevoUid(),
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
});

export default function FormOrdenTrabajo({ onSuccess, onCancel }: Props) {
  const { alert } = useAlert();
  const { toast } = useToast();
  const minimoFotos = useMinimoFotos();
  const [clientes, setClientes] = useState<ClienteOption[]>([]);
  const [laboratorios, setLaboratorios] = useState<LaboratorioOption[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [proformas, setProformas] = useState<
    {
      id: number;
      numero: string;
      cliente_id: number;
      estado?: string;
      firmas?: { rol: string }[];
    }[]
  >([]);

  // RF-01: equipos cotizados en la proforma elegida.
  const [cotizados, setCotizados] = useState<PendientesProforma | null>(null);
  const proformaPedida = useRef('');

  // Sub-áreas por laboratorio — cargadas bajo demanda cuando se elige un
  // laboratorio en alguna fila; casi todos los laboratorios no tienen
  // ninguna, así que la columna se mantiene oculta para esos casos.
  const [subAreasPorLab, setSubAreasPorLab] = useState<
    Record<number, SubAreaOption[]>
  >({});

  const cargarSubAreas = useCallback(
    async (laboratorioId: number) => {
      if (subAreasPorLab[laboratorioId]) return;
      try {
        const res = await api.get(`/laboratorios/${laboratorioId}/sub-areas`);
        setSubAreasPorLab((prev) => ({ ...prev, [laboratorioId]: res.data }));
      } catch {
        // Sin sub-áreas para elegir; el equipo sigue quedando asignado al
        // laboratorio igual, solo sin distinguir sub-área.
      }
    },
    [subAreasPorLab],
  );

  // PATCH: Header state — recibe_responsable_id se auto-asigna del usuario logueado
  const [header, setHeader] = useState<HeaderForm>({
    orden_trabajo_fisica: '',
    n_proforma: '',
    proforma_id: '',
    cliente_id: '',
    fecha_ingreso: new Date().toISOString().split('T')[0],
    recibe_responsable_id: String(getUsuarioActual()?.persona_id ?? ''),
    observaciones: '',
  });

  // Datos del formato AC1.2.F1-3 (ingreso y firmas), opcionales.
  const [ingreso, setIngreso] = useState<DatosIngreso>(datosIngresoVacios);

  // Detail state — dynamic array of equipos
  const [equipos, setEquipos] = useState<EquipoForm[]>(() => [equipoVacio()]);

  // Validation errors
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Modal de alta rápida de cliente
  const [isClienteModalOpen, setIsClienteModalOpen] = useState(false);

  // ------------------------------------------------------------------
  // Fetch catalogs on mount
  // ------------------------------------------------------------------
  const fetchClientes = useCallback(async () => {
    const res = await api.get('/clientes-institucionales');
    setClientes(res.data);
    return res.data as ClienteOption[];
  }, []);

  useEffect(() => {
    Promise.all([fetchClientes(), api.get('/laboratorios')])
      .then(([, resLabs]) => {
        setLaboratorios(resLabs.data);
      })
      .catch(async (err: unknown) => {
        const apiErr = err as { response?: { data?: { message?: string } } };
        await alert({
          message:
            apiErr?.response?.data?.message ||
            'No se pudieron cargar los catálogos de clientes/laboratorios.',
        });
      });
  }, [fetchClientes, alert]);

  // Proformas del módulo financiero — catálogo silencioso: si el usuario no
  // tiene acceso al módulo financiero, el vínculo queda vacío sin romper el
  // registro de la orden.
  useEffect(() => {
    api
      .get('/facturacion/proformas')
      .then((res) => setProformas(res.data))
      .catch(() => setProformas([]));
  }, []);

  // Al elegir la proforma, la orden se llena con sus equipos por recibir.
  const cargarEquipos = async (proformaId: string) => {
    proformaPedida.current = proformaId;
    setCotizados(null);
    // Las filas que venían de otra proforma ya no sirven.
    setEquipos((prev) =>
      prev.length === 0 || prev.some((e) => e.proforma_item) ? [equipoVacio()] : prev,
    );
    if (!proformaId) return;
    try {
      const datos = await pedirPendientes(Number(proformaId));
      if (proformaPedida.current !== proformaId || !datos.tiene_detalle) return;
      setCotizados(datos);
      setEquipos(
        datos.items.flatMap((i) =>
          Array.from({ length: i.pendiente }, () => ({ ...equipoVacio(), ...datosDeItem(i) })),
        ),
      );
    } catch {
      void alert({ message: 'No se pudieron cargar los equipos de la proforma.' });
    }
  };

  // ------------------------------------------------------------------
  // Alta rápida de cliente — refresca el catálogo y selecciona el nuevo
  // ------------------------------------------------------------------
  const handleClienteCreado = async (cliente: ClienteInstitucionalCreado) => {
    await fetchClientes();
    void cargarEquipos('');
    setHeader((prev) => ({ ...prev, cliente_id: String(cliente.id), proforma_id: '', n_proforma: '' }));
    if (errors.cliente_id) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.cliente_id;
        return next;
      });
    }
  };

  // ------------------------------------------------------------------
  // Header handlers
  // ------------------------------------------------------------------
  const handleHeaderChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => {
    // Al cambiar de cliente, la proforma elegida (de otro cliente) se limpia.
    if (e.target.name === 'cliente_id' && e.target.value !== header.cliente_id) {
      setHeader({ ...header, cliente_id: e.target.value, proforma_id: '', n_proforma: '' });
      void cargarEquipos('');
      return;
    }
    setHeader({ ...header, [e.target.name]: e.target.value });
  };

  // ------------------------------------------------------------------
  // Equipo dynamic array handlers (immutable updates)
  // ------------------------------------------------------------------
  const handleEquipoChange = (
    index: number,
    field: keyof EquipoForm,
    value: string,
  ) => {
    if (field === 'laboratorio_id') {
      // La sub-área es específica del laboratorio — al cambiarlo, la
      // elección anterior deja de tener sentido.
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
          origen &&
          !origen.principalUid &&
          eq.principalUid === origen.uid &&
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

  const addEquipo = () => {
    setEquipos((prev) => [...prev, equipoVacio()]);
  };

  // "Agregar este equipo en otro laboratorio": copia el equipo en una fila
  // nueva, enlazada a la principal, para elegir allí el otro laboratorio.
  const addOtroLaboratorio = (index: number) => {
    setEquipos((prev) => {
      const principal = prev[index];
      if (!principal || principal.principalUid) return prev;
      const copia: EquipoForm = {
        ...equipoVacio(),
        principalUid: principal.uid,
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
        if (eq.principalUid === principal.uid) ultimo = i;
      });
      return [...prev.slice(0, ultimo + 1), copia, ...prev.slice(ultimo + 1)];
    });
  };

  const removeEquipo = (index: number) => {
    setEquipos((prev) => {
      const quitado = prev[index];
      // Quitar el equipo principal quita también sus filas de otros laboratorios.
      return prev.filter(
        (eq, i) => i !== index && !(quitado && !quitado.principalUid && eq.principalUid === quitado.uid),
      );
    });
  };

  // ------------------------------------------------------------------
  // Validation
  // ------------------------------------------------------------------
  // Proformas que sirven para la orden: del cliente elegido, no canceladas ni
  // vencidas y firmadas por Servicio al Cliente y el Jefe de SEC (RF-01/12).
  const delCliente = proformas.filter(
    (p) =>
      String(p.cliente_id) === header.cliente_id &&
      p.estado !== 'CANCELADA' &&
      p.estado !== 'VENCIDA',
  );
  const estaFirmada = (p: (typeof proformas)[number]) => {
    const roles = new Set((p.firmas ?? []).map((f) => f.rol));
    return roles.has('SERVICIO_CLIENTE') && roles.has('JEFE_SEC');
  };
  const proformasDelCliente = delCliente.filter(estaFirmada);
  const proformasSinFirmar = delCliente.length - proformasDelCliente.length;

  const validate = (): boolean => {
    const errs: Record<string, string> = {};

    if (!header.cliente_id) errs.cliente_id = 'Seleccione un cliente';
    // RF-01 / RF-12: la orden nace de una proforma firmada del cliente.
    if (!header.proforma_id)
      errs.proforma_id = 'Seleccione la proforma firmada del cliente';
    else if (equipos.length === 0)
      errs.proforma_id = 'No quedan equipos por recibir de esta proforma';

    equipos.forEach((eq, i) => {
      if (!eq.equipo_descripcion.trim())
        errs[`equipos.${i}.equipo_descripcion`] = 'Descripción requerida';
      if (!eq.principalUid && eq.fotos.length < minimoFotos)
        errs[`equipos.${i}.fotos`] = `Agregue al menos ${minimoFotos} foto(s)`;
      if (!eq.laboratorio_id)
        errs[`equipos.${i}.laboratorio_id`] = 'Seleccione un laboratorio';
      else {
        // Un mismo equipo no puede repetir laboratorio entre sus filas.
        const grupo = eq.principalUid ?? eq.uid;
        const repetido = equipos.some(
          (otro, j) =>
            j < i &&
            (otro.principalUid ?? otro.uid) === grupo &&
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

  // ------------------------------------------------------------------
  // Submit
  // ------------------------------------------------------------------
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      const res = await api.post<{ orden_trabajo_fisica?: string }>('/recepcion-equipos', {
        n_proforma: header.n_proforma.trim() || undefined,
        proforma_id: header.proforma_id
          ? Number(header.proforma_id)
          : undefined,
        cliente_id: Number(header.cliente_id),
        fecha_ingreso: header.fecha_ingreso || undefined,
        recibe_responsable_id: header.recibe_responsable_id
          ? Number(header.recibe_responsable_id)
          : undefined,
        observaciones: header.observaciones.trim() || undefined,
        ...datosIngresoPayload(ingreso),
        equipos: equipos.map((eq) => ({
          proforma_item: eq.principalUid ? undefined : eq.proforma_item,
          // Fila enlazada: posición de su equipo principal dentro de esta lista.
          equipo_principal_indice: eq.principalUid
            ? equipos.findIndex((p) => p.uid === eq.principalUid)
            : undefined,
          equipo_descripcion: eq.equipo_descripcion.trim(),
          marca: eq.marca.trim() || undefined,
          modelo: eq.modelo.trim() || undefined,
          codigo_serie: eq.codigo_serie.trim() || undefined,
          codigo_cmee: eq.codigo_cmee.trim() || undefined,
          accesorios: eq.accesorios.trim() || undefined,
          requerimientos_calibracion:
            eq.requerimientos_calibracion.trim() || undefined,
          tipo_requerimiento: eq.tipo_requerimiento || undefined,
          laboratorio_id: Number(eq.laboratorio_id),
          sub_area_id: eq.sub_area_id ? Number(eq.sub_area_id) : undefined,
          fecha_ingreso_laboratorio:
            eq.fecha_ingreso_laboratorio || undefined,
          foto_ids: eq.principalUid ? undefined : eq.fotos.map((f) => f.id),
        })),
      });

      toast({
        message: res.data?.orden_trabajo_fisica
          ? `Orden de trabajo ${res.data.orden_trabajo_fisica} guardada correctamente.`
          : 'Orden de trabajo guardada correctamente.',
      });
      onSuccess();
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { message?: string } } };
      await alert(
        { message: apiErr?.response?.data?.message || 'Error al guardar la orden de trabajo' },
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // ------------------------------------------------------------------
  // Render helpers
  // ------------------------------------------------------------------
  const inputClass = (field: string) =>
    `block w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
      errors[field] ? 'border-destructive' : 'border-input'
    }`;

  return (
    <>
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* ============================================================== */}
      {/* SECTION 1: DATOS DE LA ORDEN (Cabecera) */}
      {/* ============================================================== */}
      {/* PATCH: card bg-white p-6 rounded-lg shadow-sm */}
      <div className="bg-white p-6 rounded-lg shadow-sm border border-border">
        <h2 className="mb-5 text-base font-semibold text-foreground">
          Datos de la Orden (Cabecera)
        </h2>

        {/* PATCH: grid de 4 columnas para los campos de cabecera */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* N° de orden: lo asigna el sistema al guardar (RF-28) */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-foreground">
              N° de orden
            </label>
            <div className="flex min-h-[38px] items-center rounded-md border border-dashed border-input bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              Se asigna al guardar (OT-año-número)
            </div>
          </div>

          {/* N° Proforma */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-foreground">
              Proforma <span className="text-destructive">*</span>
            </label>
            <select
              name="proforma_id"
              value={header.proforma_id}
              disabled={!header.cliente_id}
              onChange={(e) => {
                const id = e.target.value;
                const pf = proformas.find((p) => p.id === Number(id));
                setHeader((prev) => ({
                  ...prev,
                  proforma_id: id,
                  n_proforma: pf ? pf.numero : '',
                }));
                void cargarEquipos(id);
                if (errors.proforma_id) {
                  setErrors((prev) => {
                    const next = { ...prev };
                    delete next.proforma_id;
                    return next;
                  });
                }
              }}
              className={inputClass('proforma_id')}
            >
              <option value="">
                {header.cliente_id ? '— Seleccione la proforma —' : 'Primero elija el cliente'}
              </option>
              {proformasDelCliente.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.numero}
                </option>
              ))}
            </select>
            {errors.proforma_id && (
              <p className="mt-1 text-xs text-destructive">{errors.proforma_id}</p>
            )}
            {header.cliente_id && proformasDelCliente.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">
                {proformasSinFirmar > 0
                  ? `El cliente tiene ${proformasSinFirmar} proforma(s) sin firmar. Deben firmarla Servicio al Cliente y el Jefe de SEC.`
                  : 'El cliente no tiene proformas. Créela primero en Financiero → Proformas.'}
              </p>
            )}
          </div>

          {/* Cliente / Unidad */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-sm font-medium text-foreground">
                Cliente / Unidad <span className="text-destructive">*</span>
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
              name="cliente_id"
              value={header.cliente_id}
              onChange={handleHeaderChange}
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

          {/* Fecha de Ingreso */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-foreground">
              Fecha de Ingreso
            </label>
            <CampoFecha
              name="fecha_ingreso"
              value={header.fecha_ingreso}
              onChange={handleHeaderChange}
              className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>

        {/* Observaciones generales de la orden — texto libre del usuario */}
        <div className="mt-4">
          <label className="mb-1.5 block text-sm font-medium text-foreground">
            Observaciones
          </label>
          <textarea
            name="observaciones"
            rows={3}
            placeholder="Notas adicionales sobre la recepción (opcional)…"
            value={header.observaciones}
            onChange={handleHeaderChange}
            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <DatosIngresoOrden
          valor={ingreso}
          onChange={(c, v) => setIngreso((prev) => ({ ...prev, [c]: v }))}
        />

        {/* PATCH: hidden input para recibe_responsable_id (auto-asignado del usuario logueado) */}
        <input
          type="hidden"
          name="recibe_responsable_id"
          value={header.recibe_responsable_id}
        />
      </div>

      {/* ============================================================== */}
      {/* SECTION 2: EQUIPOS A CALIBRAR (Detalle) */}
      {/* ============================================================== */}
      {/* PATCH: card bg-white p-6 rounded-lg shadow-sm */}
      <div className="bg-white p-6 rounded-lg shadow-sm border border-border">
        <div className="flex items-center justify-between mb-5">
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

        {/* PATCH: overflow-x-auto para evitar ruptura en pantallas estrechas */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-border text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {/* PATCH: min-w por columna para legibilidad */}
                <th className="px-3 py-3 min-w-[140px]">Código CMEE</th>
                <th className="px-3 py-3 min-w-[180px]">Descripción</th>
                <th className="px-3 py-3 min-w-[110px]">
                  Fotos{minimoFotos > 0 && <span className="text-destructive"> *</span>}
                </th>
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
                    eq.principalUid ? 'bg-sky-50/60' : ''
                  }`}
                >
                  {/* PATCH: orden de columnas según layout Excel */}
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
                    {eq.principalUid && (
                      <p className="mt-1 text-xs font-medium text-sky-700">
                        ↳ Mismo equipo, en otro laboratorio
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    {!eq.principalUid && (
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
                      // Solo se despliega si el laboratorio elegido
                      // realmente se divide en más de una sub-área — la
                      // inmensa mayoría no, así que no aparece nada extra.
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
                        handleEquipoChange(i, 'fecha_ingreso_laboratorio', e.target.value)
                      }
                      className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </td>
                  <td className="px-3 py-2.5 text-center align-top">
                    {!eq.principalUid && (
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
                      title="Eliminar equipo"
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
            libres={(i) =>
              i.pendiente -
              equipos.filter((e) => !e.principalUid && e.proforma_item === i.orden).length
            }
            onAgregar={(i) =>
              setEquipos((prev) => [...prev, { ...equipoVacio(), ...datosDeItem(i) }])
            }
          />
        )}

        {/* PATCH: botón alternativo para agregar al final del detalle */}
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

      {/* ============================================================== */}
      {/* FOOTER */}
      {/* ============================================================== */}
      {/* PATCH: card bg-white p-6 rounded-lg shadow-sm */}
      <div className="bg-white p-6 rounded-lg shadow-sm border border-border flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="inline-flex items-center justify-center rounded-md bg-secondary px-5 py-2.5 text-sm font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary/80 disabled:pointer-events-none disabled:opacity-50"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Guardando…
            </>
          ) : (
            'Guardar Orden'
          )}
        </button>
      </div>
    </form>

    <ClienteFormModal
      open={isClienteModalOpen}
      onClose={() => setIsClienteModalOpen(false)}
      onSuccess={handleClienteCreado}
    />
    </>
  );
}
