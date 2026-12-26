// Créditos (RF-07 a RF-10): financiero registra la solicitud con la carta del
// cliente y su orden de compra; solo el Director la aprueba o rechaza.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, Loader2, Send, X } from 'lucide-react';
import DetalleOrdenCredito, { type ProformaValor } from '../components/DetalleOrdenCredito';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { esUsuarioAdministrador, tienePermiso } from '../../../shared/utils/auth';
import { badgeClass, fmtFecha, fmtMoneda, inputCls, labelCls } from './financieroUtils';

interface Solicitud {
  id: number;
  plazo_dias: number;
  al_entregar: boolean;
  estado: 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';
  solicitud_ruta: string | null;
  solicitud_nombre: string | null;
  orden_compra_ruta: string | null;
  orden_compra_nombre: string | null;
  orden_compra_numero: string | null;
  solicitado_por_nombre: string | null;
  resuelto_por_nombre: string | null;
  resuelto_en: string | null;
  observacion: string | null;
  createdAt: string;
  orden: {
    id: number;
    orden_trabajo_fisica: string;
    condicion_pago: string | null;
    cliente: { nombre: string };
    proforma: ProformaValor | null;
  };
}

interface OrdenOpcion {
  id: number;
  orden_trabajo_fisica: string;
  cliente: { nombre: string };
}

const ESTADO = {
  PENDIENTE: ['Pendiente', 'bg-amber-100 text-amber-800 border-amber-300'],
  APROBADA: ['Aprobada', 'bg-emerald-100 text-emerald-800 border-emerald-300'],
  RECHAZADA: ['Rechazada', 'bg-red-100 text-red-800 border-red-300'],
} as const;

const botonCls =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50';

const mensaje = (e: unknown, porDefecto: string) => {
  const m = (e as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
  return (Array.isArray(m) ? m.join('. ') : m) || porDefecto;
};

const enlaceArchivo = (ruta: string, nombre: string) => (
  <a href={`${import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '')}${ruta}`} target="_blank" rel="noreferrer" className="block text-primary hover:underline">
    {nombre}
  </a>
);

export default function CreditosPage() {
  const { alert } = useAlert();
  const cache = useQueryClient();
  const puedeSolicitar = esUsuarioAdministrador() || tienePermiso('Gestion Financiera', 4);

  const { data, isLoading, error } = useQuery({
    queryKey: ['creditos'],
    queryFn: async () =>
      (await api.get<{ puede_aprobar: boolean; solicitudes: Solicitud[] }>('/facturacion/creditos')).data,
    retry: 1,
  });
  const { data: ordenes = [] } = useQuery({
    queryKey: ['ordenes-trabajo-financiero'],
    queryFn: async () => (await api.get<OrdenOpcion[]>('/recepcion-equipos')).data,
    enabled: puedeSolicitar,
  });

  const [ordenId, setOrdenId] = useState('');
  const [plazo, setPlazo] = useState(30);
  const [solicitud, setSolicitud] = useState<File | null>(null);
  const [ordenCompra, setOrdenCompra] = useState<File | null>(null);
  const [numeroOc, setNumeroOc] = useState('');
  const [observaciones, setObservaciones] = useState<Record<number, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const [version, setVersion] = useState(0);
  const [detalle, setDetalle] = useState<Solicitud['orden'] | null>(null);

  const refrescar = () => cache.invalidateQueries({ queryKey: ['creditos'] });

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ordenId || !solicitud || !ordenCompra) return;
    setOcupado(true);
    try {
      const fd = new FormData();
      fd.append('orden_trabajo_id', ordenId);
      fd.append('plazo_dias', String(plazo));
      fd.append('orden_compra_numero', numeroOc);
      fd.append('solicitud', solicitud);
      fd.append('orden_compra', ordenCompra);
      await api.post('/facturacion/creditos', fd);
      setOrdenId('');
      setSolicitud(null);
      setOrdenCompra(null);
      setNumeroOc('');
      setVersion((v) => v + 1); // vacía los selectores de archivo
      await refrescar();
    } catch (err) {
      await alert({ message: mensaje(err, 'No se pudo enviar la solicitud.') });
    } finally {
      setOcupado(false);
    }
  };

  const resolver = async (id: number, decision: 'APROBADA' | 'RECHAZADA') => {
    setOcupado(true);
    try {
      const res = await api.post<{ entrega: string }>(`/facturacion/creditos/${id}/resolver`, {
        decision,
        observacion: observaciones[id] ?? '',
      });
      await refrescar();
      if (res.data.entrega) await alert({ message: res.data.entrega });
    } catch (err) {
      await alert({ message: mensaje(err, 'No se pudo responder la solicitud.') });
    } finally {
      setOcupado(false);
    }
  };

  const archivo = (id: string, etiqueta: string, set: (f: File | null) => void) => (
    <div>
      <label className={labelCls} htmlFor={id}>{etiqueta} *</label>
      <input key={version} id={id} type="file" accept=".pdf,.jpg,.jpeg,.png" className={inputCls} onChange={(e) => set(e.target.files?.[0] ?? null)} />
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">Créditos</h1>
        <p className="text-sm text-muted-foreground">
          El Director aprueba todo pago pendiente al entregar, también a 30 días. Desde 60 días se
          adjuntan la solicitud escrita y la orden de compra. El certificado original se libera con
          el plazo aprobado.
        </p>
      </div>

      {puedeSolicitar && (
        <form onSubmit={(e) => void enviar(e)} className="space-y-3 rounded-lg border border-border p-4">
          <h2 className="text-sm font-semibold">Nueva solicitud</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className={labelCls} htmlFor="credito-orden">Orden de trabajo *</label>
              <select id="credito-orden" className={inputCls} value={ordenId} onChange={(e) => setOrdenId(e.target.value)}>
                <option value="">Seleccione…</option>
                {ordenes.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orden_trabajo_fisica} — {o.cliente.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="credito-plazo">Plazo solicitado *</label>
              <select id="credito-plazo" className={inputCls} value={plazo} onChange={(e) => setPlazo(Number(e.target.value))}>
                {[30, 60, 90, 120].map((p) => (
                  <option key={p} value={p}>{p} días</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="credito-oc-numero">Nº de orden de compra</label>
              <input id="credito-oc-numero" className={inputCls} maxLength={100} value={numeroOc} onChange={(e) => setNumeroOc(e.target.value)} />
            </div>
            {archivo('credito-solicitud', 'Solicitud escrita del cliente', setSolicitud)}
            {archivo('credito-oc', 'Orden de compra', setOrdenCompra)}
          </div>
          <button type="submit" className={botonCls} disabled={!ordenId || !solicitud || !ordenCompra || ocupado}>
            {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar al Director
          </button>
        </form>
      )}

      {isLoading && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {error && <p className="text-sm text-red-700">{mensaje(error, 'No se pudieron cargar las solicitudes.')}</p>}
      {data && data.solicitudes.length === 0 && (
        <p className="text-sm text-muted-foreground">Todavía no hay solicitudes.</p>
      )}

      <ul className="space-y-3">
        {data?.solicitudes.map((s) => (
          <li key={s.id} className="space-y-2 rounded-lg border border-border p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                {s.orden.orden_trabajo_fisica} — {s.orden.cliente.nombre} · {s.plazo_dias} días
              </p>
              <span className={badgeClass(ESTADO[s.estado][1])}>{ESTADO[s.estado][0]}</span>
            </div>
            <p className="text-muted-foreground">
              Solicitada el {fmtFecha(s.createdAt)} por {s.solicitado_por_nombre ?? 'Administrador del sistema'}
              {s.orden_compra_numero ? ` · Orden de compra ${s.orden_compra_numero}` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <p>
                Valor de la orden:{' '}
                <strong>{s.orden.proforma ? fmtMoneda(s.orden.proforma.monto) : 'sin proforma'}</strong>
              </p>
              <button type="button" className={botonCls} onClick={() => setDetalle(s.orden)}>
                <Eye className="h-4 w-4" /> Ver detalle de la orden
              </button>
            </div>
            {s.estado === 'PENDIENTE' && s.al_entregar && !s.orden.condicion_pago && (
              <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800">
                Entrega en espera: al aprobar, la orden queda finalizada con pago pendiente.
              </p>
            )}
            {s.solicitud_ruta && enlaceArchivo(s.solicitud_ruta, `Solicitud: ${s.solicitud_nombre}`)}
            {s.orden_compra_ruta && enlaceArchivo(s.orden_compra_ruta, `Orden de compra: ${s.orden_compra_nombre}`)}
            {s.resuelto_en && (
              <p>
                {ESTADO[s.estado][0]} por {s.resuelto_por_nombre} el {fmtFecha(s.resuelto_en)}
                {s.observacion ? `: ${s.observacion}` : ''}
              </p>
            )}
            {s.estado === 'PENDIENTE' && data.puede_aprobar && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label="Observación"
                  placeholder="Observación (obligatoria si rechaza)"
                  className={`${inputCls} min-w-64 flex-1`}
                  value={observaciones[s.id] ?? ''}
                  onChange={(e) => setObservaciones((o) => ({ ...o, [s.id]: e.target.value }))}
                />
                <button type="button" className={botonCls} disabled={ocupado} onClick={() => void resolver(s.id, 'APROBADA')}>
                  <Check className="h-4 w-4 text-emerald-600" /> Aprobar
                </button>
                <button type="button" className={botonCls} disabled={ocupado || !observaciones[s.id]?.trim()} onClick={() => void resolver(s.id, 'RECHAZADA')}>
                  <X className="h-4 w-4 text-red-600" /> Rechazar
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {detalle && (
        <DetalleOrdenCredito ordenId={detalle.id} proforma={detalle.proforma} onClose={() => setDetalle(null)} />
      )}
    </div>
  );
}
