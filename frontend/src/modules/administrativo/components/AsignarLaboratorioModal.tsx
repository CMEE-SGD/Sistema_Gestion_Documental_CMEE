// RF-24: el Jefe de Departamento Técnico revisa lo pedido y asigna laboratorio.
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import CampoFecha from '../../../shared/components/atoms/CampoFecha';

export interface EquipoPorAsignar {
  id: number;
  descripcion: string;
  detalle: string;
  requerimientos: string;
  laboratorioId: number | null;
}

interface Asignacion {
  laboratorio_id: string;
  sub_area_id: string;
}

const CAMPO =
  'block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());

function FilaLaboratorio({
  fila,
  laboratorios,
  onChange,
  onQuitar,
}: {
  fila: Asignacion;
  laboratorios: { id: number; nombre: string }[];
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

export default function AsignarLaboratorioModal({
  equipo,
  onClose,
}: {
  equipo: EquipoPorAsignar | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { alert } = useAlert();
  const { toast } = useToast();
  const [filas, setFilas] = useState<Asignacion[]>([]);
  const [fecha, setFecha] = useState(hoy);

  useEffect(() => {
    if (!equipo) return;
    setFilas([{ laboratorio_id: equipo.laboratorioId ? String(equipo.laboratorioId) : '', sub_area_id: '' }]);
    setFecha(hoy());
  }, [equipo]);

  const { data: laboratorios } = useQuery<{ id: number; nombre: string }[]>({
    queryKey: ['laboratorios', 'selector'],
    queryFn: async () => (await api.get('/laboratorios')).data,
    enabled: !!equipo,
  });

  const mutation = useMutation({
    mutationFn: async () =>
      api.patch(`/recepcion-equipos/${equipo!.id}/laboratorio`, {
        asignaciones: filas.map((f) => ({
          laboratorio_id: Number(f.laboratorio_id),
          sub_area_id: f.sub_area_id ? Number(f.sub_area_id) : undefined,
        })),
        fecha_ingreso_laboratorio: fecha || undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bandeja-trabajo'] });
      toast({ message: 'Laboratorio asignado correctamente.' });
      onClose();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({ message: apiErr?.response?.data?.message || 'Error al asignar el laboratorio' });
    },
  });

  if (!equipo) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="relative mx-4 w-full max-w-lg rounded-xl border border-border bg-popover text-popover-foreground shadow-lg">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="text-lg font-semibold">Asignar laboratorio</h2>
          <button
            type="button"
            onClick={onClose}
            title="Cerrar"
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <div className="max-h-[70vh] space-y-4 overflow-y-auto p-6">
            <div className="rounded-md bg-muted/40 p-3 text-sm">
              <p className="font-medium text-foreground">{equipo.descripcion}</p>
              {equipo.detalle && <p className="text-muted-foreground">{equipo.detalle}</p>}
              <p className="text-muted-foreground">
                Requerimiento: {equipo.requerimientos || 'sin indicar'}
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-medium text-foreground">Laboratorio</span>
              {filas.map((fila, i) => (
                <FilaLaboratorio
                  key={i}
                  fila={fila}
                  laboratorios={laboratorios ?? []}
                  onChange={(nueva) => setFilas((prev) => prev.map((f, j) => (j === i ? nueva : f)))}
                  onQuitar={i > 0 ? () => setFilas((prev) => prev.filter((_, j) => j !== i)) : undefined}
                />
              ))}
              <button
                type="button"
                onClick={() => setFilas((prev) => [...prev, { laboratorio_id: '', sub_area_id: '' }])}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
              >
                <Plus className="h-3.5 w-3.5" /> Calibrar además en otro laboratorio
              </button>
            </div>

            <div>
              <span className="mb-1.5 block text-sm font-medium text-foreground">
                Fecha de ingreso al laboratorio
              </span>
              <CampoFecha value={fecha} onChange={(e) => setFecha(e.target.value)} className={CAMPO} />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 rounded-b-xl border-t border-border bg-muted/30 p-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground hover:bg-secondary/80"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={filas.some((f) => !f.laboratorio_id) || mutation.isPending}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
            >
              {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Asignar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
