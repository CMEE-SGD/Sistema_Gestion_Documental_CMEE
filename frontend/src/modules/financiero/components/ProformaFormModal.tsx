// Alta y edición de proformas con los campos del formato AC1.1.F3-2: datos del cliente,
// tabla de ítems, totales con IVA, observaciones técnicas y firmantes.

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, Loader2, Plus, Trash2, UserPlus, X } from 'lucide-react';
import ClienteFormModal, {
  type ClienteInstitucionalCreado,
} from '../../administrativo/components/ClienteFormModal';
import CampoFecha from '../../../shared/components/atoms/CampoFecha';
import { montoEnLetras } from '../../../shared/utils/montoEnLetras';
import AvisoDatosCliente from '../../../shared/components/atoms/AvisoDatosCliente';
import { datosFaltantes } from '../../../shared/utils/datosCliente';
import type { ItemProforma } from '../../../shared/utils/proformaPdf';
import { fmtMoneda, inputCls, labelCls } from '../pages/financieroUtils';

export interface ClienteProforma {
  id: number;
  nombre: string;
  ruc?: string | null;
  representante?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  email?: string | null;
}

export interface NuevaProforma {
  numero?: string;
  cliente_id: number;
  fecha_emision: string;
  representante: string;
  direccion: string;
  ruc: string;
  telefono: string;
  fax: string;
  email: string;
  iva_porcentaje: number;
  observaciones: string;
  firma_servicio_cliente: string;
  firma_jefe_sec: string;
  items: ItemProforma[];
  archivo?: File;
  /** RF-21: orden original de una proforma adicional. */
  orden_original_id?: number;
}

/** Proforma guardada que se abre para editarla. */
export interface ProformaEditable {
  numero: string;
  cliente_id: number;
  fecha_emision: string;
  representante: string | null;
  direccion: string | null;
  ruc: string | null;
  telefono: string | null;
  fax: string | null;
  email: string | null;
  iva_porcentaje: number | null;
  observaciones: string | null;
  firma_servicio_cliente: string | null;
  firma_jefe_sec: string | null;
  archivo_nombre: string | null;
  items: ItemProforma[];
  ordenes_trabajo: unknown[];
}

interface ItemForm {
  clave: number;
  cantidad: string;
  descripcion: string;
  marca: string;
  modelo: string;
  rango: string;
  puntos: string;
  porDefecto: boolean;
  precio: string;
}

const DATOS_EQUIPO = [
  ['marca', 'Marca', 100],
  ['modelo', 'Modelo', 100],
  ['rango', 'Rango', 150],
] as const;

const DATOS_VACIOS = {
  representante: '',
  direccion: '',
  ruc: '',
  telefono: '',
  fax: '',
  email: '',
};

/** Los datos de la ficha del cliente que se copian en la proforma. */
const datosDe = (c: ClienteProforma | undefined) => ({
  representante: c?.representante ?? '',
  direccion: c?.direccion ?? '',
  ruc: c?.ruc ?? '',
  telefono: c?.telefono ?? '',
  fax: '',
  email: c?.email ?? '',
});

const itemVacio = (clave: number): ItemForm => ({
  clave,
  cantidad: '1',
  descripcion: '',
  marca: '',
  modelo: '',
  rango: '',
  puntos: '',
  porDefecto: false,
  precio: '',
});

const redondear = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Fecha local de hoy en formato YYYY-MM-DD (toISOString daría la de UTC). */
const hoy = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/**
 * Número que le toca a la siguiente proforma del año en curso:
 * SAC-NNNN-CMEE-<año>, después del mayor ya registrado.
 */
function siguienteNumero(existentes: string[]): string {
  const anio = hoy().slice(0, 4);
  const formato = new RegExp(`^SAC-(\\d+)-CMEE-${anio}$`);
  const mayor = existentes.reduce(
    (max, numero) => Math.max(max, Number(formato.exec(numero)?.[1] ?? 0)),
    0,
  );
  return `SAC-${String(mayor + 1).padStart(4, '0')}-CMEE-${anio}`;
}

export default function ProformaFormModal({
  clientes,
  firmantes,
  numerosExistentes = [],
  inicial,
  adicional,
  onClose,
  onSubmit,
  guardando,
}: {
  clientes: ClienteProforma[];
  /** Firmantes de la última proforma, para no escribirlos cada vez. */
  firmantes: { servicio_cliente: string; jefe_sec: string };
  /** Números ya usados, para proponer el siguiente en una proforma nueva. */
  numerosExistentes?: string[];
  /** Si se indica, el formulario edita esa proforma en lugar de crear una. */
  inicial?: ProformaEditable;
  /** RF-21: proforma nueva por un equipo extra pedido sobre una orden. */
  adicional?: { orden: string; cliente: ClienteProforma };
  onClose: () => void;
  onSubmit: (payload: NuevaProforma) => void;
  guardando: boolean;
}) {
  const queryClient = useQueryClient();
  const [sugerido] = useState(() => siguienteNumero(numerosExistentes));
  const [numero, setNumero] = useState(inicial?.numero ?? sugerido);
  const [fecha, setFecha] = useState(() => inicial?.fecha_emision.slice(0, 10) ?? hoy());
  const [clienteId, setClienteId] = useState<number | ''>(
    inicial?.cliente_id ?? adicional?.cliente.id ?? '',
  );
  // Al editar se parte de lo guardado en la proforma, no de la ficha actual.
  const [datos, setDatos] = useState(() =>
    inicial
      ? {
          representante: inicial.representante ?? '',
          direccion: inicial.direccion ?? '',
          ruc: inicial.ruc ?? '',
          telefono: inicial.telefono ?? '',
          fax: inicial.fax ?? '',
          email: inicial.email ?? '',
        }
      : adicional
        ? datosDe(adicional.cliente)
        : DATOS_VACIOS,
  );
  const [items, setItems] = useState<ItemForm[]>(() =>
    inicial?.items.length
      ? inicial.items.map((i, clave) => ({
          clave,
          cantidad: String(i.cantidad),
          descripcion: i.descripcion,
          marca: i.marca ?? '',
          modelo: i.modelo ?? '',
          rango: i.rango ?? '',
          puntos: i.puntos_calibracion ?? '',
          porDefecto: i.puntos_por_defecto ?? false,
          precio: String(i.precio_unitario),
        }))
      : [itemVacio(0)],
  );
  const [ivaPct, setIvaPct] = useState(String(inicial?.iva_porcentaje ?? 15));
  const [observaciones, setObservaciones] = useState(inicial?.observaciones ?? '');
  const [firmaServicio, setFirmaServicio] = useState(
    inicial?.firma_servicio_cliente ?? firmantes.servicio_cliente,
  );
  const [firmaJefe, setFirmaJefe] = useState(inicial?.firma_jefe_sec ?? firmantes.jefe_sec);
  const clienteFijo = adicional !== undefined || (inicial?.ordenes_trabajo.length ?? 0) > 0;
  const [archivo, setArchivo] = useState<File | null>(null);
  const [recienCreado, setRecienCreado] = useState<ClienteProforma | null>(null);
  const [clienteModalOpen, setClienteModalOpen] = useState(false);

  const opciones =
    recienCreado && !clientes.some((c) => c.id === recienCreado.id)
      ? [...clientes, recienCreado]
      : clientes;

  // La ficha guardada, no lo que se escriba solo para esta proforma.
  const fichaElegida = opciones.find((c) => c.id === clienteId);

  // Al elegir el cliente se copian sus datos; se pueden corregir solo para
  // esta proforma sin tocar la ficha del cliente.
  const elegirCliente = (c: ClienteProforma | undefined) => {
    setClienteId(c?.id ?? '');
    setDatos(datosDe(c));
  };

  const handleClienteCreado = (cliente: ClienteInstitucionalCreado) => {
    setRecienCreado(cliente);
    elegirCliente(cliente);
    void queryClient.invalidateQueries({ queryKey: ['clientes-opciones'] });
  };

  const cambiarItem = (clave: number, cambio: Partial<ItemForm>) =>
    setItems((actuales) => actuales.map((i) => (i.clave === clave ? { ...i, ...cambio } : i)));

  const valorItem = (i: ItemForm) => (Number(i.cantidad) || 0) * (Number(i.precio) || 0);
  const subtotal = redondear(items.reduce((s, i) => s + valorItem(i), 0));
  const porcentaje = Number(ivaPct) || 0;
  const iva = redondear((subtotal * porcentaje) / 100);
  const total = redondear(subtotal + iva);

  const emailValido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email.trim());
  const faltantes = [
    clienteId === '' && 'cliente',
    !datos.representante.trim() && 'representante',
    !datos.direccion.trim() && 'dirección',
    !datos.ruc.trim() && 'RUC',
    !datos.telefono.trim() && 'teléfono',
    !emailValido && 'e-mail válido',
    !fecha && 'fecha',
    items.some(
      (i) =>
        !i.descripcion.trim() ||
        !Number.isInteger(Number(i.cantidad)) ||
        Number(i.cantidad) <= 0 ||
        i.precio === '' ||
        !(Number(i.precio) >= 0),
    ) && 'ítems completos',
    items.some(
      (i) =>
        !i.marca.trim() ||
        !i.modelo.trim() ||
        !i.rango.trim() ||
        (!i.porDefecto && !i.puntos.trim()),
    ) && 'marca, modelo, rango y puntos de cada equipo',
    !(porcentaje >= 0 && porcentaje <= 100) && 'IVA entre 0 y 100',
  ].filter(Boolean) as string[];

  const campo = (
    clave: keyof typeof DATOS_VACIOS,
    etiqueta: string,
    opciones: { type?: string; maxLength: number },
  ) => (
    <div>
      <label className={labelCls}>{etiqueta}</label>
      <input
        aria-label={etiqueta}
        type={opciones.type ?? 'text'}
        maxLength={opciones.maxLength}
        className={inputCls}
        value={datos[clave]}
        onChange={(e) => setDatos((d) => ({ ...d, [clave]: e.target.value }))}
      />
    </div>
  );

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 py-10">
        <div className="w-[95vw] max-w-4xl rounded-xl border border-border bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-5 py-3">
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <FileText className="h-4 w-4" /> {inicial
                ? 'Editar proforma'
                : adicional
                  ? `Proforma adicional de la OT #${adicional.orden}`
                  : 'Nueva proforma'}
              <span className="text-xs font-normal text-muted-foreground">AC1.1.F3-2</span>
            </h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-5 p-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Número</label>
                <input
                  aria-label="Número"
                  maxLength={50}
                  className={inputCls}
                  placeholder={inicial ? undefined : sugerido}
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Fecha *</label>
                <CampoFecha
                  aria-label="Fecha"
                  className={inputCls}
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Cliente *</label>
                  {!clienteFijo && (
                    <button
                      type="button"
                      onClick={() => setClienteModalOpen(true)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    >
                      <UserPlus className="h-3.5 w-3.5" /> Nuevo Cliente
                    </button>
                  )}
                </div>
                <select
                  aria-label="Cliente"
                  disabled={clienteFijo}
                  title={
                    clienteFijo
                      ? adicional
                        ? 'El cliente de la orden original'
                        : 'Tiene órdenes de trabajo vinculadas'
                      : undefined
                  }
                  className={inputCls}
                  value={clienteId}
                  onChange={(e) =>
                    elegirCliente(opciones.find((c) => c.id === Number(e.target.value)))
                  }
                >
                  <option value="">Seleccione un cliente…</option>
                  {opciones.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
                <AvisoDatosCliente
                  faltan={fichaElegida ? datosFaltantes(fichaElegida) : []}
                />
              </div>
              {campo('telefono', 'Teléfono *', { maxLength: 50 })}
              {campo('representante', 'Representante *', { maxLength: 150 })}
              {campo('fax', 'Fax', { maxLength: 50 })}
              {campo('direccion', 'Dirección *', { maxLength: 250 })}
              {campo('email', 'E-mail *', { type: 'email', maxLength: 150 })}
              {campo('ruc', 'RUC *', { maxLength: 20 })}
            </div>

            <div>
              <div className="overflow-x-auto rounded-lg border border-slate-300">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-700 text-left text-white">
                      <th className="px-2 py-2 font-semibold">Item</th>
                      <th className="px-2 py-2 font-semibold">Cant.</th>
                      <th className="w-full px-2 py-2 font-semibold">
                        Descripción del equipo y trabajo
                      </th>
                      <th className="px-2 py-2 font-semibold">V. Unitario</th>
                      <th className="px-2 py-2 text-right font-semibold">Valor Total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, indice) => (
                      <tr key={item.clave} className="border-b border-slate-200 align-top">
                        <td className="px-2 py-2 font-mono text-xs">
                          {String(indice + 1).padStart(2, '0')}
                        </td>
                        <td className="px-1 py-1">
                          <input
                            aria-label={`Cantidad del ítem ${indice + 1}`}
                            type="number"
                            min={1}
                            step={1}
                            className={`${inputCls} min-w-[4rem]`}
                            value={item.cantidad}
                            onChange={(e) => cambiarItem(item.clave, { cantidad: e.target.value })}
                          />
                        </td>
                        <td className="px-1 py-1">
                          <textarea
                            aria-label={`Descripción del ítem ${indice + 1}`}
                            rows={2}
                            className={`${inputCls} min-w-[16rem]`}
                            placeholder="Equipo y trabajo (en laboratorio o en sitio)"
                            value={item.descripcion}
                            onChange={(e) =>
                              cambiarItem(item.clave, { descripcion: e.target.value })
                            }
                          />
                          <div className="mt-1 grid gap-1 sm:grid-cols-3">
                            {DATOS_EQUIPO.map(([dato, etiqueta, maximo]) => (
                              <input
                                key={dato}
                                aria-label={`${etiqueta} del ítem ${indice + 1}`}
                                placeholder={`${etiqueta} *`}
                                maxLength={maximo}
                                className={inputCls}
                                value={item[dato]}
                                onChange={(e) =>
                                  cambiarItem(item.clave, { [dato]: e.target.value })
                                }
                              />
                            ))}
                          </div>
                          <div className="mt-1 flex items-center gap-2">
                            <input
                              aria-label={`Puntos de calibración del ítem ${indice + 1}`}
                              placeholder={
                                item.porDefecto ? 'Puntos por defecto' : 'Puntos de calibración *'
                              }
                              maxLength={1000}
                              disabled={item.porDefecto}
                              className={`${inputCls} disabled:bg-slate-100`}
                              value={item.porDefecto ? '' : item.puntos}
                              onChange={(e) => cambiarItem(item.clave, { puntos: e.target.value })}
                            />
                            <label className="flex items-center gap-1 whitespace-nowrap text-xs">
                              <input
                                type="checkbox"
                                checked={item.porDefecto}
                                onChange={(e) =>
                                  cambiarItem(item.clave, { porDefecto: e.target.checked })
                                }
                              />
                              Por defecto
                            </label>
                          </div>
                        </td>
                        <td className="px-1 py-1">
                          <input
                            aria-label={`Valor unitario del ítem ${indice + 1}`}
                            type="number"
                            min={0}
                            step="any"
                            className={`${inputCls} min-w-[7rem]`}
                            value={item.precio}
                            onChange={(e) => cambiarItem(item.clave, { precio: e.target.value })}
                          />
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-semibold">
                          {fmtMoneda(valorItem(item))}
                        </td>
                        <td className="px-1 py-1">
                          {items.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Quitar ítem ${indice + 1}`}
                              onClick={() =>
                                setItems((a) => a.filter((i) => i.clave !== item.clave))
                              }
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                onClick={() =>
                  setItems((a) => [...a, itemVacio(a[a.length - 1].clave + 1)])
                }
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Agregar ítem
              </button>
            </div>

            <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-semibold">{fmtMoneda(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1">
                  IVA
                  <input
                    aria-label="Porcentaje de IVA"
                    type="number"
                    min={0}
                    max={100}
                    className={`${inputCls} min-w-[4rem]`}
                    value={ivaPct}
                    onChange={(e) => setIvaPct(e.target.value)}
                  />
                  %
                </span>
                <span className="font-semibold">{fmtMoneda(iva)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-1 text-base font-bold">
                <span>Total</span>
                <span>{fmtMoneda(total)}</span>
              </div>
            </div>
            <p className="text-xs font-medium">SON: {montoEnLetras(total)}</p>

            <div>
              <label className={labelCls}>Observaciones técnicas (salen en la proforma)</label>
              <textarea
                aria-label="Observaciones técnicas"
                className={`${inputCls} min-h-[70px]`}
                placeholder="Ej: La incertidumbre va reportada en °C…"
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Firma: Servicio al cliente</label>
                <input
                  aria-label="Firma de Servicio al cliente"
                  maxLength={150}
                  className={inputCls}
                  value={firmaServicio}
                  onChange={(e) => setFirmaServicio(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Firma: Jefe del SEC y REM</label>
                <input
                  aria-label="Firma del Jefe del SEC y REM"
                  maxLength={150}
                  className={inputCls}
                  value={firmaJefe}
                  onChange={(e) => setFirmaJefe(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Pedido del cliente (PDF o imagen, opcional)</label>
                <input
                  aria-label="Pedido del cliente"
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                  className={`${inputCls} file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-600 hover:file:bg-slate-200`}
                  onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
                />
                {inicial?.archivo_nombre && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Actual: {inicial.archivo_nombre}. Se reemplaza solo si elige otro.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {faltantes.length > 0 && (
                <p className="mr-auto text-xs text-amber-700">Falta: {faltantes.join(', ')}.</p>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-muted-foreground hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={faltantes.length > 0 || guardando}
                onClick={() =>
                  onSubmit({
                    // El sugerido sin cambios lo asigna el servidor: si otra
                    // persona lo ocupó mientras tanto, toma el siguiente.
                    numero:
                      !inicial && numero.trim() === sugerido
                        ? undefined
                        : numero.trim() || undefined,
                    cliente_id: Number(clienteId),
                    fecha_emision: fecha,
                    ...datos,
                    iva_porcentaje: porcentaje,
                    observaciones: observaciones.trim(),
                    firma_servicio_cliente: firmaServicio.trim(),
                    firma_jefe_sec: firmaJefe.trim(),
                    items: items.map((i) => ({
                      cantidad: Number(i.cantidad),
                      descripcion: i.descripcion.trim(),
                      marca: i.marca.trim(),
                      modelo: i.modelo.trim(),
                      rango: i.rango.trim(),
                      puntos_calibracion: i.porDefecto ? undefined : i.puntos.trim(),
                      puntos_por_defecto: i.porDefecto,
                      precio_unitario: Number(i.precio),
                    })),
                    archivo: archivo ?? undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
                {inicial ? 'Guardar cambios' : 'Guardar proforma'}
              </button>
            </div>
          </div>
        </div>
      </div>
      <ClienteFormModal
        open={clienteModalOpen}
        onClose={() => setClienteModalOpen(false)}
        onSuccess={handleClienteCreado}
      />
    </>
  );
}
