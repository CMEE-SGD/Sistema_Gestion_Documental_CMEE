// Página pública (sin sesión) a la que apunta el QR del sello de quien recibe
// una orden de trabajo. Consume GET /publico/ordenes/verificar/:codigo.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import api from '../../../core/api/axios';
import { logoCentro } from '../../../assets';

interface Verificacion {
  numero: string;
  fecha_ingreso: string;
  cliente: string;
  equipos: number;
  firmas: { cargo: string; certificado_titular: string; fecha: string }[];
}

export default function VerificarOrdenPage() {
  const { codigo } = useParams<{ codigo: string }>();
  const [datos, setDatos] = useState<Verificacion | null>(null);
  const [noExiste, setNoExiste] = useState(false);

  useEffect(() => {
    api
      .get<Verificacion>(`/publico/ordenes/verificar/${codigo}`)
      .then((res) => setDatos(res.data))
      .catch(() => setNoExiste(true));
  }, [codigo]);

  const vigente = !!datos && datos.firmas.length > 0;

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <img src={logoCentro} alt="Logo CMEE" className="h-16 w-auto" />
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          {noExiste ? (
            <div className="flex flex-col items-center gap-3 py-8">
              <ShieldX className="h-8 w-8 text-rose-600" />
              <h1 className="text-lg font-bold text-slate-800">Código no encontrado</h1>
              <p className="text-sm text-slate-500">
                Este código no corresponde a ninguna orden de trabajo del Centro de Metrología del
                Ejército Ecuatoriano.
              </p>
            </div>
          ) : !datos ? (
            <div className="flex flex-col items-center gap-3 py-10 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-sm">Verificando orden…</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-col items-center gap-2">
                {vigente ? (
                  <ShieldCheck className="h-8 w-8 text-emerald-600" />
                ) : (
                  <ShieldAlert className="h-8 w-8 text-amber-600" />
                )}
                <h1 className="text-lg font-bold text-slate-800">
                  {vigente ? 'Orden de trabajo firmada' : 'Orden sin firmas vigentes'}
                </h1>
              </div>
              <p className="font-mono text-base font-bold text-slate-800">{datos.numero}</p>
              <p className="text-sm text-slate-600">{datos.cliente}</p>
              <p className="text-sm text-slate-600">
                Ingreso {datos.fecha_ingreso.slice(0, 10)} · {datos.equipos} equipo(s)
              </p>
              {datos.firmas.length === 0 && (
                <p className="text-sm text-slate-500">
                  La orden fue modificada o todavía no se firma. Solicite la versión vigente.
                </p>
              )}
              <ul className="divide-y divide-slate-100 text-left">
                {datos.firmas.map((f) => (
                  <li key={`${f.cargo}-${f.fecha}`} className="py-2">
                    <p className="text-xs font-medium uppercase text-slate-400">{f.cargo}</p>
                    <p className="text-sm font-semibold text-slate-800">{f.certificado_titular}</p>
                    <p className="text-xs text-slate-500">
                      {new Date(f.fecha).toLocaleString('es-EC')}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
