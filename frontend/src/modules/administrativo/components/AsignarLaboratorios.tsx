// RF-24: el Jefe de Departamento Técnico revisa la orden completa y, en la misma
// vista, asigna el laboratorio de cada equipo.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import CampoFecha from '../../../shared/components/atoms/CampoFecha';
import { fechaHoy } from '../../../shared/utils/fechaHoy';
import VistaDetalleOrden, {
  otrosLaboratorios,
  type EquipoResumen,
  type OrdenTrabajoDetalle,
} from './VistaDetalleOrden';
import { urlFoto } from './FotosEquipo';

interface Asignacion {
  laboratorio_id: string;
  sub_area_id: string;
}

interface Laboratorio {
  id: number;
  nombre: string;
}

const CAMPO =
  'block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** El laboratorio solo se asigna o cambia antes de que el equipo tenga técnico. */
const sePuedeAsignar = (eq: EquipoResumen) => eq.estado === 'EN_ESPERA' && !eq.tecnico_id;

const actual = (eq: EquipoResumen): Asignacion[] => {
  const subArea = (eq as EquipoResumen & { sub_area?: { id: number } | null }).sub_area;
  return [
    {
      laboratorio_id: eq.laboratorio?.id ? String(eq.laboratorio.id) : '',
      sub_area_id: subArea?.id ? String(subArea.id) : '',
    },
  ];
};

function FilaLaboratorio({
  fila,
  laboratorios,
  onChange,
  onQuitar,
}: {
  fila: Asignacion;
  laboratorios: Laboratorio[];
  onChange: (fila: Asignacion) => void;
  onQuitar?: () => void;
}) {
  // Casi ningún laboratorio se divide en sub-áreas: solo entonces se pregunta.
  const { data: subAreas } = useQuery<{ id: number; nombre: string }[]>({
    queryKey: ['sub-areas', fila.laboratorio_id],
    queryFn: async () => (await api.get(`/laboratorios/${fila.laboratorio_id}/sub-areas`)).data,
    enabled: !!fila.laboratorio_id,
  });
  return (
    <div className="flex items-start gap-2">
      <div className="flex-1 space-y-1.5">
        <select
          aria-label="Laboratorio"
          value={fila.laboratorio_id}
          onChange={(e) => onChange({ laboratorio_id: e.target.value, sub_area_id: '' })}
          className={CAMPO}
        >
          <option value="">Seleccione el laboratorio…</option>
          {laboratorios.map((l) => (
            <option key={l.id} value={l.id}>
              {l.nombre}
            </option>
          ))}
        </select>
        {subAreas && subAreas.length > 1 && (
          <select
            aria-label="Sub-área"
            value={fila.sub_area_id}
            onChange={(e) => onChange({ ...fila, sub_area_id: e.target.value })}
            className={CAMPO}
          >
            <option value="">Sub-área: sin especificar</option>
            {subAreas.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        )}
      </div>
      {onQuitar && (
        <button
          type="button"
          onClick={onQuitar}
          title="Quitar este laboratorio"
          className="rounded-md p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor?: string | null }) {
  return (
    <div>
      <span className="block text-xs font-medium uppercase tracking-wide text-slate-400">{etiqueta}</span>
      <span className="whitespace-pre-wrap">{valor || '—'}</span>
    </div>
  );
}

function AsignarLaboratorios({ orden, onClose }: { orden: OrdenTrabajoDetalle; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { alert } = useAlert();
  const { toast } = useToast();
  // Solo lo que el jefe ha cambiado; el resto se lee de la orden.
  const [cambios, setCambios] = useState<Record<number, Asignacion[]>>({});
  const [fecha, setFecha] = useState(fechaHoy);

  const { data: laboratorios } = useQuery<Laboratorio[]>({
    queryKey: ['laboratorios', 'selector'],
    queryFn: async () => (await api.get('/laboratorios')).data,
  });

  const filasDe = (eq: EquipoResumen) => cambios[eq.id] ?? actual(eq);
  const modificados = orden.equipos.filter(
    (eq) => sePuedeAsignar(eq) && cambios[eq.id] && JSON.stringify(cambios[eq.id]) !== JSON.stringify(actual(eq)),
  );
  const incompletos = modificados.some((eq) => filasDe(eq).some((f) => !f.laboratorio_id));
  const sinLaboratorio = orden.equipos.filter((eq) => !eq.laboratorio).length;

  const mutation = useMutation({
    mutationFn: async () => {
      // Uno por uno: si uno falla, los anteriores ya quedan asignados.
      for (const eq of modificados) {
        try {
          await api.patch(`/recepcion-equipos/${eq.id}/laboratorio`, {
            asignaciones: filasDe(eq).map((f) => ({
              laboratorio_id: Number(f.laboratorio_id),
              sub_area_id: f.sub_area_id ? Number(f.sub_area_id) : undefined,
            })),
            fecha_ingreso_laboratorio: fecha || undefined,
          });
        } catch (err) {
          const apiErr = err as { response?: { data?: { message?: string } } };
          throw new Error(
            `${eq.equipo_descripcion}: ${apiErr?.response?.data?.message || 'no se pudo asignar el laboratorio'}`,
          );
        }
      }
    },
    onSuccess: () => {
      toast({ message: 'Laboratorio asignado correctamente.' });
      // Si ya no queda ningún equipo sin laboratorio, se cierra la orden.
      const pendientes = orden.equipos.filter((eq) => !eq.laboratorio && !modificados.includes(eq));
      setCambios({});
      if (pendientes.length === 0) onClose();
    },
    onError: (err: Error) => {
      void alert({ message: err.message });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['bandeja-trabajo'] }),
  });

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
        Equipos recibidos ({orden.equipos.length}) — asigne el laboratorio
      </h3>

      {orden.equipos.map((eq, i) => {
        const filas = filasDe(eq);
        const cambiar = (nuevas: Asignacion[]) => setCambios((prev) => ({ ...prev, [eq.id]: nuevas }));
        const otros = otrosLaboratorios(eq);
        return (
          <div key={eq.id} className="grid gap-4 rounded-lg border border-slate-300 p-4 lg:grid-cols-[1fr_22rem]">
            <div className="space-y-3 text-sm">
              <p className="font-semibold text-foreground">
                {i + 1}. {eq.equipo_descripcion}
              </p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
                <Dato etiqueta="Marca" valor={eq.marca} />
                <Dato etiqueta="Modelo" valor={eq.modelo} />
                <Dato etiqueta="Serie" valor={eq.codigo_serie} />
                <Dato etiqueta="Código CMEE" valor={eq.codigo_cmee} />
              </div>
              <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                <Dato etiqueta="Requerimiento de calibración" valor={eq.requerimientos_calibracion} />
                <Dato etiqueta="Accesorios" valor={eq.accesorios} />
              </div>
              {!!eq.fotos?.length && (
                <div className="flex flex-wrap gap-2">
                  {eq.fotos.map((f) => (
                    <a key={f.id} href={urlFoto(f)} target="_blank" rel="noreferrer" title={f.nombre_original}>
                      <img src={urlFoto(f)} alt={f.nombre_original} className="h-20 w-20 rounded border border-slate-300 object-cover" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 lg:border-l lg:border-slate-200 lg:pl-4">
              <span className="block text-sm font-medium text-foreground">Laboratorio</span>
              {sePuedeAsignar(eq) ? (
                <>
                  {filas.map((fila, j) => (
                    <FilaLaboratorio
                      key={j}
                      fila={fila}
                      laboratorios={laboratorios ?? []}
                      onChange={(nueva) => cambiar(filas.map((f, k) => (k === j ? nueva : f)))}
                      onQuitar={j > 0 ? () => cambiar(filas.filter((_, k) => k !== j)) : undefined}
                    />
                  ))}
                  <button
                    type="button"
                    onClick={() => cambiar([...filas, { laboratorio_id: '', sub_area_id: '' }])}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                  >
                    <Plus className="h-3.5 w-3.5" /> Calibrar además en otro laboratorio
                  </button>
                </>
              ) : (
                <p className="text-sm">
                  {eq.laboratorio?.nombre || 'Por asignar'}
                  <span className="block text-xs text-muted-foreground">Ya no se puede cambiar.</span>
                </p>
              )}
              {otros.length > 0 && <p className="text-xs font-medium text-sky-700">También en: {otros.join(', ')}</p>}
            </div>
          </div>
        );
      })}

      {/* Siempre a la vista, aunque la orden tenga muchos equipos. */}
      <div className="sticky bottom-0 flex flex-wrap items-end justify-between gap-3 rounded-lg border border-border bg-background p-4 shadow-lg">
        <label className="text-sm font-medium text-foreground">
          Fecha de ingreso al laboratorio
          <CampoFecha value={fecha} onChange={(e) => setFecha(e.target.value)} className={`${CAMPO} mt-1`} />
        </label>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">
            {sinLaboratorio ? `${sinLaboratorio} equipo(s) sin laboratorio` : 'Todos tienen laboratorio'}
          </span>
          <button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={modificados.length === 0 || incompletos || mutation.isPending}
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Asignar{modificados.length ? ` (${modificados.length} equipo${modificados.length > 1 ? 's' : ''})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Orden completa (con todos sus equipos) para revisar y asignar laboratorios. */
export default function OrdenPorAsignar({ ordenId, onClose }: { ordenId: number; onClose: () => void }) {
  // La clave empieza con 'bandeja-trabajo' para refrescarse con la bandeja.
  const { data: orden, isError } = useQuery<OrdenTrabajoDetalle>({
    queryKey: ['bandeja-trabajo', 'orden', ordenId],
    queryFn: async () => (await api.get(`/recepcion-equipos/${ordenId}`)).data,
  });

  if (!orden) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
        <div className="rounded-lg bg-white p-6 text-sm shadow-lg">
          {isError ? 'No se pudo cargar la orden. Haga clic para cerrar.' : <Loader2 className="h-6 w-6 animate-spin" />}
        </div>
      </div>
    );
  }

  return (
    <VistaDetalleOrden
      orden={orden}
      onClose={onClose}
      seccionEquipos={<AsignarLaboratorios orden={orden} onClose={onClose} />}
    />
  );
}
