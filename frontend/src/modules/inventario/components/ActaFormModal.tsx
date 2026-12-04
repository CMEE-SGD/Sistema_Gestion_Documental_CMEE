import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { Modal } from '../../../shared/components/molecules/Modal';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import {
  MOTIVO_MOVIMIENTO_LABEL,
  ProductoInventario,
  UNIDAD_LABEL,
  btnPrimarioCls,
  btnSecundarioCls,
  inputCls,
  labelCls,
} from '../inventarioUtils';
import { Acta, Firmante, opcionFirmante, puedeSerElegido } from '../actas';
import { SelectBuscable } from '../../../shared/components/molecules/SelectBuscable';

const MOTIVOS = ['CONSUMO_LABORATORIO', 'MERMA', 'DEVOLUCION', 'OTRO'];
const MAX_RENGLONES = 15;
const renglonVacio = () => ({ producto_id: '', cantidad: '' });
const vacio = { motivo: '', destino: '', autoriza_id: '', entrega_id: '', recibe_id: '' };

const ROLES = [
  { campo: 'autoriza_id', titulo: 'Autoriza' },
  { campo: 'entrega_id', titulo: 'Entrega' },
  { campo: 'recibe_id', titulo: 'Recibe' },
] as const;

/** Alta de un acta de entrega-recepción. Todos los campos son obligatorios. */
export default function ActaFormModal({
  isOpen,
  onClose,
  onCreada,
}: {
  isOpen: boolean;
  onClose: () => void;
  onCreada: (acta: Acta) => void;
}) {
  const queryClient = useQueryClient();
  const { alert } = useAlert();
  const { toast } = useToast();
  const [form, setForm] = useState(vacio);
  const [renglones, setRenglones] = useState([renglonVacio()]);

  useEffect(() => {
    if (!isOpen) return;
    setForm(vacio);
    setRenglones([renglonVacio()]);
  }, [isOpen]);

  const { data: personas = [] } = useQuery<Firmante[]>({
    queryKey: ['inventario-actas-firmantes'],
    queryFn: async () => (await api.get('/inventario/actas/firmantes')).data,
    enabled: isOpen,
  });
  const { data: productos = [] } = useQuery<ProductoInventario[]>({
    queryKey: ['inventario-productos'],
    queryFn: async () => (await api.get('/inventario/productos')).data,
    enabled: isOpen,
  });

  const crear = useMutation({
    mutationFn: async () =>
      (
        await api.post('/inventario/actas', {
          motivo: form.motivo,
          destino: form.destino.trim(),
          autoriza_id: Number(form.autoriza_id),
          entrega_id: Number(form.entrega_id),
          recibe_id: Number(form.recibe_id),
          detalles: renglones.map((r) => ({
            producto_id: Number(r.producto_id),
            cantidad: Number(r.cantidad),
          })),
        })
      ).data as Acta,
    onSuccess: (acta) => {
      toast({ message: `Acta ${acta.codigo} creada. Falta la firma de quien autoriza.` });
      void queryClient.invalidateQueries({ queryKey: ['inventario-actas'] });
      onCreada(acta);
    },
    onError: (err: unknown) => {
      const m = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
      void alert({ message: Array.isArray(m) ? m.join('. ') : m || 'No se pudo crear el acta.' });
    },
  });

  const cambiar = (campo: keyof typeof vacio, valor: string) => setForm((f) => ({ ...f, [campo]: valor }));
  const cambiarRenglon = (i: number, campo: 'producto_id' | 'cantidad', valor: string) =>
    setRenglones((rs) => rs.map((r, j) => (j === i ? { ...r, [campo]: valor } : r)));

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!crear.isPending) crear.mutate();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Nueva acta de entrega-recepción">
      <form onSubmit={enviar} className="space-y-4">
        <p className="text-xs text-slate-500">Todos los campos son obligatorios (*).</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="acta-motivo">Motivo *</label>
            <select id="acta-motivo" className={inputCls} value={form.motivo} onChange={(e) => cambiar('motivo', e.target.value)} required>
              <option value="">Seleccione…</option>
              {MOTIVOS.map((m) => <option key={m} value={m}>{MOTIVO_MOVIMIENTO_LABEL[m]}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="acta-destino">Destino *</label>
            <input id="acta-destino" className={inputCls} value={form.destino} onChange={(e) => cambiar('destino', e.target.value)} placeholder="Laboratorio, sección o comisión" maxLength={200} required />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {ROLES.map((rol) => (
            <div key={rol.campo}>
              <label className={labelCls} htmlFor={rol.campo}>{rol.titulo} *</label>
              <SelectBuscable
                id={rol.campo}
                required
                value={form[rol.campo]}
                onChange={(v) => cambiar(rol.campo, v)}
                options={personas
                  // Los tres firmantes deben ser personas distintas.
                  .filter((p) => !ROLES.some((o) => o.campo !== rol.campo && form[o.campo] === String(p.id)))
                  .map((p) => ({ value: String(p.id), label: opcionFirmante(p), disabled: !puedeSerElegido(p) }))}
                placeholder="Escriba para buscar…"
                className={inputCls}
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-slate-500">
          Quien no tiene acceso al módulo firma con un enlace que se genera desde el acta.
        </p>

        <div>
          <span className={labelCls}>Productos *</span>
          <div className="space-y-2">
            {renglones.map((r, i) => {
              const elegido = productos.find((p) => String(p.id) === r.producto_id);
              return (
                <div key={i} className="flex flex-wrap items-start gap-2">
                  <select className={`${inputCls} flex-1 min-w-[200px]`} value={r.producto_id} onChange={(e) => cambiarRenglon(i, 'producto_id', e.target.value)} aria-label="Producto" required>
                    <option value="">Producto…</option>
                    {productos
                      .filter((p) => String(p.id) === r.producto_id || !renglones.some((x) => x.producto_id === String(p.id)))
                      .map((p) => (
                        <option key={p.id} value={p.id} disabled={Number(p.stock_actual) <= 0}>
                          {p.codigo} — {p.nombre} (hay {Number(p.stock_actual)} {UNIDAD_LABEL[p.unidad] ?? p.unidad})
                        </option>
                      ))}
                  </select>
                  <input type="number" className={`${inputCls} w-28`} min="0.001" step="any" max={elegido ? Number(elegido.stock_actual) : undefined} value={r.cantidad} onChange={(e) => cambiarRenglon(i, 'cantidad', e.target.value)} placeholder="Cantidad" aria-label="Cantidad" required />
                  <button type="button" onClick={() => setRenglones((rs) => rs.filter((_, j) => j !== i))} disabled={renglones.length === 1} className="p-2 text-slate-400 hover:text-red-600 disabled:opacity-30" title="Quitar producto">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
          {renglones.length < MAX_RENGLONES && (
            <button type="button" onClick={() => setRenglones((rs) => [...rs, renglonVacio()])} className="mt-2 flex items-center gap-1 text-sm text-blue-600 hover:underline">
              <Plus className="h-4 w-4" /> Agregar producto
            </button>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecundarioCls}>Cancelar</button>
          <button type="submit" disabled={crear.isPending} className={btnPrimarioCls}>
            {crear.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Crear acta
          </button>
        </div>
      </form>
    </Modal>
  );
}
