import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { Modal } from '../../../shared/components/molecules/Modal';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import {
  CategoriaInsumo,
  ProductoInventario,
  UNIDAD_OPCIONES,
  btnPrimarioCls,
  btnSecundarioCls,
  inputCls,
  labelCls,
} from '../inventarioUtils';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Si se pasa, el modal edita ese producto; si no, crea uno nuevo. */
  producto?: ProductoInventario | null;
}

/**
 * Alta/edición de productos del inventario. El stock no se edita aquí: en
 * alta, `stock_inicial` genera automáticamente la primera ENTRADA del
 * kardex; en edición, el stock solo cambia mediante movimientos.
 */
export default function ProductoFormModal({ isOpen, onClose, producto }: Props) {
  const queryClient = useQueryClient();
  const { alert, pedirMotivo } = useAlert();
  const { toast } = useToast();
  const esEdicion = !!producto;

  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [unidad, setUnidad] = useState('');
  const [stockInicial, setStockInicial] = useState('');
  const [stockMinimo, setStockMinimo] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [activo, setActivo] = useState(true);
  // Los mensajes por campo se muestran tras el primer intento de guardar.
  const [intentoEnvio, setIntentoEnvio] = useState(false);

  // Sincronizar el formulario cada vez que se abre (alta o edición).
  useEffect(() => {
    if (!isOpen) return;
    setNombre(producto?.nombre ?? '');
    setDescripcion(producto?.descripcion ?? '');
    setCategoriaId(producto ? String(producto.categoria_id) : '');
    setUnidad(producto?.unidad ?? '');
    setStockInicial('');
    setStockMinimo(producto ? String(Number(producto.stock_minimo)) : '');
    setUbicacion(producto?.ubicacion ?? '');
    setActivo(producto?.activo ?? true);
    setIntentoEnvio(false);
  }, [isOpen, producto]);

  const { data: categorias = [], isLoading: cargandoCategorias } = useQuery<CategoriaInsumo[]>({
    queryKey: ['inventario-categorias'],
    queryFn: async () => {
      const res = await api.get('/inventario/categorias');
      return res.data;
    },
    enabled: isOpen,
  });

  // Vista previa del código que asignará el sistema según la categoría.
  const { data: previsto } = useQuery<{ codigo: string }>({
    queryKey: ['inventario-siguiente-codigo', categoriaId],
    queryFn: async () =>
      (await api.get('/inventario/productos/siguiente-codigo', { params: { categoria_id: categoriaId } })).data,
    enabled: isOpen && !esEdicion && categoriaId !== '',
    staleTime: 0,
    gcTime: 0,
  });

  const guardarMutation = useMutation({
    mutationFn: async ({
      payload,
      motivo,
    }: {
      payload: Record<string, unknown>;
      motivo?: string;
    }) => {
      if (esEdicion) {
        await api.patch(`/inventario/productos/${producto!.id}`, payload, { motivo });
      } else {
        await api.post('/inventario/productos', payload);
      }
    },
    onSuccess: () => {
      toast({
        message: esEdicion ? 'Producto actualizado.' : 'Producto registrado en el inventario.',
      });
      void queryClient.invalidateQueries({ queryKey: ['inventario-productos'] });
      void queryClient.invalidateQueries({ queryKey: ['inventario-producto'] });
      void queryClient.invalidateQueries({ queryKey: ['inventario-movimientos'] });
      void queryClient.invalidateQueries({ queryKey: ['inventario-alertas'] });
      onClose();
    },
    onError: (err: unknown) => {
      const apiErr = err as { response?: { data?: { message?: string } } };
      void alert({
        message: apiErr?.response?.data?.message || 'No se pudo guardar el producto.',
      });
    },
  });

  // Todos los campos son obligatorios. En las cantidades, 0 es un valor válido
  // pero debe escribirse.
  const errorCantidad = (v: string) => {
    if (v.trim() === '') return 'Campo obligatorio (puede ser 0).';
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? '' : 'Ingrese un número igual o mayor a 0.';
  };
  const requerido = (v: string) => (v.trim() === '' ? 'Campo obligatorio.' : '');
  const comprobaciones = {
    nombre: requerido(nombre),
    categoria: requerido(categoriaId),
    unidad: requerido(unidad),
    stockInicial: esEdicion ? '' : errorCantidad(stockInicial),
    stockMinimo: errorCantidad(stockMinimo),
    ubicacion: requerido(ubicacion),
    descripcion: requerido(descripcion),
  };
  const validado = Object.values(comprobaciones).every((m) => m === '');
  const errores: Partial<typeof comprobaciones> = intentoEnvio ? comprobaciones : {};

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIntentoEnvio(true);
    if (!validado || guardarMutation.isPending) return;

    // Toda edición (PATCH) exige motivo: lo pide el interceptor de auditoría
    // y queda en la bitácora, igual que en el resto de los módulos.
    let motivo: string | null = null;
    if (esEdicion) {
      motivo = await pedirMotivo({
        title: 'Guardar cambios',
        message: `Va a modificar el producto "${producto?.codigo}" — ${producto?.nombre}.`,
        confirmLabel: 'Guardar',
      });
      if (!motivo) return;
    }

    const payload: Record<string, unknown> = {
      nombre: nombre.trim(),
      descripcion: descripcion.trim(),
      unidad,
      categoria_id: Number(categoriaId),
      stock_minimo: Number(stockMinimo),
      ubicacion: ubicacion.trim(),
    };
    if (esEdicion) {
      payload.activo = activo;
    } else {
      payload.stock_inicial = Number(stockInicial);
    }
    guardarMutation.mutate({ payload, motivo: motivo ?? undefined });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={esEdicion ? `Editar producto — ${producto?.codigo}` : 'Nuevo producto / insumo'}
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <p className="text-xs text-slate-500">Todos los campos son obligatorios (*).</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="prod-codigo">
              Código (automático)
            </label>
            <input
              id="prod-codigo"
              className={`${inputCls} bg-slate-100 text-slate-500`}
              value={esEdicion ? (producto?.codigo ?? '') : (previsto?.codigo ?? '')}
              placeholder="Elija la categoría"
              readOnly
              tabIndex={-1}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="prod-nombre">
              Nombre *
            </label>
            <input
              id="prod-nombre"
              className={inputCls}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Reactivos, gases, patrones…"
              maxLength={200}
              autoFocus
              required
            />
            {errores.nombre && <p className="mt-1 text-xs text-red-600">{errores.nombre}</p>}
          </div>
          <div>
            <label className={labelCls} htmlFor="prod-categoria">
              Categoría *
            </label>
            <select
              id="prod-categoria"
              className={inputCls}
              value={categoriaId}
              onChange={(e) => setCategoriaId(e.target.value)}
              disabled={cargandoCategorias}
            >
              <option value="">
                {cargandoCategorias ? 'Cargando…' : 'Seleccione…'}
              </option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
            {errores.categoria && <p className="mt-1 text-xs text-red-600">{errores.categoria}</p>}
          </div>
          <div>
            <label className={labelCls} htmlFor="prod-unidad">
              Unidad de medida *
            </label>
            <select
              id="prod-unidad"
              className={inputCls}
              value={unidad}
              onChange={(e) => setUnidad(e.target.value)}
              required
            >
              <option value="">Seleccione…</option>
              {UNIDAD_OPCIONES.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
            {errores.unidad && <p className="mt-1 text-xs text-red-600">{errores.unidad}</p>}
          </div>
          {!esEdicion && (
            <div>
              <label className={labelCls} htmlFor="prod-stock-inicial">
                Stock inicial *
              </label>
              <input
                id="prod-stock-inicial"
                type="number"
                min={0}
                step="any"
                className={inputCls}
                value={stockInicial}
                onChange={(e) => setStockInicial(e.target.value)}
                required
              />
              {errores.stockInicial && <p className="mt-1 text-xs text-red-600">{errores.stockInicial}</p>}
              <p className="mt-1 text-xs text-slate-400">
                Se registra como la primera entrada en el kardex.
              </p>
            </div>
          )}
          <div>
            <label className={labelCls} htmlFor="prod-stock-minimo">
              Stock mínimo (alerta) *
            </label>
            <input
              id="prod-stock-minimo"
              type="number"
              min={0}
              step="any"
              className={inputCls}
              value={stockMinimo}
              onChange={(e) => setStockMinimo(e.target.value)}
              required
            />
            {errores.stockMinimo && <p className="mt-1 text-xs text-red-600">{errores.stockMinimo}</p>}
            <p className="mt-1 text-xs text-slate-400">
              0 = sin control de mínimo (no genera alertas).
            </p>
          </div>
          <div>
            <label className={labelCls} htmlFor="prod-ubicacion">
              Ubicación (estante / almacén) *
            </label>
            <input
              id="prod-ubicacion"
              className={inputCls}
              value={ubicacion}
              onChange={(e) => setUbicacion(e.target.value)}
              placeholder="Almacén central, Estante 3…"
              maxLength={150}
              required
            />
            {errores.ubicacion && <p className="mt-1 text-xs text-red-600">{errores.ubicacion}</p>}
          </div>
          {esEdicion && (
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={activo}
                  onChange={(e) => setActivo(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Producto activo
              </label>
            </div>
          )}
        </div>

        <div>
          <label className={labelCls} htmlFor="prod-descripcion">
            Descripción *
          </label>
          <textarea
            id="prod-descripcion"
            className={inputCls}
            rows={2}
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Presentación, proveedor habitual, observaciones…"
            required
          />
          {errores.descripcion && <p className="mt-1 text-xs text-red-600">{errores.descripcion}</p>}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecundarioCls}>
            Cancelar
          </button>
          <button type="submit" disabled={guardarMutation.isPending} className={btnPrimarioCls}>
            {guardarMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {esEdicion ? 'Guardar cambios' : 'Registrar producto'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
