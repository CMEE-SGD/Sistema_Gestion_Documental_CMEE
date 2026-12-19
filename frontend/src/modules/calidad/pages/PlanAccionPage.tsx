import { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, Save, Eye, Pencil, X, CheckCircle2 } from 'lucide-react';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import '@sd-vk/spa-quill-table-better';
import '@sd-vk/spa-quill-table-better/dist/quill-table-better.css';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import { encodeId, decodeId } from '../../../shared/utils/ids';
import { ListaArchivosPlan, ListaPendientes, archivosDePlan, MAX_ARCHIVOS, type ArchivoPlan } from '../components/ArchivosPlanAccion';

import CampoFecha from '../../../shared/components/atoms/CampoFecha';
import { SelectBuscable } from '../../../shared/components/molecules/SelectBuscable';
const autoResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
};

const modules = {
    toolbar: [
        ['bold', 'italic', 'underline', 'strike'],
        [{ 'list': 'ordered' }, { 'list': 'bullet' }],
        ['blockquote', 'code-block'],
        ['link'],
        ['table-better'],
        ['clean']
    ]
};

const formats = [
    'bold', 'italic', 'underline', 'strike',
    'blockquote', 'code-block',
    'list', 'bullet',
    'link',
    'table-better'
];

// `files` son los archivos elegidos y aún sin guardar.
type FilaPlan = {
    correccion?: string; accion?: string; evidencia: string; fecha: string; observaciones: string; ob: string;
    archivos?: ArchivoPlan[]; files?: File[];
};

const conArchivos = (filas: any[] = []): FilaPlan[] =>
    filas.map(({ archivo, archivo_nombre, ...fila }) => ({ ...fila, archivos: archivosDePlan({ archivo, archivo_nombre, ...fila }) }));

export const PlanAccionPage = () => {
    const { auditoriaId: rawAid, ncId: rawNcId } = useParams<{auditoriaId: string; ncId: string}>();
    const auditoriaId = rawAid ? decodeId(rawAid) : undefined;
    const ncId = rawNcId ? decodeId(rawNcId) : undefined;
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { alert, pedirMotivo } = useAlert();
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    const [fetching, setFetching] = useState(true);
    const [planAccionExists, setPlanAccionExists] = useState(false);
    const [editing, setEditing] = useState(searchParams.get('editar') === '1');

    const [analisisExtension, setAnalisisExtension] = useState('');
    const [obExtension, setObExtension] = useState('');
    const [causaRaiz, setCausaRaiz] = useState('');

    const [analisisCausa, setAnalisisCausa] = useState('');
    const [obCausa, setObCausa] = useState('');

    const [correcciones, setCorrecciones] = useState<FilaPlan[]>([
        { correccion: '', evidencia: '', fecha: '', observaciones: '', ob: '' },
    ]);
    // Copia de las tablas tal como están guardadas, para deshacer al cancelar.
    const [guardado, setGuardado] = useState('');
    const [numeroNc, setNumeroNc] = useState('');
    const [accionesCorrectivas, setAccionesCorrectivas] = useState<FilaPlan[]>([
        { accion: '', evidencia: '', fecha: '', observaciones: '', ob: '' },
    ]);

    const [personas, setPersonas] = useState<any[]>([]);
    const [estadoNc, setEstadoNc] = useState('');
    const [verificacion, setVerificacion] = useState<any>(null);
    const [verificadorId, setVerificadorId] = useState('');
    const [fechaVerif, setFechaVerif] = useState('');
    const [resultadoVerif, setResultadoVerif] = useState('EFICAZ');
    const [observacionesVerif, setObservacionesVerif] = useState('');

    useEffect(() => {
        api.get('/personas/selector')
            .then(res => setPersonas(res.data))
            .catch(() => setPersonas([]));
    }, []);

    useEffect(() => {
        const fetchPlanAccion = async () => {
            try {
                const res = await api.get(`/calidad/no-conformidades/${ncId}`);
                const nc = res.data;
                const pa = nc.plan_accion;
                setEstadoNc(nc.estado || '');
                setNumeroNc(nc.codigo || '');
                if (pa) {
                    setPlanAccionExists(true);
                    setAnalisisExtension(pa.analisisExtension || '');
                    setObExtension(pa.obExtension || '');
                    setAnalisisCausa(pa.analisisCausa || '');
                    setObCausa(pa.obCausa || '');
                    setCausaRaiz(pa.causaRaiz || '');
                    if (pa.correcciones && pa.correcciones.length > 0) setCorrecciones(conArchivos(pa.correcciones));
                    if (pa.accionesCorrectivas && pa.accionesCorrectivas.length > 0) setAccionesCorrectivas(conArchivos(pa.accionesCorrectivas));
                    setGuardado(JSON.stringify({ correcciones: conArchivos(pa.correcciones), acciones: conArchivos(pa.accionesCorrectivas) }));
                }
                if (nc.verificacion_eficacia) {
                    setVerificacion(nc.verificacion_eficacia);
                    setVerificadorId(nc.verificacion_eficacia.aprobado_por_id ? String(nc.verificacion_eficacia.aprobado_por_id) : '');
                    setFechaVerif(nc.verificacion_eficacia.fecha || '');
                    setResultadoVerif(nc.verificacion_eficacia.resultado || 'EFICAZ');
                    setObservacionesVerif(nc.verificacion_eficacia.observaciones || '');
                }
            } catch (error) {
                console.error('Error cargando plan de acción', error);
            } finally {
                setFetching(false);
            }
        };
        fetchPlanAccion();
    }, [ncId]);

    const addCorreccion = () => setCorrecciones([...correcciones, { correccion: '', evidencia: '', fecha: '', observaciones: '', ob: '' }]);
    const removeCorreccion = (i: number) => setCorrecciones(correcciones.filter((_, idx) => idx !== i));
    const updateCorreccion = (i: number, field: string, value: string) => {
        const copy = [...correcciones]; (copy[i] as any)[field] = value; setCorrecciones(copy);
    };

    const addAccion = () => setAccionesCorrectivas([...accionesCorrectivas, { accion: '', evidencia: '', fecha: '', observaciones: '', ob: '' }]);
    const removeAccion = (i: number) => setAccionesCorrectivas(accionesCorrectivas.filter((_, idx) => idx !== i));
    const updateAccion = (i: number, field: string, value: string) => {
        const copy = [...accionesCorrectivas]; (copy[i] as any)[field] = value; setAccionesCorrectivas(copy);
    };

    const cambiarFila = (tabla: 'correcciones' | 'acciones', i: number, cambios: Partial<FilaPlan>) =>
        (tabla === 'correcciones' ? setCorrecciones : setAccionesCorrectivas)(filas => filas.map((f, idx) => idx === i ? { ...f, ...cambios } : f));

    const agregarArchivos = async (tabla: 'correcciones' | 'acciones', i: number, fila: FilaPlan, lista: FileList | null) => {
        const elegidos = Array.from(lista || []);
        if ((fila.archivos?.length || 0) + (fila.files?.length || 0) + elegidos.length > MAX_ARCHIVOS) {
            await alert({ message: `Cada corrección o acción correctiva admite hasta ${MAX_ARCHIVOS} archivos.` });
            return;
        }
        cambiarFila(tabla, i, { files: [...(fila.files || []), ...elegidos] });
    };

    const cancelarEdicion = () => {
        if (guardado) {
            const g = JSON.parse(guardado);
            if (g.correcciones?.length) setCorrecciones(g.correcciones);
            if (g.acciones?.length) setAccionesCorrectivas(g.acciones);
        }
        setEditing(false);
    };

    const celdaArchivo = (tabla: 'correcciones' | 'acciones', i: number, fila: FilaPlan) => {
        const guardados = fila.archivos || [];
        const pendientes = fila.files || [];
        const total = guardados.length + pendientes.length;
        return (
            <div className="col-span-2 p-2 border-l border-gray-200 text-xs flex flex-col items-start gap-1">
                <ListaArchivosPlan archivos={guardados} onQuitar={readOnly ? undefined : n => cambiarFila(tabla, i, { archivos: guardados.filter((_, idx) => idx !== n) })} />
                <ListaPendientes archivos={pendientes} onQuitar={n => cambiarFila(tabla, i, { files: pendientes.filter((_, idx) => idx !== n) })} />
                {readOnly && total === 0 && <span className="text-gray-400">-</span>}
                {!readOnly && total < MAX_ARCHIVOS && (
                    <label className="cursor-pointer px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 font-medium">
                        Adjuntar ({total}/{MAX_ARCHIVOS})
                        <input type="file" multiple accept=".xlsx,.xls,.pdf,.doc,.docx" className="hidden" onChange={e => { agregarArchivos(tabla, i, fila, e.target.files); e.target.value = ''; }} />
                    </label>
                )}
            </div>
        );
    };

    const handleSave = async () => {
        setLoading(true);
        try {
            // El plan de una NC cerrada es un registro de lo cerrado: no se
            // modifica sin reapertura (MC21 Anexo I).
            if (estadoNc === 'CERRADA') {
                await alert({ message: 'La no conformidad está CERRADA. Reábrala indicando el motivo si necesita modificar el plan de acción.' });
                return;
            }
            const fd = new FormData();
            // Los archivos nuevos viajan aparte y cada fila indica cuáles le tocan.
            const nuevos: File[] = [];
            const preparar = (filas: FilaPlan[]) => filas.map(({ files, ...fila }) =>
                files?.length ? { ...fila, archivo_indices: files.map(f => nuevos.push(f) - 1) } : fila);
            fd.append('plan_accion', JSON.stringify({ analisisExtension, obExtension, analisisCausa, obCausa, causaRaiz, correcciones: preparar(correcciones), accionesCorrectivas: preparar(accionesCorrectivas) }));
            nuevos.forEach(f => fd.append('plan_accion_archivo', f));
            const motivo = await pedirMotivo({ title: 'Guardar plan de acción', message: 'Va a guardar el plan de acción de esta no conformidad.', confirmLabel: 'Guardar' });
            if (!motivo) return;
            await api.patch(`/calidad/no-conformidades/${ncId}`, fd, { motivo });
            if (!planAccionExists) {
                await api.patch(`/calidad/no-conformidades/${ncId}/estado`, { estado: 'EN_CURSO', observaciones: 'Plan de acción registrado' });
                setEstadoNc('EN_CURSO');
            }
            toast({ message: 'Plan de acción guardado correctamente.' });
            navigate(auditoriaId ? `/calidad/auditorias/${encodeId(auditoriaId)}/nc/${encodeId(ncId!)}` : `/calidad/no-conformidades/${encodeId(ncId!)}`);
        } catch (error: any) {
            const msg = error.response?.data?.message || 'Error al guardar el plan de acción';
            await alert({ message: msg });
        } finally {
            setLoading(false);
        }
    };

    const handleVerificar = async () => {
        if (!verificadorId) {
            await alert({ message: 'Seleccione el Jefe de Calidad que aprueba la verificación.' });
            return;
        }
        if (!fechaVerif) {
            await alert({ message: 'Ingrese la fecha de verificación.' });
            return;
        }
        setLoading(true);
        try {
            // Una NC cerrada solo se modifica reabriéndola con motivo (MC21 Anexo I).
            if (estadoNc === 'CERRADA') {
                await alert({ message: 'La no conformidad está CERRADA. Debe reabrirla indicando el motivo antes de registrar una nueva verificación de eficacia.' });
                return;
            }
            const persona = personas.find(p => p.id === Number(verificadorId));
            const verif = {
                aprobado_por: persona ? `${persona.nombre} ${persona.apellidos}` : '',
                aprobado_por_id: Number(verificadorId),
                fecha: fechaVerif,
                resultado: resultadoVerif,
                observaciones: observacionesVerif,
            };
            const fd = new FormData();
            fd.append('verificacion_eficacia', JSON.stringify(verif));
            const motivo = await pedirMotivo({ title: 'Registrar verificación', message: 'Va a registrar la verificación de eficacia de esta no conformidad.', confirmLabel: 'Registrar' });
            if (!motivo) return;
            await api.patch(`/calidad/no-conformidades/${ncId}`, fd, { motivo });
            if (resultadoVerif === 'EFICAZ') {
                if (estadoNc !== 'EN_CURSO' && estadoNc !== 'VERIFICADA') {
                    await api.patch(`/calidad/no-conformidades/${ncId}/estado`, { estado: 'EN_CURSO', observaciones: 'Inicio de acciones' });
                }
                if (estadoNc !== 'VERIFICADA') {
                    await api.patch(`/calidad/no-conformidades/${ncId}/estado`, { estado: 'VERIFICADA', observaciones: observacionesVerif || 'Eficacia de las acciones verificada' });
                }
            } else {
                if (estadoNc !== 'EN_CURSO') {
                    await api.patch(`/calidad/no-conformidades/${ncId}/estado`, { estado: 'EN_CURSO', observaciones: 'Verificación no eficaz: se mantienen/ajustan las acciones' });
                }
            }
            toast({ message: resultadoVerif === 'EFICAZ' ? 'Verificación registrada. La NC quedó como VERIFICADA.' : 'Verificación registrada. La NC continúa EN CURSO.' });
            navigate(auditoriaId ? `/calidad/auditorias/${encodeId(auditoriaId)}/nc/${encodeId(ncId!)}` : `/calidad/no-conformidades/${encodeId(ncId!)}`);
        } catch (error: any) {
            const msg = error.response?.data?.message || 'Error al registrar la verificación';
            await alert({ message: msg });
        } finally {
            setLoading(false);
        }
    };

    const readOnly = planAccionExists && !editing;

    const jefesCalidad = personas.filter((p: any) => p.puestos?.some((pp: any) => pp.activo && pp.puesto?.codigo === 'JDC'));
    const listaJefes = jefesCalidad.length > 0 ? jefesCalidad : personas;

    const resultadoBadge = (r: string) => {
        const styles: Record<string, string> = {
            EFICAZ: 'bg-emerald-100 text-emerald-700',
            PARCIAL: 'bg-amber-100 text-amber-700',
            NO_EFICAZ: 'bg-red-100 text-red-700',
        };
        return <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${styles[r] || 'bg-gray-100 text-gray-700'}`}>{r || '—'}</span>;
    };

    return (
        <div className="p-6 max-w-5xl mx-auto">
            <div className="mb-6">
                <button onClick={() => navigate(auditoriaId ? `/calidad/auditorias/${encodeId(auditoriaId)}/nc/${encodeId(ncId!)}` : `/calidad/no-conformidades/${encodeId(ncId!)}`)} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-800 transition-colors mb-2">
                    <ArrowLeft className="w-4 h-4" /> Volver a la NC
                </button>
                <h1 className="text-2xl font-bold text-gray-800">Plan de Acción</h1>
                <p className="text-sm text-gray-500">Correcciones y Acciones Correctivas propuestas por el OEC</p>
            </div>

            {readOnly && (
                <div className="mb-4 flex items-center gap-2 px-4 py-2 bg-blue-50 border border-blue-200 rounded-lg">
                    <Eye className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="text-sm text-blue-800 font-medium">Este plan de acción ya fue guardado y se muestra en modo solo lectura.</span>
                    <button type="button" onClick={() => setEditing(true)} className="ml-auto flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md shadow-sm transition-colors">
                        <Pencil className="w-3 h-3" /> Editar
                    </button>
                </div>
            )}

            <div className={`bg-white rounded-lg shadow-sm border border-gray-200 p-6 ${readOnly ? 'read-only' : ''}`}>
                <p className="font-bold text-sm text-gray-800 mb-4">
                    a. <u>Plan de Acción: Correcciones y Acciones Correctivas propuestas por el OEC y revisadas por el Equipo Evaluador del SAE. (ver instrucciones del literal a)</u>
                </p>

                {/* No. NC */}
                <div className="mb-4">
                    <span className="text-xs font-semibold text-gray-500">No. NC: <span className="text-gray-800">{numeroNc}</span></span>
                </div>

                {/* Análisis de Extensión */}
                <div className="border border-gray-300 rounded mb-4">
                    <div className="grid grid-cols-12 bg-gray-100 border-b border-gray-300">
                        <div className="col-span-10 px-3 py-2 text-xs font-bold text-gray-700">Análisis de Extensión</div>
                        <div className="col-span-2 px-3 py-2 text-xs font-bold text-gray-700 text-center">Ob.</div>
                    </div>
                    <div className="grid grid-cols-12">
                        <div className="col-span-10 p-3 border-r border-gray-200">
                            <ReactQuill
                                theme="snow"
                                value={analisisExtension}
                                onChange={setAnalisisExtension}
                                modules={modules}
                                formats={formats}
                                placeholder="Describa el análisis de extensión..."
                                className="text-sm plan-accion-editor"
                                style={{ minHeight: 100 }}
                                readOnly={readOnly}
                            />
                        </div>
                        <div className="col-span-2 p-3 border-l border-gray-200">
                            <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={obExtension} onChange={e => setObExtension(e.target.value)} onInput={autoResize} placeholder="Ob." readOnly={readOnly} />
                        </div>
                    </div>
                </div>

                {/* Análisis de Causa */}
                <div className="border border-gray-300 rounded mb-4">
                    <div className="grid grid-cols-12 bg-gray-100 border-b border-gray-300">
                        <div className="col-span-10 px-3 py-2 text-xs font-bold text-gray-700">Análisis de Causa</div>
                        <div className="col-span-2 px-3 py-2 text-xs font-bold text-gray-700 text-center">Ob.</div>
                    </div>
                    <div className="grid grid-cols-12">
                        <div className="col-span-10 p-3 border-r border-gray-200">
                            <ReactQuill
                                theme="snow"
                                value={analisisCausa}
                                onChange={setAnalisisCausa}
                                modules={modules}
                                formats={formats}
                                placeholder="Escriba el análisis de causa..."
                                className="text-sm plan-accion-editor"
                                style={{ minHeight: 100 }}
                                readOnly={readOnly}
                            />
                        </div>
                        <div className="col-span-2 p-3 border-l border-gray-200">
                            <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={obCausa} onChange={e => setObCausa(e.target.value)} onInput={autoResize} placeholder="Ob." readOnly={readOnly} />
                        </div>
                    </div>
                </div>

                {/* Causa Raíz */}
                <div className="mb-4">
                    <div className="bg-gray-100 border border-gray-300 rounded-t px-3 py-2 text-xs font-bold text-gray-700">Causa Raíz:</div>
                    <div className="border border-t-0 border-gray-300 rounded-b p-3">
                        <ReactQuill
                            theme="snow"
                            value={causaRaiz}
                            onChange={setCausaRaiz}
                            modules={modules}
                            formats={formats}
                            placeholder="Describa la causa raíz..."
                            className="text-sm plan-accion-editor"
                            style={{ minHeight: 100 }}
                            readOnly={readOnly}
                        />
                    </div>
                </div>

                {/* Tabla Correcciones */}
                <div className="border border-gray-300 rounded mb-4 overflow-hidden">
                    <div className="grid grid-cols-12 bg-gray-100 border-b border-gray-300 text-xs font-bold text-gray-700">
                        <div className="col-span-3 px-3 py-2">Corrección</div>
                        <div className="col-span-2 px-3 py-2">Evidencia/s a presentar</div>
                        <div className="col-span-2 px-3 py-2">Fecha Implementación</div>
                        <div className="col-span-2 px-3 py-2">Observaciones SAE</div>
                        <div className="col-span-1 px-3 py-2 text-center">Ob.</div>
                        <div className="col-span-2 px-3 py-2">Archivo</div>
                    </div>
                    {correcciones.map((c, i) => (
                        <div key={i} className="grid grid-cols-12 border-b border-gray-200 last:border-b-0">
                            <div className="col-span-3 p-2 border-r border-gray-200">
                                <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={c.correccion} onChange={e => updateCorreccion(i, 'correccion', e.target.value)} onInput={autoResize} placeholder="Describa la corrección..." readOnly={readOnly} />
                            </div>
                            <div className="col-span-2 p-2 border-r border-gray-200">
                                <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={c.evidencia} onChange={e => updateCorreccion(i, 'evidencia', e.target.value)} onInput={autoResize} placeholder="Evidencia a presentar..." readOnly={readOnly} />
                            </div>
                            <div className="col-span-2 p-2 border-r border-gray-200">
                                <CampoFecha className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500" value={c.fecha} onChange={e => updateCorreccion(i, 'fecha', e.target.value)} readOnly={readOnly} />
                            </div>
                            <div className="col-span-2 p-2 border-r border-gray-200">
                                <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={c.observaciones} onChange={e => updateCorreccion(i, 'observaciones', e.target.value)} onInput={autoResize} placeholder="Sin observaciones" readOnly={readOnly} />
                            </div>
                            <div className="col-span-1 p-2 border-l border-gray-200">
                                <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={c.ob} onChange={e => updateCorreccion(i, 'ob', e.target.value)} onInput={autoResize} placeholder="Ob." readOnly={readOnly} />
                                {!readOnly && correcciones.length > 1 && (
                                    <button type="button" onClick={() => removeCorreccion(i)} className="text-red-500 hover:text-red-700 mt-1"><Trash2 className="w-3 h-3" /></button>
                                )}
                            </div>
                            {celdaArchivo('correcciones', i, c)}
                        </div>
                    ))}
                    <div className="p-2 text-center bg-gray-50">
                        {!readOnly && <button type="button" onClick={addCorreccion} className="text-xs text-blue-600 hover:text-blue-800 font-medium"><Plus className="w-3 h-3 inline mr-1" />Agregar Corrección</button>}
                    </div>
                </div>

                {/* Tabla Acciones Correctivas */}
                <div className="border border-gray-300 rounded overflow-hidden">
                    <div className="grid grid-cols-12 bg-gray-100 border-b border-gray-300 text-xs font-bold text-gray-700">
                        <div className="col-span-3 px-3 py-2">Acción Correctiva</div>
                        <div className="col-span-2 px-3 py-2">Evidencia/s a presentar</div>
                        <div className="col-span-2 px-3 py-2">Fecha Implementación</div>
                        <div className="col-span-2 px-3 py-2">Observaciones SAE</div>
                        <div className="col-span-1 px-3 py-2 text-center">Ob.</div>
                        <div className="col-span-2 px-3 py-2">Archivo</div>
                    </div>
                    {accionesCorrectivas.map((a, i) => (
                        <div key={i} className="grid grid-cols-12 border-b border-gray-200 last:border-b-0">
                            <div className="col-span-3 p-2 border-r border-gray-200">
                                <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={a.accion} onChange={e => updateAccion(i, 'accion', e.target.value)} onInput={autoResize} placeholder="Describa la acción correctiva..." readOnly={readOnly} />
                            </div>
                            <div className="col-span-2 p-2 border-r border-gray-200">
                                <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={a.evidencia} onChange={e => updateAccion(i, 'evidencia', e.target.value)} onInput={autoResize} placeholder="Evidencia a presentar..." readOnly={readOnly} />
                            </div>
                            <div className="col-span-2 p-2 border-r border-gray-200">
                                <CampoFecha className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500" value={a.fecha} onChange={e => updateAccion(i, 'fecha', e.target.value)} readOnly={readOnly} />
                            </div>
                            <div className="col-span-2 p-2 border-r border-gray-200">
                                <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={a.observaciones} onChange={e => updateAccion(i, 'observaciones', e.target.value)} onInput={autoResize} placeholder="Sin observaciones" readOnly={readOnly} />
                            </div>
                            <div className="col-span-1 p-2 border-l border-gray-200">
                                <textarea className="w-full border border-gray-300 rounded px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" value={a.ob} onChange={e => updateAccion(i, 'ob', e.target.value)} onInput={autoResize} placeholder="Ob." readOnly={readOnly} />
                                {!readOnly && accionesCorrectivas.length > 1 && (
                                    <button type="button" onClick={() => removeAccion(i)} className="text-red-500 hover:text-red-700 mt-1"><Trash2 className="w-3 h-3" /></button>
                                )}
                            </div>
                            {celdaArchivo('acciones', i, a)}
                        </div>
                    ))}
                    <div className="p-2 text-center bg-gray-50">
                        {!readOnly && <button type="button" onClick={addAccion} className="text-xs text-blue-600 hover:text-blue-800 font-medium"><Plus className="w-3 h-3 inline mr-1" />Agregar Acción Correctiva</button>}
                    </div>
                </div>

                <div className="mt-6 flex justify-end border-t border-gray-200 pt-4">
                    {!readOnly && (
                        <>
                            {planAccionExists && (
                                <button type="button" onClick={cancelarEdicion} className="px-5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-medium rounded-md shadow-sm transition-colors flex items-center gap-2 mr-2">
                                    <X className="w-4 h-4" /> Cancelar
                                </button>
                            )}
                            <button type="button" onClick={handleSave} disabled={loading} className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50">
                                <Save className="w-4 h-4" /> {loading ? 'Guardando...' : 'Guardar Plan de Acción'}
                            </button>
                        </>
                    )}
                </div>
            </div>

            {planAccionExists && (
                <div className="mt-6 bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                    <h2 className="text-lg font-bold text-gray-800">Verificación de eficacia de las acciones</h2>
                    <p className="text-sm text-gray-500 mb-4">Aprobación del Jefe de Calidad para el cierre de la no conformidad (ISO 17025 §8.7.2 / ISO 9001 §10.2.2.e)</p>

                    {verificacion ? (
                        <div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                                <div className="flex flex-col gap-1">
                                    <span className="text-xs font-semibold text-gray-500">Aprobado por</span>
                                    <span className="text-sm font-medium text-gray-800">{verificacion.aprobado_por || '—'}</span>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <span className="text-xs font-semibold text-gray-500">Fecha</span>
                                    <span className="text-sm font-medium text-gray-800">{verificacion.fecha || '—'}</span>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <span className="text-xs font-semibold text-gray-500">Resultado</span>
                                    <span className="text-sm font-medium">{resultadoBadge(verificacion.resultado)}</span>
                                </div>
                            </div>
                            <div className="mb-4">
                                <span className="text-xs font-semibold text-gray-500">Observaciones</span>
                                <div className="text-sm text-gray-700 whitespace-pre-wrap mt-1 p-3 bg-gray-50 border border-gray-200 rounded">
                                    {verificacion.observaciones || '—'}
                                </div>
                            </div>
                            <button type="button" onClick={() => setVerificacion(null)} className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md shadow-sm transition-colors">
                                <Pencil className="w-3 h-3" /> Registrar nueva verificación
                            </button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-4">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs font-semibold text-gray-700">Aprobado por (Jefe de Calidad) <span className="text-red-500">*</span></label>
                                    <SelectBuscable value={verificadorId} onChange={setVerificadorId} options={listaJefes.map((p: any) => ({ value: String(p.id), label: `${p.nombre} ${p.apellidos}` }))} placeholder="Escriba para buscar al Jefe de Calidad..." className="border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 w-full bg-white" />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs font-semibold text-gray-700">Fecha de verificación <span className="text-red-500">*</span></label>
                                    <CampoFecha value={fechaVerif} onChange={e => setFechaVerif(e.target.value)} className="border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 w-full" />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs font-semibold text-gray-700">Resultado</label>
                                    <select value={resultadoVerif} onChange={e => setResultadoVerif(e.target.value)} className="border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 w-full bg-white">
                                        <option value="EFICAZ">Eficaz — se cierra la NC</option>
                                        <option value="PARCIAL">Parcial — se requieren acciones adicionales</option>
                                        <option value="NO_EFICAZ">No eficaz — la NC continúa en proceso</option>
                                    </select>
                                </div>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-xs font-semibold text-gray-700">Observaciones</label>
                                <textarea value={observacionesVerif} onChange={e => setObservacionesVerif(e.target.value)} onInput={autoResize} rows={2} className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden" placeholder="Resultado de la verificación de las acciones implementadas..." />
                            </div>
                            <div className="flex justify-end">
                                <button type="button" onClick={handleVerificar} disabled={loading} className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-md shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50">
                                    <CheckCircle2 className="w-4 h-4" /> {loading ? 'Guardando...' : 'Registrar verificación'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};