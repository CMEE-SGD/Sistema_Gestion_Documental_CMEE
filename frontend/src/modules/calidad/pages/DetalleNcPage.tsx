import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Pencil, Lock, History, CheckCircle2, RotateCcw } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import { VerificarEficaciaModal } from '../components/VerificarEficaciaModal';
import { AccionesVinculadas } from '../components/AccionesVinculadas';
import { encodeId, decodeId } from '../../../shared/utils/ids';
import { buildFileUrl } from '../../../shared/utils/backendUrl';
import { ArchivoFila, ListaArchivosPlan, archivosDePlan } from '../components/ArchivosPlanAccion';

const ESTADO_STYLES: Record<string, string> = {
    ABIERTA: 'bg-red-100 text-red-700',
    EN_CURSO: 'bg-amber-100 text-amber-700',
    VERIFICADA: 'bg-sky-100 text-sky-700',
    CERRADA: 'bg-emerald-100 text-emerald-700',
};

export const DetalleNcPage = () => {
    const { auditoriaId: rawAid, ncId: rawNcId } = useParams<{auditoriaId: string; ncId: string}>();
    const auditoriaId = rawAid ? decodeId(rawAid) : undefined;
    const ncId = rawNcId ? decodeId(rawNcId) : undefined;
    const navigate = useNavigate();
    const { alert, confirm } = useAlert();
    const { toast } = useToast();
    const [nc, setNc] = useState<any>(null);
    const [verifOpen, setVerifOpen] = useState(false);
    // Reapertura: desde VERIFICADA se vuelve a EN_CURSO y desde CERRADA también
    // (MC21 Anexo I). En ambos casos el motivo es obligatorio y queda registrado.
    const [reapertura, setReapertura] = useState(false);
    const [motivo, setMotivo] = useState('');
    const [guardando, setGuardando] = useState(false);

    const abrirReapertura = () => {
        setMotivo('');
        setReapertura(true);
    };

    const volverA = auditoriaId ? `/calidad/auditorias/${encodeId(auditoriaId)}` : '/calidad/no-conformidades';

    const fetchNc = async () => {
        try {
            const res = await api.get(`/calidad/no-conformidades/${ncId}`);
            setNc(res.data);
        } catch (error) {
            console.error('Error recargando NC', error);
        }
    };

    useEffect(() => {
        api.get(`/calidad/no-conformidades/${ncId}`)
            .then(res => setNc(res.data))
            .catch(() => navigate(volverA));
    }, [ncId]);

    const estadoBadge = (estado: string) => (
        <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${ESTADO_STYLES[estado] || 'bg-gray-100 text-gray-700'}`}>
            {estado || 'ABIERTA'}
        </span>
    );

    const rutaPlan = (editar?: boolean) =>
        auditoriaId
            ? `/calidad/auditorias/${encodeId(auditoriaId)}/nc/${encodeId(ncId!)}/plan-accion${editar ? '?editar=1' : ''}`
            : `/calidad/no-conformidades/${encodeId(ncId!)}/plan-accion${editar ? '?editar=1' : ''}`;

    const handleCerrar = async () => {
        if (!await confirm({ title: 'Cerrar NC', message: '¿Confirma el cierre formal de esta no conformidad? La eficacia de las acciones consta como EFICAZ en el plan de acción.' })) return;
        try {
            await api.patch(`/calidad/no-conformidades/${ncId}/estado`, { estado: 'CERRADA', observaciones: 'Cierre formal de la no conformidad' });
            toast({ message: 'No conformidad cerrada correctamente.' });
            const res = await api.get(`/calidad/no-conformidades/${ncId}`);
            setNc(res.data);
        } catch (error: any) {
            await alert({ message: error.response?.data?.message || 'Error al cerrar la no conformidad.' });
        }
    };

    const confirmarReapertura = async () => {
        if (!reapertura || !motivo.trim()) {
            await alert({ message: 'Debe indicar el motivo de la reapertura.' });
            return;
        }
        setGuardando(true);
        try {
            await api.patch(`/calidad/no-conformidades/${ncId}/estado`, {
                estado: 'EN_CURSO',
                observaciones: motivo.trim(),
            });
            toast({ message: 'No conformidad reabierta. El motivo quedó en la trazabilidad.' });
            setReapertura(false);
            setMotivo('');
            const res = await api.get(`/calidad/no-conformidades/${ncId}`);
            setNc(res.data);
        } catch (error: any) {
            await alert({ message: error.response?.data?.message || 'Error al reabrir la no conformidad.' });
        } finally {
            setGuardando(false);
        }
    };

    if (!nc) return <div className="p-8 text-center text-gray-400">Cargando...</div>;

    return (
        <div className="p-6 max-w-4xl mx-auto">
            <button onClick={() => navigate(volverA)} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-800 transition-colors mb-4">
                <ArrowLeft className="w-4 h-4" /> {auditoriaId ? 'Volver a la auditoría' : 'Volver a no conformidades'}
            </button>

            <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
                <table className="w-full text-sm border-collapse">
                    <tbody>
                        <tr className="border-b border-gray-200">
                            <td className="w-[10%] p-4 text-center align-top border-r border-gray-200">
                                <div className="text-xs text-gray-500 mb-1">Categoría</div>
                                <div className="font-bold text-base">{nc.categoria || 'NC'}</div>
                            </td>
                            <td className="w-[8%] p-4 text-center align-top border-r border-gray-200">
                                <div className="text-xs text-gray-500 mb-1">No.</div>
                                <div className="font-bold text-base">{nc.codigo}</div>
                            </td>
                            <td className="p-4 align-top">
                                <div className="text-xs text-gray-500 mb-1">Requisito</div>
                                <div>{nc.requisito || '-'}</div>
                            </td>
                        </tr>
                        <tr className="border-b border-gray-200">
                            <td colSpan={3} className="p-4 align-top">
                                <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                                    <div>
                                        <div className="text-xs text-gray-500 mb-1">Estado</div>
                                        {estadoBadge(nc.estado)}
                                    </div>
                                    {nc.responsable && (
                                        <div>
                                            <div className="text-xs text-gray-500 mb-1">Responsable</div>
                                            <div className="text-sm font-medium">{nc.responsable.nombre} {nc.responsable.apellidos}</div>
                                        </div>
                                    )}
                                    {nc.fecha_cierre && (
                                        <div>
                                            <div className="text-xs text-gray-500 mb-1">Fecha de cierre</div>
                                            <div className="text-sm font-medium">{new Date(nc.fecha_cierre).toLocaleDateString()}</div>
                                        </div>
                                    )}
                                </div>
                            </td>
                        </tr>
                        <tr className="border-b border-gray-200">
                            <td colSpan={3} className="p-4 align-top">
                                <div className="text-xs text-gray-500 mb-1">{nc.categoria === 'COM' ? 'Comentarios:' : 'No conformidades:'}</div>
                                <div className="whitespace-pre-wrap">{nc.hallazgo}</div>
                            </td>
                        </tr>
                        {nc.evidencia && (
                            <tr>
                                <td colSpan={3} className="p-4 align-top">
                                    <div className="text-xs text-gray-500 mb-1">Evidencias:</div>
                                    <div className="whitespace-pre-wrap">{nc.evidencia}</div>
                                </td>
                            </tr>
                        )}
                        {nc.archivo && (
                            <tr>
                                <td colSpan={3} className="p-4 align-top">
                                    <div className="text-xs text-gray-500 mb-1">Archivo adjunto:</div>
                                    <a href={buildFileUrl(nc.archivo) ?? undefined} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:text-blue-800 underline">Ver/descargar archivo</a>
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {nc.plan_accion && (
                <div className="mt-6 bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-lg font-bold text-gray-800">Plan de Acción</h2>
                        {nc.estado !== 'CERRADA' && (
                            <div className="flex items-center gap-2">
                                <button onClick={() => setVerifOpen(true)} className="flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-md shadow-sm transition-colors">
                                    <CheckCircle2 className="w-3 h-3" /> Verificar Eficacia
                                </button>
                                <button onClick={() => navigate(rutaPlan(true))} className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md shadow-sm transition-colors">
                                    <Pencil className="w-3 h-3" /> Editar Plan de Acción
                                </button>
                            </div>
                        )}
                    </div>

                    {nc.verificacion_eficacia && (
                        <div className="mb-4 border border-gray-300 rounded overflow-hidden">
                            <div className="bg-gray-100 border-b border-gray-300 px-3 py-2 text-xs font-bold text-gray-700">Verificación de eficacia — aprobación del Jefe de Calidad</div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-3">
                                <div>
                                    <div className="text-xs text-gray-500 mb-1">Aprobado por</div>
                                    <div className="text-sm font-medium">{nc.verificacion_eficacia.aprobado_por || '—'}</div>
                                </div>
                                <div>
                                    <div className="text-xs text-gray-500 mb-1">Fecha</div>
                                    <div className="text-sm font-medium">{nc.verificacion_eficacia.fecha || '—'}</div>
                                </div>
                                <div>
                                    <div className="text-xs text-gray-500 mb-1">Resultado</div>
                                    <div className="text-sm font-medium">
                                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${nc.verificacion_eficacia.resultado === 'EFICAZ' ? 'bg-emerald-100 text-emerald-700' : nc.verificacion_eficacia.resultado === 'PARCIAL' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>
                                            {nc.verificacion_eficacia.resultado || '—'}
                                        </span>
                                    </div>
                                </div>
                            </div>
                            {nc.verificacion_eficacia.observaciones && (
                                <div className="px-3 pb-3">
                                    <div className="text-xs text-gray-500 mb-1">Observaciones</div>
                                    <div className="text-sm whitespace-pre-wrap">{nc.verificacion_eficacia.observaciones}</div>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="border border-gray-300 rounded mb-4">
                        <div className="grid grid-cols-12 bg-gray-100 border-b border-gray-300">
                            <div className="col-span-10 px-3 py-2 text-xs font-bold text-gray-700">Análisis de Extensión</div>
                            <div className="col-span-2 px-3 py-2 text-xs font-bold text-gray-700 text-center">Ob.</div>
                        </div>
                        <div className="grid grid-cols-12">
                            <div className="col-span-10 p-3 border-r border-gray-200" dangerouslySetInnerHTML={{ __html: nc.plan_accion.analisisExtension || '' }} />
                            <div className="col-span-2 p-3 border-l border-gray-200 text-sm whitespace-pre-wrap">{nc.plan_accion.obExtension || ''}</div>
                        </div>
                    </div>

                    <div className="border border-gray-300 rounded mb-4">
                        <div className="grid grid-cols-12 bg-gray-100 border-b border-gray-300">
                            <div className="col-span-10 px-3 py-2 text-xs font-bold text-gray-700">Análisis de Causa</div>
                            <div className="col-span-2 px-3 py-2 text-xs font-bold text-gray-700 text-center">Ob.</div>
                        </div>
                        <div className="grid grid-cols-12">
                            <div className="col-span-10 p-3 border-r border-gray-200" dangerouslySetInnerHTML={{ __html: nc.plan_accion.analisisCausa || '' }} />
                            <div className="col-span-2 p-3 border-l border-gray-200 text-sm whitespace-pre-wrap">{nc.plan_accion.obCausa || ''}</div>
                        </div>
                    </div>

                    <div className="mb-4">
                        <div className="bg-gray-100 border border-gray-300 rounded-t px-3 py-2 text-xs font-bold text-gray-700">Causa Raíz:</div>
                        <div className="border border-t-0 border-gray-300 rounded-b p-3 text-sm" dangerouslySetInnerHTML={{ __html: nc.plan_accion.causaRaiz || '' }} />
                    </div>

                    {archivosDePlan(nc.plan_accion).length > 0 && (
                        <div className="mb-4 p-3 bg-gray-50 border border-gray-300 rounded">
                            <div className="text-xs font-semibold text-gray-700 mb-1">Documentos adjuntos (Plan de Acción):</div>
                            <ListaArchivosPlan archivos={archivosDePlan(nc.plan_accion)} />
                        </div>
                    )}

                    {nc.plan_accion.correcciones && nc.plan_accion.correcciones.length > 0 && (
                        <div className="border border-gray-300 rounded mb-4 overflow-hidden">
                            <div className="grid grid-cols-12 bg-gray-100 border-b border-gray-300 text-xs font-bold text-gray-700">
                                <div className="col-span-3 px-3 py-2">Corrección</div>
                                <div className="col-span-2 px-3 py-2">Evidencia/s a presentar</div>
                                <div className="col-span-2 px-3 py-2">Fecha Implementación</div>
                                <div className="col-span-2 px-3 py-2">Observaciones SAE</div>
                                <div className="col-span-1 px-3 py-2 text-center">Ob.</div>
                                <div className="col-span-2 px-3 py-2">Archivo</div>
                            </div>
                            {nc.plan_accion.correcciones.map((c: any, i: number) => (
                                <div key={i} className="grid grid-cols-12 border-b border-gray-200 last:border-b-0">
                                    <div className="col-span-3 p-2 border-r border-gray-200 text-sm whitespace-pre-wrap">{c.correccion || '-'}</div>
                                    <div className="col-span-2 p-2 border-r border-gray-200 text-sm whitespace-pre-wrap">{c.evidencia || '-'}</div>
                                    <div className="col-span-2 p-2 border-r border-gray-200 text-sm">{c.fecha || '-'}</div>
                                    <div className="col-span-2 p-2 border-r border-gray-200 text-sm whitespace-pre-wrap">{c.observaciones || '-'}</div>
                                    <div className="col-span-1 p-2 border-l border-gray-200 text-sm whitespace-pre-wrap">{c.ob || '-'}</div>
                                    <div className="col-span-2 p-2 border-l border-gray-200 text-sm"><ArchivoFila fila={c} /></div>
                                </div>
                            ))}
                        </div>
                    )}

                    {nc.plan_accion.accionesCorrectivas && nc.plan_accion.accionesCorrectivas.length > 0 && (
                        <div className="border border-gray-300 rounded overflow-hidden">
                            <div className="grid grid-cols-12 bg-gray-100 border-b border-gray-300 text-xs font-bold text-gray-700">
                                <div className="col-span-3 px-3 py-2">Acción Correctiva</div>
                                <div className="col-span-2 px-3 py-2">Evidencia/s a presentar</div>
                                <div className="col-span-2 px-3 py-2">Fecha Implementación</div>
                                <div className="col-span-2 px-3 py-2">Observaciones SAE</div>
                                <div className="col-span-1 px-3 py-2 text-center">Ob.</div>
                                <div className="col-span-2 px-3 py-2">Archivo</div>
                            </div>
                            {nc.plan_accion.accionesCorrectivas.map((a: any, i: number) => (
                                <div key={i} className="grid grid-cols-12 border-b border-gray-200 last:border-b-0">
                                    <div className="col-span-3 p-2 border-r border-gray-200 text-sm whitespace-pre-wrap">{a.accion || '-'}</div>
                                    <div className="col-span-2 p-2 border-r border-gray-200 text-sm whitespace-pre-wrap">{a.evidencia || '-'}</div>
                                    <div className="col-span-2 p-2 border-r border-gray-200 text-sm">{a.fecha || '-'}</div>
                                    <div className="col-span-2 p-2 border-r border-gray-200 text-sm whitespace-pre-wrap">{a.observaciones || '-'}</div>
                                    <div className="col-span-1 p-2 border-l border-gray-200 text-sm whitespace-pre-wrap">{a.ob || '-'}</div>
                                    <div className="col-span-2 p-2 border-l border-gray-200 text-sm"><ArchivoFila fila={a} /></div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            <div className="mt-6 bg-white rounded-lg shadow-sm border border-gray-200 pt-4">
                <AccionesVinculadas origenTipo="AUDITORIA_NC" origenId={nc.id} />
            </div>

            {(nc.estado === 'EN_CURSO' || nc.estado === 'VERIFICADA') && (
                <div className="mt-6 flex justify-end gap-3">
                    <button onClick={() => navigate(volverA)} className="flex items-center gap-1.5 px-4 py-2 border border-gray-300 text-gray-700 text-sm font-medium rounded-md hover:bg-gray-50 transition-colors">
                        <ArrowLeft className="w-4 h-4" /> Regresar
                    </button>
                    {nc.estado === 'VERIFICADA' && (
                        <button onClick={handleCerrar} className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-md shadow-sm transition-colors">
                            <Lock className="w-4 h-4" /> Cerrar NC
                        </button>
                    )}
                </div>
            )}
            {(nc.estado === 'VERIFICADA' || nc.estado === 'CERRADA') && (
                <div className="mt-2 flex justify-end">
                    <button onClick={abrirReapertura} className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-medium rounded-md transition-colors">
                        Reabrir NC
                    </button>
                </div>
            )}
            {nc.estado === 'EN_CURSO' && (
                <p className="mt-2 text-xs text-gray-500 text-right">
                    El cierre solo es posible cuando la eficacia de las acciones consta como EFICAZ (estado VERIFICADA).
                </p>
            )}

            {nc.historial && nc.historial.length > 0 && (
                <div className="mt-6 bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                    <div className="flex items-center gap-2 mb-4">
                        <History className="w-4 h-4 text-gray-500" />
                        <h2 className="text-lg font-bold text-gray-800">Trazabilidad del estado</h2>
                    </div>
                    <ol className="relative border-l border-gray-200 ml-2 space-y-5">
                        {nc.historial.map((h: any, i: number) => (
                            <li key={i} className="ml-6">
                                <span className={`absolute -left-[7px] mt-1.5 w-3.5 h-3.5 rounded-full border-2 border-white ${h.estado_nuevo === 'CERRADA' ? 'bg-emerald-500' : h.estado_nuevo === 'VERIFICADA' ? 'bg-sky-500' : h.estado_nuevo === 'EN_CURSO' ? 'bg-amber-500' : 'bg-red-500'}`} />
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <span className="text-sm font-semibold text-gray-800">
                                        {h.estado_anterior ? `${h.estado_anterior} → ${h.estado_nuevo}` : `Inicio → ${h.estado_nuevo}`}
                                    </span>
                                    <span className="text-xs text-gray-500">{new Date(h.createdAt).toLocaleString()}</span>
                                </div>
                                <div className="text-xs text-gray-500 mt-0.5">
                                    {h.accion === 'CREACION'
                                        ? 'Registro de la no conformidad'
                                        : h.accion === 'REAPERTURA'
                                            ? 'Reapertura de la no conformidad'
                                            : 'Cambio de estado'}
                                    {h.realizado_por ? ` — ${h.realizado_por.nombre} ${h.realizado_por.apellidos}` : ''}
                                </div>
                                {h.observaciones && <div className="text-xs text-gray-600 mt-1 whitespace-pre-wrap">{h.observaciones}</div>}
                            </li>
                        ))}
                    </ol>
                </div>
            )}

            {!nc.plan_accion && (
                <div className="mt-6 flex justify-end">
                    <button onClick={() => navigate(rutaPlan())} className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md shadow-sm transition-colors">
                        Crear Plan de Acción
                    </button>
                </div>
            )}

            <VerificarEficaciaModal
                nc={nc}
                isOpen={verifOpen}
                onClose={() => setVerifOpen(false)}
                onSuccess={fetchNc}
            />

            {reapertura && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg shadow-xl w-full max-w-lg">
                        <div className="flex items-center gap-2 px-5 py-3 border-b border-gray-200">
                            <RotateCcw className="w-5 h-5 text-amber-600" />
                            <h3 className="text-base font-semibold text-gray-800">
                                Reabrir no conformidad {nc.codigo}
                            </h3>
                        </div>
                        <div className="p-5">
                            <p className="text-sm text-gray-600 mb-3">
                                {nc.estado === 'CERRADA'
                                    ? 'La no conformidad volverá al estado EN_CURSO y se liberará la fecha de cierre. El motivo es obligatorio y queda registrado en la trazabilidad (MC21, Anexo I).'
                                    : 'La no conformidad volverá al estado EN_CURSO para ajustar las acciones. El motivo es obligatorio y queda registrado en la trazabilidad.'}
                            </p>
                            <label className="block text-xs font-bold text-gray-700 mb-1">MOTIVO DE LA REAPERTURA *</label>
                            <textarea
                                value={motivo}
                                onChange={(e) => setMotivo(e.target.value)}
                                rows={4}
                                autoFocus
                                placeholder="Explique por qué se reabre la no conformidad"
                                className="w-full border border-gray-300 rounded px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                            />
                        </div>
                        <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-200">
                            <button
                                onClick={() => setReapertura(false)}
                                disabled={guardando}
                                className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 transition-colors"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={confirmarReapertura}
                                disabled={guardando || !motivo.trim()}
                                className="px-4 py-2 text-sm font-medium text-white bg-amber-500 hover:bg-amber-600 rounded-md disabled:opacity-50 transition-colors"
                            >
                                {guardando ? 'Reabriendo...' : 'Reabrir NC'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
