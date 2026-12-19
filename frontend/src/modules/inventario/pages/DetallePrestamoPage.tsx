import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Ban, CheckCircle2, Clock, FileText, Loader2, PenLine, Undo2, Upload } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import { tienePermiso } from '../../../shared/utils/auth';
import { btnPrimarioCls, btnSecundarioCls } from '../inventarioUtils';
import { PASOS_ACTA, nombreCompleto, personaActualId } from '../actas';
import { DICTAMEN_LABEL, ESTADO_PRESTAMO, Prestamo, generarActaPrestamoPdf } from '../bienes';
import { DevolucionModal, InformeModal, mensajeApi, useRefrescarBienes } from '../components/BienModales';
import FirmarEntregaModal from '../components/FirmarEntregaModal';
import EnlaceFirmaBoton from '../components/EnlaceFirmaBoton';

export default function DetallePrestamoPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { alert, pedirMotivo } = useAlert();
  const { toast } = useToast();
  const refrescar = useRefrescarBienes();
  const [modal, setModal] = useState<'firmar' | 'devolucion' | 'informe' | null>(null);
  const yo = personaActualId();
  const nivel4 = tienePermiso('Inventario', 4);
  const nivel5 = tienePermiso('Inventario', 5);

  const { data: p, isLoading } = useQuery<Prestamo>({
    queryKey: ['inventario-prestamo', id],
    queryFn: async () => (await api.get(`/inventario/prestamos/${id}`)).data,
  });

  if (isLoading) {
    return <div className="flex h-32 items-center justify-center text-slate-400"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando…</div>;
  }
  if (!p) return <p className="py-10 text-center text-slate-400">Préstamo no encontrado</p>;

  const miPaso = PASOS_ACTA.find((x) => x.estado === p.estado && p[x.campo].id === yo) ?? null;
  const sinEntregar = PASOS_ACTA.some((x) => x.estado === p.estado);
  const pendiente = p.informes.find((i) => i.resolucion === 'PENDIENTE');
  const puedeResolver = !!pendiente && nivel4 && pendiente.tecnico.id !== yo && p.recibe_id !== yo;

  const abrir = async (url: string) => {
    // La ventana se abre antes de la petición para que el navegador no la bloquee.
    const ventana = window.open('', '_blank');
    try {
      const res = await api.get(url, { responseType: 'arraybuffer' });
      const destino = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      if (ventana) ventana.location.href = destino;
      else window.open(destino, '_blank');
    } catch {
      ventana?.close();
      await alert({ message: 'No se pudo abrir el documento.' });
    }
  };

  const ejecutar = async (accion: () => Promise<unknown>, exito: string) => {
    try {
      await accion();
      toast({ message: exito });
      refrescar();
    } catch (err) {
      await alert({ message: mensajeApi(err, 'No se pudo completar la operación.') });
    }
  };

  const conTexto = async (titulo: string, mensaje: string, confirmar: string) =>
    pedirMotivo({ title: titulo, message: mensaje, confirmLabel: confirmar });

  const anular = async () => {
    const motivo = await conTexto('Anular préstamo', `El acta ${p.codigo} quedará anulada y el bien volverá a bodega.`, 'Anular');
    if (motivo) await ejecutar(() => api.patch(`/inventario/prestamos/${p.id}/anular`, {}, { motivo }), 'Préstamo anulado.');
  };
  const rechazar = async () => {
    const comentario = await conTexto('Devolver informe al técnico', 'Indique qué debe corregir.', 'Rechazar informe');
    if (comentario) await ejecutar(() => api.post(`/inventario/prestamos/${p.id}/informes/${pendiente!.id}/rechazar`, { comentario }), 'Informe devuelto al técnico.');
  };
  const cerrar = async (resultado: 'BAJA' | 'REPOSICION') => {
    const comentario = await conTexto(
      resultado === 'BAJA' ? 'Dar de baja el bien' : 'Cerrar por reposición',
      'El bien quedará de baja y el préstamo cerrado. Indique el respaldo (acta, informe o comprobante).',
      'Confirmar',
    );
    if (comentario) await ejecutar(() => api.post(`/inventario/prestamos/${p.id}/cerrar`, { resultado, comentario }), 'Préstamo cerrado.');
  };

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => navigate('/inventario/bienes')} className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Volver a Bienes
      </button>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="font-mono text-xl font-bold text-slate-800">{p.codigo}</h1>
          <span className={`rounded border px-2 py-1 text-[11px] font-semibold ${ESTADO_PRESTAMO[p.estado].estilo}`}>{ESTADO_PRESTAMO[p.estado].texto}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {p.firmas.length > 0 && <button type="button" className={btnSecundarioCls} onClick={() => abrir(`/inventario/prestamos/${p.id}/pdf`)}><FileText className="h-4 w-4" /> Ver acta</button>}
          {sinEntregar && nivel4 && <button type="button" className={btnSecundarioCls} onClick={anular}><Ban className="h-4 w-4" /> Anular</button>}
          {sinEntregar && nivel4 && !miPaso && <EnlaceFirmaBoton key={p.estado} url={`/inventario/prestamos/${p.id}/enlace`} codigo={p.codigo} />}
          {miPaso && <button type="button" className={btnPrimarioCls} onClick={() => setModal('firmar')}><PenLine className="h-4 w-4" /> Firmar como «{miPaso.titulo}»</button>}
          {p.estado === 'PRESTADO' && nivel4 && <button type="button" className={btnPrimarioCls} onClick={() => setModal('devolucion')}><Undo2 className="h-4 w-4" /> Registrar devolución</button>}
          {p.estado === 'RETENIDO' && nivel4 && <button type="button" className={btnPrimarioCls} onClick={() => setModal('devolucion')}><Undo2 className="h-4 w-4" /> Enviar a nueva revisión</button>}
          {p.estado === 'RETENIDO' && nivel5 && (
            <>
              <button type="button" className={btnSecundarioCls} onClick={() => cerrar('REPOSICION')}>Cerrar por reposición</button>
              <button type="button" className={btnSecundarioCls} onClick={() => cerrar('BAJA')}>Dar de baja</button>
            </>
          )}
          {p.estado === 'EN_REVISION' && !pendiente && p.tecnico_id === yo && <button type="button" className={btnPrimarioCls} onClick={() => setModal('informe')}><Upload className="h-4 w-4" /> Subir informe</button>}
        </div>
      </div>

      {p.estado === 'RETENIDO' && (
        <p className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" /> El bien tiene novedades: sigue a cargo de {nombreCompleto(p.recibe)} hasta resolverlas.
        </p>
      )}

      <div className="grid gap-2 rounded-lg border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2">
        <p><span className="font-semibold text-slate-700">Bien:</span> {p.bien.codigo} — {p.bien.nombre}</p>
        <p><span className="font-semibold text-slate-700">Serie:</span> {p.bien.numero_serie} · {p.bien.marca} {p.bien.modelo}</p>
        <p><span className="font-semibold text-slate-700">Destino:</span> {p.destino}</p>
        <p><span className="font-semibold text-slate-700">Entregado:</span> {p.fecha_entrega?.slice(0, 10) ?? '—'}</p>
        <p className="sm:col-span-2"><span className="font-semibold text-slate-700">Condición en la entrega:</span> {p.condicion_entrega}</p>
        {p.fecha_devolucion && <p className="sm:col-span-2"><span className="font-semibold text-slate-700">Devuelto el {p.fecha_devolucion.slice(0, 10)}:</span> {p.observacion_devolucion} · Técnico: {nombreCompleto(p.tecnico)}</p>}
        {p.motivo_cierre && <p className="text-red-700 sm:col-span-2">{p.motivo_cierre}</p>}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {PASOS_ACTA.map((paso) => {
          const firma = p.firmas.find((f) => f.rol === paso.rol);
          return (
            <div key={paso.rol} className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
              <div className="flex items-center gap-2 font-semibold text-slate-700">
                {firma ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Clock className="h-4 w-4 text-slate-400" />}
                {paso.titulo}
              </div>
              <p className="mt-1 text-slate-700">{nombreCompleto(p[paso.campo])}</p>
              <p className="text-xs text-slate-500">{firma ? `Firmó el ${new Date(firma.firmado_en).toLocaleString('es-EC')}${firma.por_enlace ? ' (con enlace)' : ''}` : 'Pendiente'}</p>
              {firma && !firma.titular_coincide && <p className="mt-1 text-xs text-amber-700">El certificado ({firma.titular_certificado}) no coincide con sus apellidos.</p>}
            </div>
          );
        })}
      </div>

      {p.informes.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-bold text-slate-700">Informes técnicos</h2>
          {[...p.informes].reverse().map((i) => (
            <div key={i.id} className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-700">
                  {DICTAMEN_LABEL[i.dictamen]} · {nombreCompleto(i.tecnico)} · {i.createdAt.slice(0, 10)}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">{i.resolucion === 'PENDIENTE' ? 'Pendiente de aceptación' : `${i.resolucion === 'ACEPTADO' ? 'Aceptado' : 'Rechazado'} por ${nombreCompleto(i.resuelto_por)}`}</span>
                  <button type="button" className="text-xs text-blue-600 hover:underline" onClick={() => abrir(`/inventario/prestamos/${p.id}/informes/${i.id}/pdf`)}>Ver PDF</button>
                </div>
              </div>
              <p className="mt-1 text-slate-600">Estado físico: {i.estado_fisico}</p>
              <p className="text-slate-600">Funcionamiento: {i.funcionamiento}</p>
              <p className="text-slate-600">Accesorios completos: {i.accesorios_completos ? 'Sí' : 'No'} · Serie coincide: {i.serie_coincide ? 'Sí' : 'No'}</p>
              <p className="text-slate-600">Observaciones: {i.observaciones}</p>
              {i.comentario && <p className="text-red-700">Comentario: {i.comentario}</p>}
              {!i.titular_coincide && <p className="text-xs text-amber-700">El certificado ({i.titular_certificado}) no coincide con los apellidos del técnico.</p>}
              {i.id === pendiente?.id && puedeResolver && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={btnPrimarioCls} onClick={() => ejecutar(() => api.post(`/inventario/prestamos/${p.id}/informes/${i.id}/aceptar`), i.dictamen === 'BUENAS_CONDICIONES' ? 'Informe aceptado: el bien volvió a bodega.' : 'Informe aceptado: el bien queda retenido.')}>
                    {i.dictamen === 'BUENAS_CONDICIONES' ? 'Aceptar y recibir en bodega' : 'Aceptar y retener el bien'}
                  </button>
                  <button type="button" className={btnSecundarioCls} onClick={rechazar}>Rechazar informe</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {modal === 'firmar' && miPaso && (
        <FirmarEntregaModal
          codigo={p.codigo}
          codigoVerificacion={p.codigo_verificacion}
          rol={miPaso.rol}
          urlFirmar={`/inventario/prestamos/${p.id}/firmar`}
          mensajeExito={miPaso.rol === 'RECIBE' ? 'Entrega completada: el bien queda a su cargo.' : 'Firma registrada.'}
          obtenerDocumento={async () =>
            p.firmas.length === 0
              ? generarActaPrestamoPdf(p)
              : new Uint8Array((await api.get(`/inventario/prestamos/${p.id}/pdf`, { responseType: 'arraybuffer' })).data)
          }
          onFirmado={refrescar}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'devolucion' && <DevolucionModal prestamo={p} onClose={() => setModal(null)} />}
      {modal === 'informe' && <InformeModal prestamo={p} onClose={() => setModal(null)} />}
    </div>
  );
}
