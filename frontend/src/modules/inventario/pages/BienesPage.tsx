import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Send } from 'lucide-react';
import api from '../../../core/api/axios';
import { tienePermiso } from '../../../shared/utils/auth';
import { btnPrimarioCls, inputCls } from '../inventarioUtils';
import { nombreCompleto, personaActualId } from '../actas';
import { Bien, ESTADO_BIEN, ESTADO_PRESTAMO, Prestamo, tareaPendiente } from '../bienes';
import { BienFormModal, PrestamoFormModal } from '../components/BienModales';

const Insignia = ({ texto, estilo }: { texto: string; estilo: string }) => (
  <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${estilo}`}>{texto}</span>
);

export default function BienesPage() {
  const navigate = useNavigate();
  const [vista, setVista] = useState<'bienes' | 'prestamos'>('bienes');
  const [q, setQ] = useState('');
  const [formulario, setFormulario] = useState<{ bien: Bien | null } | null>(null);
  const [aPrestar, setAPrestar] = useState<Bien | null>(null);
  const yo = personaActualId();
  const puedeGestionar = tienePermiso('Inventario', 4);

  const { data: bienes = [], isLoading } = useQuery<Bien[]>({
    queryKey: ['inventario-bienes'],
    queryFn: async () => (await api.get('/inventario/bienes')).data,
  });
  const { data: prestamos = [] } = useQuery<Prestamo[]>({
    queryKey: ['inventario-prestamos'],
    queryFn: async () => (await api.get('/inventario/prestamos')).data,
  });

  const t = q.trim().toLowerCase();
  const contiene = (...v: string[]) => v.some((x) => x.toLowerCase().includes(t));
  const bienesVistos = bienes.filter((b) => contiene(b.codigo, b.nombre, b.numero_serie, nombreCompleto(b.prestamos?.[0]?.recibe)));
  const prestamosVistos = prestamos.filter((p) => contiene(p.codigo, p.bien.codigo, p.bien.nombre, nombreCompleto(p.recibe)));
  const tareas = prestamos.filter((p) => tareaPendiente(p, yo, puedeGestionar)).length;

  const pestana = (id: typeof vista, texto: string) => (
    <button type="button" onClick={() => setVista(id)} className={`border-b-2 px-4 py-2 text-sm font-semibold ${vista === id ? 'border-primary text-primary' : 'border-transparent text-slate-500'}`}>
      {texto}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Bienes y equipos</h1>
          <p className="text-sm text-slate-500">Control individual, préstamos con acta firmada y devolución con informe técnico</p>
        </div>
        {puedeGestionar && (
          <button type="button" className={btnPrimarioCls} onClick={() => setFormulario({ bien: null })}>
            <Plus className="h-4 w-4" /> Nuevo bien
          </button>
        )}
      </div>

      <div className="flex border-b border-slate-200">
        {pestana('bienes', `Bienes (${bienes.length})`)}
        {pestana('prestamos', `Préstamos (${prestamos.length})${tareas ? ` · ${tareas} por atender` : ''}`)}
      </div>

      <input className={`${inputCls} max-w-sm`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por código, nombre, serie o custodio…" />

      {isLoading ? (
        <div className="flex h-32 items-center justify-center text-slate-400"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando…</div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          {vista === 'bienes' ? (
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>{['Código', 'Bien', 'N.º de serie', 'Estado', 'Custodio', ''].map((h, i) => <th key={i} className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bienesVistos.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-slate-400">No hay bienes registrados</td></tr>}
                {bienesVistos.map((b) => {
                  const vigente = b.prestamos?.[0];
                  return (
                    <tr key={b.id} className={vigente ? 'cursor-pointer hover:bg-slate-50' : ''} onClick={() => vigente && navigate(`/inventario/prestamos/${vigente.id}`)}>
                      <td className="px-3 py-2 font-mono text-xs font-bold text-slate-700">{b.codigo}</td>
                      <td className="px-3 py-2"><div className="text-slate-700">{b.nombre}</div><div className="text-xs text-slate-400">{b.marca} {b.modelo} · {b.ubicacion}</div></td>
                      <td className="px-3 py-2 text-slate-600">{b.numero_serie}</td>
                      <td className="px-3 py-2"><Insignia {...ESTADO_BIEN[b.estado]} /></td>
                      <td className="px-3 py-2 text-slate-600">{vigente ? nombreCompleto(vigente.recibe) : '—'}</td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          {puedeGestionar && b.estado === 'EN_BODEGA' && (
                            <button type="button" onClick={() => setAPrestar(b)} className="rounded p-1.5 text-blue-600 hover:bg-blue-50" title="Prestar"><Send className="h-4 w-4" /></button>
                          )}
                          {puedeGestionar && b.estado !== 'DE_BAJA' && (
                            <button type="button" onClick={() => setFormulario({ bien: b })} className="rounded p-1.5 text-slate-400 hover:bg-slate-100" title="Editar"><Pencil className="h-4 w-4" /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>{['Acta', 'Bien', 'Custodio', 'Fecha', 'Estado'].map((h) => <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {prestamosVistos.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-slate-400">No hay préstamos</td></tr>}
                {prestamosVistos.map((p) => {
                  const tarea = tareaPendiente(p, yo, puedeGestionar);
                  return (
                    <tr key={p.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventario/prestamos/${p.id}`)}>
                      <td className="px-3 py-2 font-mono text-xs font-bold text-slate-700">{p.codigo}</td>
                      <td className="px-3 py-2 text-slate-700">{p.bien.codigo} — {p.bien.nombre}</td>
                      <td className="px-3 py-2 text-slate-600">{nombreCompleto(p.recibe)}</td>
                      <td className="px-3 py-2 text-slate-500">{p.createdAt.slice(0, 10)}</td>
                      <td className="px-3 py-2"><Insignia {...ESTADO_PRESTAMO[p.estado]} />{tarea && <span className="ml-2 text-[11px] font-bold text-red-600">{tarea}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {formulario && <BienFormModal bien={formulario.bien} onClose={() => setFormulario(null)} />}
      {aPrestar && <PrestamoFormModal bien={aPrestar} onClose={() => setAPrestar(null)} />}
    </div>
  );
}
