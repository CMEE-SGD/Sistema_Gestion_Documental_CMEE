import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import api from '../../../core/api/axios';
import { esUsuarioAdministrador, tienePermiso } from '../../../shared/utils/auth';
import { btnPrimarioCls, inputCls } from '../inventarioUtils';
import {
  Acta,
  ESTADO_ACTA_LABEL,
  ESTADO_ACTA_STYLE,
  nombreCompleto,
  pasoPendienteDe,
  personaActualId,
} from '../actas';
import ActaFormModal from '../components/ActaFormModal';

export default function ActasPage() {
  const navigate = useNavigate();
  const [nueva, setNueva] = useState(false);
  const [q, setQ] = useState('');
  const [soloMias, setSoloMias] = useState(false);
  const yo = personaActualId();
  const puedeCrear = esUsuarioAdministrador() || tienePermiso('Inventario', 4);

  const { data: actas = [], isLoading } = useQuery<Acta[]>({
    queryKey: ['inventario-actas'],
    queryFn: async () => (await api.get('/inventario/actas')).data,
  });

  const porFirmar = actas.filter((a) => pasoPendienteDe(a, yo)).length;
  const texto = q.trim().toLowerCase();
  const filtradas = actas.filter(
    (a) =>
      (!soloMias || pasoPendienteDe(a, yo)) &&
      [a.codigo, a.destino, nombreCompleto(a.recibe)].some((v) => v.toLowerCase().includes(texto)),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Actas de entrega-recepción</h1>
          <p className="text-sm text-slate-500">Salidas de bodega con firma de quien autoriza, entrega y recibe</p>
        </div>
        {puedeCrear && (
          <button type="button" className={btnPrimarioCls} onClick={() => setNueva(true)}>
            <Plus className="h-4 w-4" /> Nueva acta
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input className={`${inputCls} max-w-sm`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por número, destino o quien recibe…" />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={soloMias} onChange={(e) => setSoloMias(e.target.checked)} className="h-4 w-4" />
          Pendientes de mi firma ({porFirmar})
        </label>
      </div>

      {isLoading ? (
        <div className="flex h-32 items-center justify-center text-slate-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando…
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                {['Número', 'Fecha', 'Destino', 'Recibe', 'Estado'].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtradas.length === 0 && (
                <tr><td colSpan={5} className="py-10 text-center text-slate-400">No hay actas</td></tr>
              )}
              {filtradas.map((a) => (
                <tr key={a.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventario/actas/${a.id}`)}>
                  <td className="px-3 py-2 font-mono text-xs font-bold text-slate-700">{a.codigo}</td>
                  <td className="px-3 py-2 text-slate-500">{a.createdAt.slice(0, 10)}</td>
                  <td className="px-3 py-2 text-slate-700">{a.destino}</td>
                  <td className="px-3 py-2 text-slate-700">{nombreCompleto(a.recibe)}</td>
                  <td className="px-3 py-2">
                    <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${ESTADO_ACTA_STYLE[a.estado]}`}>
                      {ESTADO_ACTA_LABEL[a.estado]}
                    </span>
                    {pasoPendienteDe(a, yo) && <span className="ml-2 text-[11px] font-bold text-red-600">Le toca firmar</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ActaFormModal isOpen={nueva} onClose={() => setNueva(false)} onCreada={(a) => { setNueva(false); navigate(`/inventario/actas/${a.id}`); }} />
    </div>
  );
}
