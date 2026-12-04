// Página pública (sin sesión) a la que apunta el QR del sello de firma de las
// actas de inventario. Consume GET /publico/actas/verificar/:codigo.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2, PenLine, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import api from '../../../core/api/axios';
import { logoCentro } from '../../../assets';
import { ESTADO_ACTA_LABEL, EstadoActa, PASOS_ACTA, RolFirmaActa } from '../../inventario/actas';
import { ESTADO_PRESTAMO, EstadoPrestamo } from '../../inventario/bienes';

interface Verificacion {
  tipo: 'ACTA' | 'PRESTAMO';
  codigo: string;
  estado: string;
  fecha: string;
  firmas: {
    rol: RolFirmaActa;
    firmante: string;
    fecha: string;
    certificado_titular: string;
    certificado_emisor: string;
    certificado_numero_serie: string;
  }[];
}

const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });

export default function VerificarActaPage() {
  const { codigo = '' } = useParams();
  const [datos, setDatos] = useState<Verificacion | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let vigente = true;
    setDatos(null);
    setError('');
    api
      .get<Verificacion>(`/publico/actas/verificar/${encodeURIComponent(codigo)}`)
      .then((res) => vigente && setDatos(res.data))
      .catch((err) => {
        if (!vigente) return;
        setError(err?.response?.status === 404 ? 'no-encontrado' : 'sin-conexion');
      });
    return () => {
      vigente = false;
    };
  }, [codigo]);

  const estado =
    datos &&
    (datos.tipo === 'ACTA'
      ? ESTADO_ACTA_LABEL[datos.estado as EstadoActa]
      : ESTADO_PRESTAMO[datos.estado as EstadoPrestamo]?.texto);
  // Las actas dicen ANULADA y los préstamos ANULADO.
  const anulada = !!datos?.estado.startsWith('ANULAD');

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <img src={logoCentro} alt="Logo CMEE" className="h-16 w-auto" />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          {!datos && !error && (
            <div className="flex flex-col items-center gap-3 py-10 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-sm">Verificando acta…</p>
            </div>
          )}

          {error && (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <ShieldX className="h-10 w-10 text-rose-600" />
              <h1 className="text-lg font-bold text-slate-800">
                {error === 'no-encontrado' ? 'Código no encontrado' : 'No se pudo verificar'}
              </h1>
              <p className="text-sm text-slate-500">
                {error === 'no-encontrado'
                  ? 'Este código no corresponde a ninguna acta del Centro de Metrología del Ejército Ecuatoriano.'
                  : 'No hay conexión con el sistema. Intente nuevamente.'}
              </p>
            </div>
          )}

          {datos && (
            <>
              <div className="mb-4 flex flex-col items-center gap-2 text-center">
                {anulada ? <ShieldAlert className="h-10 w-10 text-amber-600" /> : <ShieldCheck className="h-10 w-10 text-emerald-600" />}
                <h1 className="text-lg font-bold text-slate-800">{anulada ? 'Acta anulada' : 'Acta registrada en el sistema'}</h1>
                <p className="font-mono text-sm font-semibold text-slate-700">{datos.codigo}</p>
                <p className="text-xs text-slate-500">
                  {datos.tipo === 'ACTA' ? 'Entrega-recepción de insumos y materiales' : 'Entrega-recepción de bienes en custodia'}
                </p>
                <p className="text-xs text-slate-500">
                  Emitida el {fechaHora(datos.fecha)} · Estado: <strong>{estado ?? datos.estado}</strong>
                </p>
                <p className="text-xs text-slate-500">Firmas registradas: {datos.firmas.length} de {PASOS_ACTA.length}</p>
              </div>

              {datos.firmas.map((f) => (
                <div key={f.rol} className="flex items-start gap-3 border-b border-slate-100 py-3 last:border-0">
                  <PenLine className="mt-1 h-4 w-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      {PASOS_ACTA.find((p) => p.rol === f.rol)?.titulo}
                    </p>
                    <p className="text-sm font-semibold text-slate-800">{f.firmante}</p>
                    <p className="text-xs text-slate-500">{fechaHora(f.fecha)}</p>
                    <p className="mt-0.5 break-words text-[11px] text-slate-400">Certificado: {f.certificado_titular}</p>
                    <p className="break-words text-[11px] text-slate-400">Emisor: {f.certificado_emisor}</p>
                    <p className="break-all text-[11px] text-slate-400">N.º de serie: {f.certificado_numero_serie}</p>
                  </div>
                </div>
              ))}
              {datos.firmas.length === 0 && <p className="py-4 text-center text-sm text-slate-400">Esta acta aún no registra firmas.</p>}
            </>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-slate-400">Centro de Metrología del Ejército Ecuatoriano</p>
      </div>
    </div>
  );
}
