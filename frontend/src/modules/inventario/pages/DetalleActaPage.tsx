import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, Clock, FileText, Loader2, PenLine, Trash2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import { esUsuarioAdministrador, tienePermiso } from '../../../shared/utils/auth';
import { MOTIVO_MOVIMIENTO_LABEL, UNIDAD_LABEL, btnPrimarioCls, btnSecundarioCls } from '../inventarioUtils';
import {
  Acta,
  ESTADO_ACTA_LABEL,
  ESTADO_ACTA_STYLE,
  PASOS_ACTA,
  nombreCompleto,
  pasoPendienteDe,
  personaActualId,
} from '../actas';
import FirmarActaModal from '../components/FirmarActaModal';
import EnlaceFirmaBoton from '../components/EnlaceFirmaBoton';

export default function DetalleActaPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { alert, pedirMotivo } = useAlert();
  const { toast } = useToast();
  const [firmando, setFirmando] = useState(false);
  const puedeAnular = esUsuarioAdministrador() || tienePermiso('Inventario', 4);

  const { data: acta, isLoading } = useQuery<Acta>({
    queryKey: ['inventario-acta', id],
    queryFn: async () => (await api.get(`/inventario/actas/${id}`)).data,
  });

  if (isLoading) {
    return (
      <div className="flex h-32 items-center justify-center text-slate-400">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando…
      </div>
    );
  }
  if (!acta) return <p className="py-10 text-center text-slate-400">Acta no encontrada</p>;

  const miPaso = pasoPendienteDe(acta, personaActualId());
  const pendiente = acta.estado !== 'ENTREGADA' && acta.estado !== 'ANULADA';

  const verDocumento = async () => {
    // La ventana se abre antes de la petición para que el navegador no la bloquee.
    const ventana = window.open('', '_blank');
    try {
      const res = await api.get(`/inventario/actas/${acta.id}/pdf`, { responseType: 'arraybuffer' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      if (ventana) ventana.location.href = url;
      else window.open(url, '_blank');
    } catch {
      ventana?.close();
      await alert({ message: 'No se pudo abrir el documento.' });
    }
  };

  const anular = async () => {
    const motivo = await pedirMotivo({
      title: 'Anular acta',
      message: `El acta ${acta.codigo} quedará anulada y no admitirá más firmas.`,
      confirmLabel: 'Anular',
    });
    if (!motivo) return;
    try {
      await api.patch(`/inventario/actas/${acta.id}/anular`, {}, { motivo });
      toast({ message: 'Acta anulada.' });
      void queryClient.invalidateQueries({ queryKey: ['inventario-actas'] });
      void queryClient.invalidateQueries({ queryKey: ['inventario-acta'] });
    } catch (err: unknown) {
      const m = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      await alert({ message: m || 'No se pudo anular el acta.' });
    }
  };

  const eliminar = async () => {
    const motivo = await pedirMotivo({
      title: 'Eliminar acta',
      message: `El acta ${acta.codigo} se eliminará de forma permanente, junto con sus firmas.`,
      confirmLabel: 'Eliminar',
    });
    if (!motivo) return;
    try {
      await api.delete(`/inventario/actas/${acta.id}`, { motivo });
      toast({ message: 'Acta eliminada.' });
      void queryClient.invalidateQueries({ queryKey: ['inventario-actas'] });
      navigate('/inventario/actas');
    } catch (err: unknown) {
      const m = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      await alert({ message: m || 'No se pudo eliminar el acta.' });
    }
  };

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => navigate('/inventario/actas')} className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Volver a Actas
      </button>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="font-mono text-xl font-bold text-slate-800">{acta.codigo}</h1>
          <span className={`rounded border px-2 py-1 text-[11px] font-semibold ${ESTADO_ACTA_STYLE[acta.estado]}`}>{ESTADO_ACTA_LABEL[acta.estado]}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {acta.firmas.length > 0 && (
            <button type="button" onClick={verDocumento} className={btnSecundarioCls}><FileText className="h-4 w-4" /> Ver documento</button>
          )}
          {pendiente && puedeAnular && (
            <button type="button" onClick={anular} className={btnSecundarioCls}><Ban className="h-4 w-4" /> Anular</button>
          )}
          {acta.estado !== 'ENTREGADA' && puedeAnular && (
            <button type="button" onClick={eliminar} className={btnSecundarioCls}><Trash2 className="h-4 w-4" /> Eliminar</button>
          )}
          {pendiente && puedeAnular && !miPaso && (
            <EnlaceFirmaBoton key={acta.estado} url={`/inventario/actas/${acta.id}/enlace`} codigo={acta.codigo} />
          )}
          {miPaso && (
            <button type="button" onClick={() => setFirmando(true)} className={btnPrimarioCls}><PenLine className="h-4 w-4" /> Firmar como «{miPaso.titulo}»</button>
          )}
        </div>
      </div>

      <div className="grid gap-2 rounded-lg border border-slate-200 bg-white p-4 text-sm sm:grid-cols-3">
        <p><span className="font-semibold text-slate-700">Fecha:</span> {acta.createdAt.slice(0, 10)}</p>
        <p><span className="font-semibold text-slate-700">Motivo:</span> {MOTIVO_MOVIMIENTO_LABEL[acta.motivo] ?? acta.motivo}</p>
        <p><span className="font-semibold text-slate-700">Destino:</span> {acta.destino}</p>
        {acta.estado === 'ANULADA' && <p className="text-red-700 sm:col-span-3">Anulada: {acta.anulada_motivo}</p>}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {PASOS_ACTA.map((paso) => {
          const firma = acta.firmas.find((f) => f.rol === paso.rol);
          return (
            <div key={paso.rol} className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
              <div className="flex items-center gap-2 font-semibold text-slate-700">
                {firma ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Clock className="h-4 w-4 text-slate-400" />}
                {paso.titulo}
              </div>
              <p className="mt-1 text-slate-700">{nombreCompleto(acta[paso.campo])}</p>
              {firma ? (
                <>
                  <p className="text-xs text-slate-500">
                    Firmó el {new Date(firma.firmado_en).toLocaleString('es-EC')}{firma.por_enlace ? ' (con enlace)' : ''}
                  </p>
                  <p className="text-xs text-slate-500">Certificado: {firma.titular_certificado}</p>
                  {!firma.titular_coincide && (
                    <p className="mt-1 flex items-start gap-1 text-xs text-amber-700">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> El titular del certificado no coincide con los apellidos de la persona. Verifíquelo.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-400">Pendiente</p>
              )}
            </div>
          );
        })}
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-2 text-left font-semibold">Código</th>
              <th className="px-3 py-2 text-left font-semibold">Producto</th>
              <th className="px-3 py-2 text-right font-semibold">Cantidad</th>
              {pendiente && <th className="px-3 py-2 text-right font-semibold">Stock actual</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {acta.detalles.map((d) => (
              <tr key={d.id}>
                <td className="px-3 py-2 font-mono text-xs">{d.producto.codigo}</td>
                <td className="px-3 py-2">{d.producto.nombre}</td>
                <td className="px-3 py-2 text-right">{Number(d.cantidad)} {UNIDAD_LABEL[d.producto.unidad] ?? d.producto.unidad}</td>
                {pendiente && (
                  <td className={`px-3 py-2 text-right ${Number(d.producto.stock_actual) < Number(d.cantidad) ? 'font-bold text-red-600' : 'text-slate-500'}`}>
                    {Number(d.producto.stock_actual)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {firmando && miPaso && <FirmarActaModal acta={acta} rol={miPaso.rol} onClose={() => setFirmando(false)} />}
    </div>
  );
}
