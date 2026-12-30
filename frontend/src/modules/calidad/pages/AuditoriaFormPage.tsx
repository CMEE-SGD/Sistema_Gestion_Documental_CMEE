import { useState, useEffect, useRef, Fragment, type TextareaHTMLAttributes } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save, Upload, Plus, Trash2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import { decodeId } from '../../../shared/utils/ids';
import { MOTIVOS_AUDITORIA_ADICIONAL } from './auditorias';

import CampoFecha from '../../../shared/components/atoms/CampoFecha';
import { SelectBuscable } from '../../../shared/components/molecules/SelectBuscable';
import { ListaArchivosPlan, ListaPendientes, archivosDeAuditoria, MAX_ARCHIVOS, type ArchivoPlan } from '../components/ArchivosPlanAccion';
const AutoGrowTextarea = (props: TextareaHTMLAttributes<HTMLTextAreaElement>) => {
    const ref = useRef<HTMLTextAreaElement>(null);
    const autoGrow = () => {
        const el = ref.current;
        if (!el) return;
        const fila = el.closest('.cronograma-fila') as HTMLElement | null;
        if (fila) {
            const tas = Array.from(fila.querySelectorAll('textarea')) as HTMLTextAreaElement[];
            tas.forEach(ta => { ta.style.height = 'auto'; });
            const maxH = Math.max(...tas.map(ta => ta.scrollHeight), 1);
            tas.forEach(ta => { ta.style.height = `${maxH}px`; });
        } else {
            el.style.height = 'auto';
            el.style.height = `${el.scrollHeight}px`;
        }
    };
    useEffect(() => {
        autoGrow();
    });
    return <textarea ref={ref} onInput={autoGrow} {...props} />;
};

const SECCIONES_EQUIPO = [
    { value: 'AUDITOR_LIDER', label: 'Auditor líder' },
    { value: 'AUDITOR_CALIDAD', label: 'Auditor de gestión de la calidad' },
    { value: 'AUDITOR_TECNICO', label: 'Auditor Técnico' },
    { value: 'AUDITOR_ENTRENAMIENTO', label: 'Auditor en entrenamiento' },
    { value: 'OBSERVADOR', label: 'Observador' },
];

const GRUPOS_EQUIPO = [
    {
        key: 'INICIAL',
        label: null,
        secciones: ['AUDITOR_LIDER', 'AUDITOR_CALIDAD'],
        add: [],
    },
    { key: 'AUDITOR_TECNICO', label: 'Auditor Técnico', secciones: ['AUDITOR_TECNICO'], add: [{ seccion: 'AUDITOR_TECNICO', label: 'Agregar', designacion: 'AT' }] },
    { key: 'AUDITOR_ENTRENAMIENTO', label: 'Auditor en entrenamiento', secciones: ['AUDITOR_ENTRENAMIENTO'], add: [{ seccion: 'AUDITOR_ENTRENAMIENTO', label: 'Agregar', designacion: 'AE' }] },
    { key: 'OBSERVADOR', label: 'Observadores', secciones: ['OBSERVADOR'], add: [{ seccion: 'OBSERVADOR', label: 'Agregar', designacion: 'OBS' }] },
];

const FIJAS_EQUIPO = [
    { seccion: 'AUDITOR_LIDER', funcion: 'Auditor líder', nombre: '', designacion: 'AL' },
    { seccion: 'AUDITOR_CALIDAD', funcion: 'Auditor de gestión de la calidad', nombre: '', designacion: 'AG' },
];

const asegurarFilasFijas = (lista: any[]) => {
    const copia = Array.isArray(lista) ? lista.map((m: any) => ({ ...m })) : [];
    for (const fija of FIJAS_EQUIPO) {
        const existente = copia.find((m: any) => m.seccion === fija.seccion);
        if (existente) {
            existente.funcion = fija.funcion;
            existente.designacion = fija.designacion;
        } else {
            copia.push({ ...fija });
        }
    }
    return copia;
};

const inputCls = 'border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 w-full';
const textareaCls = 'border border-gray-300 rounded-md px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden w-full';
const seccionCls = 'bg-[#88bddf] text-white px-3 py-2 text-sm font-semibold rounded-t';

const parseJson = (valor: any, fallback: any) => {
    if (valor == null || valor === '') return fallback;
    if (typeof valor === 'string') {
        try { return JSON.parse(valor); } catch { return fallback; }
    }
    return Array.isArray(valor) ? valor : fallback;
};

const normalizarCronograma = (lista: any[]) => {
    if (!Array.isArray(lista) || lista.length === 0) {
        return [{ fecha: '', actividades: [{ hora: '', actividad: '', evaluador: '', referencia: '' }] }];
    }
    if (lista[0] && Array.isArray(lista[0].actividades)) {
        return lista.map((g: any) => ({
            fecha: g.fecha || '',
            actividades: Array.isArray(g.actividades) ? g.actividades.map((a: any) => ({ hora: a.hora || '', actividad: a.actividad || '', evaluador: a.evaluador || '', referencia: a.referencia || '' })) : [],
        }));
    }
    const grupos: any[] = [];
    for (const row of lista) {
        const actividad = { hora: row.hora || '', actividad: row.actividad || '', evaluador: row.evaluador || '', referencia: row.referencia || '' };
        const ultimo = grupos[grupos.length - 1];
        if (ultimo && ultimo.fecha === (row.fecha || '')) {
            ultimo.actividades.push(actividad);
        } else {
            grupos.push({ fecha: row.fecha || '', actividades: [actividad] });
        }
    }
    return grupos;
};

const renumerarTestificaciones = (lista: any[]) => lista.map((t, idx) => ({ ...t, test: (idx + 1).toString() }));

const normalizarEquipoEvaluador = (lista: any[]) => {
    if (!Array.isArray(lista) || lista.length === 0) return [{ modalidad: 'IN_SITU', rol: 'Auditor Líder', nombre: '', telefono: '', email: '', entidad: '', alcance: '' }];
    return lista.map((m: any) => ({
        modalidad: m?.modalidad || 'IN_SITU',
        rol: m?.rol || m?.funcion || '',
        nombre: m?.nombre || '',
        telefono: m?.telefono || '',
        email: m?.email || '',
        entidad: m?.entidad || '',
        alcance: m?.alcance || '',
    }));
};

const ROLES_EVALUADOR = [
    'Auditor Líder',
    'Auditor de gestión de la calidad',
    'Auditor Técnico',
    'Auditor en entrenamiento',
    'Observador',
];

const ACTIVIDADES_EVALUACION = [
    { grupo: 'Evaluación', opciones: [{ key: 'EVAL_REMOTA', label: 'Remota' }, { key: 'EVAL_IN_SITU', label: 'In Situ' }, { key: 'EVAL_PRESENCIAL', label: 'Presencial' }, { key: 'EVAL_PARCIAL_REMOTA', label: 'Parcialmente remota' }] },
    { grupo: 'Testificación', opciones: [{ key: 'TEST_PRESENCIAL', label: 'Presencial' }, { key: 'TEST_REMOTA', label: 'Remota' }] },
];

const TIPOS_EVALUACION = [
    { key: 'EVAL_INICIAL', label: 'Eval. Inicial' },
    { key: 'VIGILANCIA', label: 'Vigilancia N°' },
    { key: 'REEVALUACION', label: 'Re-evaluación' },
    { key: 'AMPLIACION', label: 'Ampliación alcance' },
    { key: 'OTRO', label: 'Otro' },
    { key: 'PRE_EVALUACION', label: 'Pre-evaluación' },
    { key: 'EXTRAORDINARIA', label: 'Extraordinaria' },
    { key: 'SEGUIMIENTO', label: 'Seguimiento' },
];

const MODALIDADES_EQUIPO = [
    { value: 'IN_SITU', label: 'In Situ' },
    { value: 'REMOTO', label: 'Remoto' },
];

export const AuditoriaFormPage = () => {
    const { id: rawId } = useParams<{id: string}>();
    const id = rawId ? decodeId(rawId) : undefined;
    const navigate = useNavigate();
    const { alert, pedirMotivo } = useAlert();
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    const [personas, setPersonas] = useState<any[]>([]);
    const [laboratorios, setLaboratorios] = useState<any[]>([]);
    // Planificación: archivos ya guardados que se conservan y los nuevos.
    const [archivosActuales, setArchivosActuales] = useState<ArchivoPlan[]>([]);
    const [archivosNuevos, setArchivosNuevos] = useState<File[]>([]);

    const [formData, setFormData] = useState({
        codigo: '',
        tipo: 'INTERNA',
        estado: 'PLANIFICADA',
        fecha_inicio: '',
        fecha_fin: '',
        descripcion: '',
        objeto: '',
        alcance: '',
        responsable_id: '',
        responsable_nombre: '',
        responsable_auditoria: '',
        adicional: false,
        motivo_adicional: '',
        detalle_adicional: '',
        observaciones: '',
        nombre_oec: '',
        expediente_nro: '',
        tipo_oec: '',
        email_oec: '',
        ciudad_pais: '',
        telefono_oec: '',
        direccion_oficina: '',
        localizaciones_criticas: '',
        persona_contacto: '',
        norma_acreditacion: '',
        actividades_evaluacion: '',
        tipo_evaluacion: '',
        fecha_evaluacion_anterior: '',
        fecha_testificacion: '',
        localizaciones_evaluacion: '',
        idioma_evaluacion: '',
        fecha_elaboracion: '',
        elaborado_por: '',
    });

    const [actividadesSeleccion, setActividadesSeleccion] = useState<string[]>([]);
    const [tiposSeleccion, setTiposSeleccion] = useState<string[]>([]);
    const [vigilanciaNro, setVigilanciaNro] = useState('');
    const [documentosReferenciaTexto, setDocumentosReferenciaTexto] = useState('');
    const [equipoAuditor, setEquipoAuditor] = useState<{ seccion: string; funcion: string; nombre: string; designacion: string }[]>(FIJAS_EQUIPO.map(f => ({ ...f })));
    const [equipoEvaluador, setEquipoEvaluador] = useState<{ modalidad: string; rol: string; nombre: string; telefono: string; email: string; entidad: string; alcance: string }[]>([
        { modalidad: 'IN_SITU', rol: 'Auditor Líder', nombre: '', telefono: '', email: '', entidad: '', alcance: '' },
    ]);
    const [cronograma, setCronograma] = useState<{ fecha: string; actividades: { hora: string; actividad: string; evaluador: string; referencia: string }[] }[]>([
        { fecha: '', actividades: [{ hora: '', actividad: '', evaluador: '', referencia: '' }] },
    ]);
    const [testificaciones, setTestificaciones] = useState<{ test: string; metodo_ensayo: string; metodo_magnitud: string; muestra: string; evaluador: string }[]>([]);

    const esExterna = formData.tipo === 'EXTERNA';
const motivoAdicionalActual = MOTIVOS_AUDITORIA_ADICIONAL.find(m => m.value === formData.motivo_adicional);

    useEffect(() => {
        const cargar = async () => {
            try {
                const resPersonas = await api.get('/personas/selector');
                setPersonas(resPersonas.data);
                try {
                    const resLabs = await api.get('/laboratorios');
                    setLaboratorios(resLabs.data);
                } catch {
                    setLaboratorios([]);
                }
                if (id) {
                    const res = await api.get(`/calidad/auditorias/${id}`);
                    const a = res.data;
                    setFormData({
                        codigo: a.codigo,
                        tipo: a.tipo,
                        estado: a.estado,
                        fecha_inicio: a.fecha_inicio ? a.fecha_inicio.split('T')[0] : '',
                        fecha_fin: a.fecha_fin ? a.fecha_fin.split('T')[0] : '',
                        descripcion: a.descripcion || '',
                        objeto: a.objeto || '',
                        alcance: a.alcance || '',
                        responsable_id: a.responsable_id?.toString() || '',
                        responsable_nombre: a.responsable ? `${a.responsable.nombre} ${a.responsable.apellidos}`.trim() : (a.responsable_nombre || ''),
                        responsable_auditoria: a.responsable_auditoria || '',
                        adicional: a.adicional === true,
                        motivo_adicional: a.motivo_adicional || '',
                        detalle_adicional: a.detalle_adicional || '',
                        observaciones: a.observaciones || '',
                        nombre_oec: a.nombre_oec || '',
                        expediente_nro: a.expediente_nro || '',
                        tipo_oec: a.tipo_oec || '',
                        email_oec: a.email_oec || '',
                        ciudad_pais: a.ciudad_pais || '',
                        telefono_oec: a.telefono_oec || '',
                        direccion_oficina: a.direccion_oficina || '',
                        localizaciones_criticas: a.localizaciones_criticas || '',
                        persona_contacto: a.persona_contacto || '',
                        norma_acreditacion: a.norma_acreditacion || '',
                        actividades_evaluacion: a.actividades_evaluacion || '',
                        tipo_evaluacion: a.tipo_evaluacion || '',
                        fecha_evaluacion_anterior: a.fecha_evaluacion_anterior || '',
                        fecha_testificacion: a.fecha_testificacion || '',
                        localizaciones_evaluacion: a.localizaciones_evaluacion || '',
                        idioma_evaluacion: a.idioma_evaluacion || '',
                        fecha_elaboracion: a.fecha_elaboracion ? a.fecha_elaboracion.split('T')[0] : '',
                        elaborado_por: a.elaborado_por || '',
                    });
                    const docs = parseJson(a.documentos_referencia, []);
                    setDocumentosReferenciaTexto(docs.join('\n'));
                    setEquipoAuditor(asegurarFilasFijas(parseJson(a.equipo_auditor, [])));
                    setEquipoEvaluador(normalizarEquipoEvaluador(parseJson(a.equipo_auditor, [])));
                    setCronograma(normalizarCronograma(parseJson(a.cronograma, [])));
                    setTestificaciones(renumerarTestificaciones(parseJson(a.testificaciones, [])));
                    setArchivosActuales(archivosDeAuditoria(a));
                    const tipos = Array.isArray(a.tipo_evaluacion) ? a.tipo_evaluacion : [];
                    const tieneVigilancia = tipos.some((t: any) => String(t).startsWith('Vigilancia N°'));
                    setTiposSeleccion([
                        ...tipos.filter((t: any) => !String(t).startsWith('Vigilancia N°')).map(String),
                        ...(tieneVigilancia ? ['Vigilancia N°'] : []),
                    ]);
                    setVigilanciaNro((tipos.find((t: any) => String(t).startsWith('Vigilancia N°')) || '').toString().replace('Vigilancia N°', '').trim());
                    setActividadesSeleccion((a.actividades_evaluacion || '').split(',').map((s: string) => s.trim()).filter(Boolean));
                }
            } catch (error) {
                console.error('Error cargando datos', error);
            }
        };
        cargar();
    }, [id]);

    const handleChange = (e: any) => {
        const { name, value } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: value,
            // Las auditorías adicionales son internas: al pasar a EXTERNA se
            // limpia el bloque para no mandar un motivo que el backend rechaza.
            ...(name === 'tipo' && value === 'EXTERNA'
                ? { adicional: false, motivo_adicional: '', detalle_adicional: '' }
                : {}),
        }));
    };

    const handleAdicionalChange = (e: any) => {
        const marcado = e.target.checked;
        setFormData(prev => ({
            ...prev,
            adicional: marcado,
            motivo_adicional: marcado ? prev.motivo_adicional : '',
            detalle_adicional: marcado ? prev.detalle_adicional : '',
        }));
    };

    const nombreCompleto = (p: any) => `${p?.nombre || ''} ${p?.apellidos || ''}`.trim();

    // El responsable puede ser una persona del sistema (se guarda su id y su
    // puesto) o alguien externo (solo el nombre y la designación escritos).
    const handleResponsableChange = (nombre: string) => {
        const persona = nombre.trim() ? personas.find(p => nombreCompleto(p) === nombre.trim()) : null;
        const puestos = persona?.puestos?.filter((p: any) => p.activo)?.map((p: any) => p.puesto?.nombre).filter(Boolean) || [];
        setFormData(prev => ({
            ...prev,
            responsable_nombre: nombre,
            responsable_id: persona ? String(persona.id) : '',
            // Si antes había una persona del sistema, su puesto ya no aplica.
            responsable_auditoria: persona ? puestos.join(', ') : prev.responsable_id ? '' : prev.responsable_auditoria,
        }));
    };

    const opcionesPersonas = (lista: any[]) => lista.map(p => ({ value: nombreCompleto(p), label: nombreCompleto(p) }));
    const sinEspacios = (lista: any[]) => lista.map(m => ({ ...m, nombre: (m.nombre || '').trim() }));
    const personasCandidatas = personas.filter(p => p.id !== Number(formData.responsable_id));

    // Excluye de cada lista a las personas ya elegidas en OTRA función del equipo
    // (la elegida en la fila actual se mantiene para no dejar el select vacío).
    const personasDisponiblesPara = (nombreActual: string, lista: any[] = equipoAuditor) => {
        const actual = nombreActual?.trim() || '';
        const usados = new Set(
            lista
                .filter(x => x.nombre && x.nombre.trim() !== actual)
                .map(x => x.nombre.trim()),
        );
        return personasCandidatas.filter(p => !usados.has(nombreCompleto(p)));
    };

    const conflictosIndependencia = (esExterna ? equipoEvaluador : equipoAuditor)
        .map((m: any) => {
            const persona = m.nombre ? personas.find(p => nombreCompleto(p) === m.nombre) : null;
            if (!persona) return null;
            if (persona.id === Number(formData.responsable_id)) {
                return `${m.nombre} es el responsable del área auditada y no puede formar parte del equipo auditor.`;
            }
            const lab = laboratorios.find(l => l.nombre === m.funcion);
            if (lab?.responsable && nombreCompleto(lab.responsable) === m.nombre) {
                return `${m.nombre} es responsable del laboratorio "${m.funcion}" y no puede auditarlo.`;
            }
            return null;
        })
        .filter(Boolean) as string[];

    const totalArchivos = archivosActuales.length + archivosNuevos.length;
    const agregarArchivos = async (lista: FileList | null) => {
        const elegidos = Array.from(lista || []);
        if (totalArchivos + elegidos.length > MAX_ARCHIVOS) {
            await alert({ message: `La planificación admite hasta ${MAX_ARCHIVOS} archivos.` });
            return;
        }
        setArchivosNuevos([...archivosNuevos, ...elegidos]);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (formData.adicional && !formData.motivo_adicional) {
            await alert({ message: 'Indique el motivo de la auditoría adicional: es obligatorio para justificar por qué se complementa el programa.' });
            return;
        }
        setLoading(true);
        try {
            const fd = new FormData();
            fd.append('codigo', formData.codigo.trim());
            fd.append('tipo', formData.tipo);
            // El estado NO se envía: la auditoría nace en PLANIFICADA y los
            // cambios posteriores pasan por la máquina de estados del backend.
            fd.append('fecha_inicio', formData.fecha_inicio);
            if (formData.fecha_fin) fd.append('fecha_fin', formData.fecha_fin);
            fd.append('documentos_referencia', JSON.stringify(documentosReferenciaTexto.split('\n').map(s => s.trim()).filter(Boolean)));
            fd.append('cronograma', JSON.stringify(cronograma));
            fd.append('testificaciones', JSON.stringify(testificaciones));
            if (formData.observaciones) fd.append('observaciones', formData.observaciones);
            if (esExterna) {
                const tiposFinal = [...tiposSeleccion];
                const vi = tiposFinal.findIndex(t => String(t).startsWith('Vigilancia N°'));
                if (vi >= 0) {
                    if (vigilanciaNro.trim()) tiposFinal[vi] = `Vigilancia N° ${vigilanciaNro.trim()}`;
                    else tiposFinal.splice(vi, 1);
                }
                fd.append('tipo_evaluacion', JSON.stringify(tiposFinal));
                fd.append('actividades_evaluacion', actividadesSeleccion.join(', '));
                if (formData.alcance) fd.append('alcance', formData.alcance);
                fd.append('nombre_oec', formData.nombre_oec);
                fd.append('expediente_nro', formData.expediente_nro);
                fd.append('tipo_oec', formData.tipo_oec);
                fd.append('email_oec', formData.email_oec);
                fd.append('ciudad_pais', formData.ciudad_pais);
                fd.append('telefono_oec', formData.telefono_oec);
                fd.append('direccion_oficina', formData.direccion_oficina);
                fd.append('localizaciones_criticas', formData.localizaciones_criticas);
                fd.append('persona_contacto', formData.persona_contacto);
                fd.append('norma_acreditacion', formData.norma_acreditacion);
                fd.append('fecha_evaluacion_anterior', formData.fecha_evaluacion_anterior);
                fd.append('fecha_testificacion', formData.fecha_testificacion);
                fd.append('localizaciones_evaluacion', formData.localizaciones_evaluacion);
                fd.append('idioma_evaluacion', formData.idioma_evaluacion);
                if (formData.fecha_elaboracion) fd.append('fecha_elaboracion', formData.fecha_elaboracion);
                fd.append('elaborado_por', formData.elaborado_por.trim());
                fd.append('equipo_auditor', JSON.stringify(sinEspacios(equipoEvaluador)));
            } else {
                if (formData.descripcion) fd.append('descripcion', formData.descripcion);
                if (formData.objeto) fd.append('objeto', formData.objeto);
                if (formData.alcance) fd.append('alcance', formData.alcance);
                // Vacíos incluidos: al cambiar entre persona del sistema y externa
                // hay que limpiar el dato anterior.
                fd.append('responsable_id', formData.responsable_id);
                fd.append('responsable_nombre', formData.responsable_id ? '' : formData.responsable_nombre.trim());
                fd.append('responsable_auditoria', formData.responsable_auditoria);
                fd.append('equipo_auditor', JSON.stringify(sinEspacios(equipoAuditor)));
                // Auditoría adicional (MC22 22.5.2): solo internas. El motivo es
                // obligatorio y lo valida también el backend.
                fd.append('adicional', formData.adicional ? 'true' : 'false');
                if (formData.adicional && formData.motivo_adicional) fd.append('motivo_adicional', formData.motivo_adicional);
                if (formData.adicional && formData.detalle_adicional) fd.append('detalle_adicional', formData.detalle_adicional);
            }
            if (id) fd.append('archivos_conservados', JSON.stringify(archivosActuales.map(a => a.archivo)));
            archivosNuevos.forEach(f => fd.append('archivo_planificacion', f));

            const config = { headers: { 'Content-Type': 'multipart/form-data' } };
            if (id) {
                // Solo al EDITAR una auditoría existente; si cancela, el
                // `finally` vuelve a habilitar el formulario.
                const motivo = await pedirMotivo({ title: 'Guardar cambios', message: 'Va a modificar esta auditoría.', confirmLabel: 'Guardar' });
                if (!motivo) return;
                await api.patch(`/calidad/auditorias/${id}`, fd, { ...config, motivo });
                toast({ message: 'Auditoría actualizada correctamente.' });
            } else {
                await api.post('/calidad/auditorias', fd, config);
                toast({ message: 'Auditoría creada correctamente.' });
            }
            navigate('/calidad/auditorias');
        } catch (error: any) {
            const msg = error.response?.data?.message || 'Error al guardar la auditoría';
            await alert({ message: msg });
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="p-6 max-w-5xl mx-auto">
            <div className="mb-6">
                <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-800 transition-colors mb-2">
                    <ArrowLeft className="w-4 h-4" /> Volver
                </button>
                <h1 className="text-2xl font-bold text-gray-800">{esExterna ? (id ? 'Editar Evaluación Externa' : 'Plan de Evaluación Externa') : (id ? 'Editar Programa de Auditoría' : 'Programa de Auditoría')}</h1>
                <p className="text-sm text-gray-500">{esExterna ? 'Formulario de evaluación de Organismo de Evaluación de la Conformidad (OEC) — SAE' : (id ? 'Modifique los datos del programa de auditoría' : 'Registre un nuevo programa de auditoría')}</p>
            </div>

            <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 flex flex-col gap-6">
                {/* Cabecera */}
                <div>
                    <div className={seccionCls}>{esExterna ? 'RESUMEN GENERAL' : 'DATOS GENERALES'}</div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border border-t-0 border-gray-300 rounded-b p-4">
                        <div className="flex flex-col gap-1.5">
                            <label className="text-sm font-medium text-gray-700">Código *</label>
                            <input type="text" name="codigo" value={formData.codigo} onChange={handleChange} maxLength={50} required className={inputCls} placeholder="Ej.: 26 000001" />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <label className="text-sm font-medium text-gray-700">Tipo</label>
                            <select name="tipo" value={formData.tipo} onChange={handleChange} className={`${inputCls} bg-white`}>
                                <option value="INTERNA">Interna</option>
                                <option value="EXTERNA">Externa</option>
                            </select>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <label className="text-sm font-medium text-gray-700">Estado</label>
                            <input
                                type="text"
                                readOnly
                                value={id ? (formData.estado || 'PLANIFICADA') : 'PLANIFICADA'}
                                className={`${inputCls} bg-gray-100 text-gray-700 cursor-not-allowed`}
                                title="El estado se cambia desde el detalle de la auditoría, para que quede registrado en la trazabilidad"
                            />
                            <p className="text-xs text-gray-500">Se modifica desde el detalle de la auditoría.</p>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <label className="text-sm font-medium text-gray-700">Fecha de inicio <span className="text-red-500">*</span></label>
                            <CampoFecha name="fecha_inicio" required value={formData.fecha_inicio} onChange={handleChange} className={inputCls} />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <label className="text-sm font-medium text-gray-700">Fecha de fin</label>
                            <CampoFecha name="fecha_fin" value={formData.fecha_fin} onChange={handleChange} className={inputCls} />
                        </div>
                    </div>
                </div>

                {/* Resumen general — Auditoría externa (SAE) */}
                {esExterna && (
                    <div>
                        <div className={seccionCls}>1. RESUMEN GENERAL</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border border-t-0 border-gray-300 rounded-b p-4">
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Nombre del OEC</label>
                                <AutoGrowTextarea name="nombre_oec" value={formData.nombre_oec} onChange={handleChange} rows={2} className={textareaCls} placeholder="Ej: Laboratorio de Ensayos y Calibraciones (LABCAL)" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Expediente N°</label>
                                <input type="text" name="expediente_nro" value={formData.expediente_nro} onChange={handleChange} className={inputCls} placeholder="Ej: OAE LC-08-004" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Tipo de OEC</label>
                                <input type="text" name="tipo_oec" value={formData.tipo_oec} onChange={handleChange} className={inputCls} placeholder="Ej: Laboratorio de Calibración" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">E-mail</label>
                                <input type="text" name="email_oec" value={formData.email_oec} onChange={handleChange} className={inputCls} placeholder="Ej: cmte_cmee@crmee.mil.ec" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Ciudad, País</label>
                                <input type="text" name="ciudad_pais" value={formData.ciudad_pais} onChange={handleChange} className={inputCls} placeholder="Ej: Quito, Ecuador" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Teléfono</label>
                                <input type="text" name="telefono_oec" value={formData.telefono_oec} onChange={handleChange} className={inputCls} placeholder="Ej: 2414432; 2411850; EXT 105/102" />
                            </div>
                            <div className="flex flex-col gap-1.5 md:col-span-2">
                                <label className="text-sm font-medium text-gray-700">Persona de contacto</label>
                                <input type="text" name="persona_contacto" value={formData.persona_contacto} onChange={handleChange} className={inputCls} placeholder="Ej: May. Garzón Muñoz Marcelo Javier" />
                            </div>
                            <div className="flex flex-col gap-1.5 md:col-span-2">
                                <label className="text-sm font-medium text-gray-700">Dirección Oficina Principal</label>
                                <AutoGrowTextarea name="direccion_oficina" value={formData.direccion_oficina} onChange={handleChange} rows={2} className={textareaCls} placeholder="Ej: Av. Los Pinos N7-105 y Av. 6 de Diciembre / Urb. Kennedy - FUERTE MILITAR RUMIÑAHUI" />
                            </div>
                            <div className="flex flex-col gap-1.5 md:col-span-2">
                                <label className="text-sm font-medium text-gray-700">País, ciudad, dirección localizaciones críticas / Unidades técnicas / Sucursales</label>
                                <AutoGrowTextarea name="localizaciones_criticas" value={formData.localizaciones_criticas} onChange={handleChange} rows={2} className={textareaCls} placeholder="Ej: N/A" />
                            </div>
                        </div>
                    </div>
                )}

                {/* Alcance de Evaluación — Auditoría externa (SAE) */}
                {esExterna && (
                    <div>
                        <div className={seccionCls}>ALCANCE DE EVALUACIÓN</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border border-t-0 border-gray-300 rounded-b p-4">
                            <div className="flex flex-col gap-1.5 md:col-span-2">
                                <label className="text-sm font-medium text-gray-700">Alcance de Evaluación</label>
                                <AutoGrowTextarea name="alcance" value={formData.alcance} onChange={handleChange} rows={3} className={textareaCls} placeholder="Alcance de la evaluación descrito en la norma de acreditación..." />
                            </div>
                            <div className="flex flex-col gap-1.5 md:col-span-2">
                                <label className="text-sm font-medium text-gray-700">Norma de Acreditación</label>
                                <AutoGrowTextarea name="norma_acreditacion" value={formData.norma_acreditacion} onChange={handleChange} rows={2} className={textareaCls} placeholder="Ej: NTE INEN-ISO/IEC 17025:2018 Requisitos generales para la competencia de los laboratorios..." />
                            </div>
                            <div className="flex flex-col gap-1.5 md:col-span-2">
                                <label className="text-sm font-medium text-gray-700">Actividades de Evaluación</label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-gray-300 rounded-md px-3 py-2.5 bg-gray-50">
                                    {ACTIVIDADES_EVALUACION.map(act => (
                                        <div key={act.grupo} className="flex flex-col gap-1.5">
                                            <span className="text-sm font-semibold text-gray-700">{act.grupo}:</span>
                                            <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                                                {act.opciones.map(op => (
                                                    <label key={op.key} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                                                        <input type="checkbox" checked={actividadesSeleccion.includes(`${act.grupo}: ${op.label}`)} onChange={e => {
                                                            setActividadesSeleccion(prev => e.target.checked ? [...prev, `${act.grupo}: ${op.label}`] : prev.filter(x => x !== `${act.grupo}: ${op.label}`));
                                                        }} className="w-4 h-4 accent-blue-600" />
                                                        {op.label}
                                                    </label>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <div className="flex flex-col gap-1.5 md:col-span-2">
                                <label className="text-sm font-medium text-gray-700">Tipo de Evaluación</label>
                                <div className="flex flex-wrap gap-x-5 gap-y-2 border border-gray-300 rounded-md px-3 py-2.5 bg-gray-50">
                                    {TIPOS_EVALUACION.map(tip => (
                                        <label key={tip.key} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                                            <input type="checkbox" checked={tiposSeleccion.includes(tip.label)} onChange={e => {
                                                setTiposSeleccion(prev => e.target.checked ? [...prev, tip.label] : prev.filter(x => x !== tip.label));
                                            }} className="w-4 h-4 accent-blue-600" />
                                            {tip.label === 'Vigilancia N°' ? (
                                                <span className="flex items-center gap-1.5">
                                                    Vigilancia N°
                                                    <input type="text" value={vigilanciaNro} onChange={e => setVigilanciaNro(e.target.value.replace(/[^0-9]/g, ''))} className="w-12 border border-gray-300 rounded-md px-2 py-0.5 text-sm outline-none focus:ring-2 focus:ring-blue-500" placeholder="N°" />
                                                </span>
                                            ) : tip.label}
                                        </label>
                                    ))}
                                </div>
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Fecha de evaluación anterior</label>
                                <input type="text" name="fecha_evaluacion_anterior" value={formData.fecha_evaluacion_anterior} onChange={handleChange} className={inputCls} placeholder="Ej: 2021-07-22 y 23" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Fecha de testificación</label>
                                <input type="text" name="fecha_testificacion" value={formData.fecha_testificacion} onChange={handleChange} className={inputCls} placeholder="Ej: N/A" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Localizaciones, unidades técnicas o sucursales</label>
                                <AutoGrowTextarea name="localizaciones_evaluacion" value={formData.localizaciones_evaluacion} onChange={handleChange} rows={2} className={textareaCls} placeholder="Ej: OFICINA MATRIZ - REMOTO" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Idioma de Evaluación</label>
                                <input type="text" name="idioma_evaluacion" value={formData.idioma_evaluacion} onChange={handleChange} className={inputCls} placeholder="Ej: ESPAÑOL" />
                            </div>
                        </div>
                    </div>
                )}

                {/* Descripción */}
                {!esExterna && (
                <div>
                    <div className={seccionCls}>DESCRIPCIÓN</div>
                    <div className="border border-t-0 border-gray-300 rounded-b p-4">
                        <AutoGrowTextarea name="descripcion" value={formData.descripcion} onChange={handleChange} rows={2} className={textareaCls} placeholder="Ej: Auditoría Interna 2025" />
                    </div>
                </div>
                )}

                {/* Objeto */}
                {!esExterna && (
                <div>
                    <div className={seccionCls}>OBJETO</div>
                    <div className="border border-t-0 border-gray-300 rounded-b p-4">
                        <AutoGrowTextarea name="objeto" value={formData.objeto} onChange={handleChange} rows={3} className={textareaCls} placeholder="Determinar si la gestión y las actividades del CMEE están conformes con los requisitos de la Norma NTE INEN ISO-IEC 17025..." />
                    </div>
                </div>
                )}

                {/* Alcance */}
                {!esExterna && (
                <div>
                    <div className={seccionCls}>ALCANCE</div>
                    <div className="border border-t-0 border-gray-300 rounded-b p-4">
                        <AutoGrowTextarea name="alcance" value={formData.alcance} onChange={handleChange} rows={3} className={textareaCls} placeholder="Aplica al sistema de gestión del Dpto. de Calidad y Dpto. Técnico del CMEE..." />
                    </div>
                </div>
                )}

                {/* Auditoría adicional (MC22 22.5.2) */}
                {!esExterna && (
                <div>
                    <div className={seccionCls}>AUDITORÍA ADICIONAL</div>
                    <div className="border border-t-0 border-gray-300 rounded-b p-4 flex flex-col gap-4">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                            <input type="checkbox" checked={formData.adicional} onChange={handleAdicionalChange} className="mt-1 w-4 h-4 accent-blue-600" />
                            <span className="text-sm text-gray-700">
                                Esta auditoría complementa las auditorías programadas del área técnica.
                                <span className="block text-xs text-gray-500 mt-0.5">
                                    Procede cuando se introducen cambios significativos en el Sistema de Gestión de la Calidad,
                                    cuando existe sospecha o certeza de que no se cumplen los requisitos de calidad, o cuando la
                                    implantación de una acción correctiva puede no ser eficaz.
                                </span>
                            </span>
                        </label>
                        {formData.adicional && (
                            <>
                                <div className="flex flex-col gap-1.5">
                                    <label className="text-sm font-medium text-gray-700">Motivo <span className="text-red-500">*</span></label>
                                    <select name="motivo_adicional" value={formData.motivo_adicional} onChange={handleChange} className={`${inputCls} bg-white`}>
                                        <option value="">Seleccione el motivo...</option>
                                        {MOTIVOS_AUDITORIA_ADICIONAL.map(m => (
                                            <option key={m.value} value={m.value}>{m.label}</option>
                                        ))}
                                    </select>
                                    {motivoAdicionalActual && (
                                        <p className="text-xs text-gray-500">{motivoAdicionalActual.descripcion}</p>
                                    )}
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <label className="text-sm font-medium text-gray-700">Justificación</label>
                                    <AutoGrowTextarea name="detalle_adicional" value={formData.detalle_adicional} onChange={handleChange} rows={3} className={textareaCls} placeholder="Ej: Se modificó el procedimiento de verificación de equipos; se audita el laboratorio de calibración para evaluar el impacto del cambio." />
                                </div>
                            </>
                        )}
                    </div>
                </div>
                )}

                {/* Documentos de Referencia */}
                <div>
                    <div className={seccionCls}>{esExterna ? '2. DOCUMENTOS DE REFERENCIA' : 'DOCUMENTOS DE REFERENCIA'}</div>
                    <div className="border border-t-0 border-gray-300 rounded-b p-4">
                        <AutoGrowTextarea value={documentosReferenciaTexto} onChange={e => setDocumentosReferenciaTexto(e.target.value)} rows={6} className={textareaCls} placeholder="Manual de calidad&#10;Norma NTE INEN ISO/IEC 17025...&#10;(un documento por línea)" />
                    </div>
                </div>

                {/* Responsable de Auditoría */}
                {!esExterna && (
                <div>
                    <div className={seccionCls}>RESPONSABLE DE AUDITORÍA</div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border border-t-0 border-gray-300 rounded-b p-4">
                        <div className="flex flex-col gap-1.5">
                            <label className="text-sm font-medium text-gray-700">Responsable <span className="text-red-500">*</span></label>
                            <SelectBuscable
                                required
                                permitirTextoLibre
                                value={formData.responsable_nombre}
                                onChange={handleResponsableChange}
                                options={opcionesPersonas(personas)}
                                placeholder="Busque o escriba el nombre..."
                                className={`${inputCls} bg-white`}
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <label className="text-sm font-medium text-gray-700">Designación del responsable</label>
                            <input type="text" name="responsable_auditoria" readOnly={!!formData.responsable_id} onChange={handleChange} value={formData.responsable_auditoria} className={`${inputCls} ${formData.responsable_id ? 'bg-gray-100 text-gray-700 cursor-not-allowed' : ''}`} placeholder="Puesto de la persona (escríbalo si es externa)" />
                        </div>
                    </div>
                </div>
                )}

                {/* Equipo Evaluador — Auditoría externa (SAE) */}
                {esExterna && (
                <div>
                    <div className={seccionCls}>3. EQUIPO AUDITOR</div>
                    {conflictosIndependencia.length > 0 && (
                        <div className="border border-t-0 border-red-300 bg-red-50 text-red-700 text-sm px-3 py-2 flex flex-col gap-1">
                            {conflictosIndependencia.map((c, i) => <span key={i}>• {c}</span>)}
                        </div>
                    )}
                    <div className="border border-t-0 border-gray-300 rounded-b overflow-hidden">
                        <div className="hidden md:grid grid-cols-12 bg-gray-100 border-b border-gray-300 text-xs font-bold text-gray-700">
                            <div className="col-span-2 px-3 py-2">Función / Rol</div>
                            <div className="col-span-2 px-3 py-2">Nombre</div>
                            <div className="col-span-1 px-3 py-2">Teléfono</div>
                            <div className="col-span-2 px-3 py-2">E-mail</div>
                            <div className="col-span-1 px-3 py-2">Entidad</div>
                            <div className="col-span-2 px-3 py-2">Alcance / Campo</div>
                            <div className="col-span-2 px-3 py-2 text-center"></div>
                        </div>
                        {MODALIDADES_EQUIPO.map(mod => {
                            const filas = equipoEvaluador.filter(m => m.modalidad === mod.value);
                            return (
                                <Fragment key={mod.value}>
                                    <div className="grid grid-cols-12 bg-gray-100 border-y border-gray-300 text-xs font-bold text-gray-700 px-3 py-2">
                                        <div className="col-span-8 flex items-center">{mod.label.toUpperCase()}</div>
                                        <div className="col-span-4 text-right">
                                            <button type="button" onClick={() => setEquipoEvaluador([...equipoEvaluador, { modalidad: mod.value, rol: '', nombre: '', telefono: '', email: '', entidad: '', alcance: '' }])} className="text-xs text-blue-600 hover:text-blue-800 font-medium">
                                                <Plus className="w-3 h-3 inline mr-1" />Agregar auditor {mod.label}
                                            </button>
                                        </div>
                                    </div>
                                    {filas.length === 0 && (
                                        <div className="px-3 py-2 text-sm text-gray-400 border-b border-gray-200">Sin auditor {mod.label.toLowerCase()}</div>
                                    )}
                                    {filas.map(m => {
                                        const idx = equipoEvaluador.findIndex(x => x === m);
                                        return (
                                            <div key={idx} className="grid grid-cols-1 md:grid-cols-12 border-b border-gray-200 last:border-b-0 gap-2 p-2 md:gap-0 md:p-0">
                                                <div className="col-span-2 p-1">
                                                    <input
                                                        list="roles-evaluador"
                                                        value={m.rol}
                                                        onChange={e => {
                                                            const copy = [...equipoEvaluador];
                                                            copy[idx].rol = e.target.value;
                                                            setEquipoEvaluador(copy);
                                                        }}
                                                        className={inputCls}
                                                        placeholder="Rol"
                                                    />
                                                    <datalist id="roles-evaluador">
                                                        {ROLES_EVALUADOR.map(r => <option key={r} value={r} />)}
                                                    </datalist>
                                                </div>
                                                <div className="col-span-2 p-1">
                                                    <SelectBuscable
                                                        permitirTextoLibre
                                                        value={m.nombre}
                                                        onChange={v => {
                                                            const copy = [...equipoEvaluador];
                                                            copy[idx].nombre = v;
                                                            setEquipoEvaluador(copy);
                                                        }}
                                                        options={opcionesPersonas(personas)}
                                                        placeholder="Nombre de la persona"
                                                        className={inputCls}
                                                    />
                                                </div>
                                                <div className="col-span-1 p-1">
                                                    <input type="text" value={m.telefono} onChange={e => {
                                                        const copy = [...equipoEvaluador];
                                                        copy[idx].telefono = e.target.value;
                                                        setEquipoEvaluador(copy);
                                                    }} className={inputCls} placeholder="Ext." />
                                                </div>
                                                <div className="col-span-2 p-1">
                                                    <input type="text" value={m.email} onChange={e => {
                                                        const copy = [...equipoEvaluador];
                                                        copy[idx].email = e.target.value;
                                                        setEquipoEvaluador(copy);
                                                    }} className={inputCls} placeholder="@" />
                                                </div>
                                                <div className="col-span-1 p-1">
                                                    <input type="text" value={m.entidad} onChange={e => {
                                                        const copy = [...equipoEvaluador];
                                                        copy[idx].entidad = e.target.value;
                                                        setEquipoEvaluador(copy);
                                                    }} className={inputCls} placeholder="SAE" />
                                                </div>
                                                <div className="col-span-2 p-1">
                                                    <AutoGrowTextarea value={m.alcance} onChange={e => {
                                                        const copy = [...equipoEvaluador];
                                                        copy[idx].alcance = e.target.value;
                                                        setEquipoEvaluador(copy);
                                                    }} rows={1} className={textareaCls} placeholder="Alcance / campo" />
                                                </div>
                                                <div className="col-span-2 p-1 flex items-center justify-center">
                                                    <button type="button" onClick={() => setEquipoEvaluador(equipoEvaluador.filter((_, i) => i !== idx))} className="text-red-500 hover:text-red-700"><Trash2 className="w-4 h-4" /></button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </Fragment>
                            );
                        })}
                    </div>
                </div>
                )}

                {/* Equipo Auditor */}
                {!esExterna && (
                <div>
                    <div className={seccionCls}>EQUIPO AUDITOR</div>
                    {conflictosIndependencia.length > 0 && (
                        <div className="border border-t-0 border-red-300 bg-red-50 text-red-700 text-sm px-3 py-2 flex flex-col gap-1">
                            {conflictosIndependencia.map((c, i) => <span key={i}>• {c}</span>)}
                        </div>
                    )}
                    <div className="border border-t-0 border-gray-300 rounded-b overflow-hidden">
                        <div className="hidden md:grid grid-cols-12 bg-gray-100 border-b border-gray-300 text-xs font-bold text-gray-700">
                            <div className="col-span-4 px-3 py-2">Laboratorio</div>
                            <div className="col-span-4 px-3 py-2">Nombre</div>
                            <div className="col-span-3 px-3 py-2">Designación</div>
                            <div className="col-span-1 px-3 py-2 text-center"></div>
                        </div>
                        {GRUPOS_EQUIPO.map(grupo => {
                            const filas = grupo.key === 'INICIAL' ? [] : equipoAuditor.filter(m => grupo.secciones.includes(m.seccion));
                            return (
                                <div key={grupo.key}>
                                    {grupo.label && (
                                        <div className="grid grid-cols-12 bg-gray-100 border-y border-gray-300 text-xs font-bold text-gray-700 px-3 py-2">
                                            <div className="col-span-12">{grupo.label}</div>
                                        </div>
                                    )}
                                    {grupo.key === 'INICIAL' ? (
                                        <div className="p-3">
                                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                                                {FIJAS_EQUIPO.map(fija => {
                                                    const idx = equipoAuditor.findIndex(m => m.seccion === fija.seccion);
                                                    const row = idx >= 0 ? equipoAuditor[idx] : fija;
                                                    return (
                                                        <Fragment key={fija.seccion}>
                                                            <div className="md:col-span-4 border border-gray-300 rounded-md bg-gray-100 px-3 py-2 flex items-center text-sm font-medium text-gray-700">{fija.funcion}</div>
                                                            <div className="md:col-span-4">
                                                                <SelectBuscable
                                                                    permitirTextoLibre
                                                                    value={row.nombre || ''}
                                                                    onChange={v => {
                                                                        const c = [...equipoAuditor];
                                                                        const i = idx >= 0 ? idx : c.length;
                                                                        if (idx < 0) c.push({ ...fija });
                                                                        c[i] = { ...c[i], nombre: v };
                                                                        setEquipoAuditor(c);
                                                                    }}
                                                                    options={opcionesPersonas(personasDisponiblesPara(row.nombre || ''))}
                                                                    placeholder="Busque o escriba el nombre..."
                                                                    className={`${inputCls} bg-white`}
                                                                />
                                                            </div>
                                                            <div className="md:col-span-3 border border-gray-300 rounded-md bg-gray-100 px-3 py-2 flex items-center justify-center text-sm font-semibold text-gray-600">{fija.designacion}</div>
                                                            <div className="md:col-span-1"></div>
                                                        </Fragment>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ) : (
                                        filas.map(m => {
                                            const idx = equipoAuditor.findIndex(x => x === m);
                                            return (
                                                <div key={idx} className="grid grid-cols-1 md:grid-cols-12 border-b border-gray-200 last:border-b-0 gap-2 p-2 md:gap-0 md:p-0">
                                                    <div className="col-span-4 p-1">
                                                        <select value={m.funcion} onChange={e => { const c = [...equipoAuditor]; c[idx].funcion = e.target.value; setEquipoAuditor(c); }} className={`${inputCls} bg-white`}>
                                                            <option value="">{m.seccion === 'AUDITOR_ENTRENAMIENTO' ? 'Seleccione el área...' : 'Seleccione el laboratorio...'}</option>
                                                            {m.seccion === 'AUDITOR_ENTRENAMIENTO' && (
                                                                <option value="Gestión de Calidad">Gestión de Calidad</option>
                                                            )}
                                                            {laboratorios.map(l => (
                                                                <option key={l.id} value={l.nombre}>{l.nombre}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div className="col-span-4 p-1">
                                                        <SelectBuscable
                                                            permitirTextoLibre
                                                            value={m.nombre || ''}
                                                            onChange={v => {
                                                                const c = [...equipoAuditor];
                                                                c[idx].nombre = v;
                                                                setEquipoAuditor(c);
                                                            }}
                                                            options={opcionesPersonas(personasDisponiblesPara(m.nombre || ''))}
                                                            placeholder="Busque o escriba el nombre..."
                                                            className={`${inputCls} bg-white`}
                                                        />
                                                    </div>
                                                    <div className="col-span-3 p-1">
                                                        <input type="text" value={m.designacion} onChange={e => { const c = [...equipoAuditor]; c[idx].designacion = e.target.value; setEquipoAuditor(c); }} className={inputCls} placeholder="AT / AE / OBS" />
                                                    </div>
                                                    <div className="col-span-1 p-1 flex items-center justify-center">
                                                        <button type="button" onClick={() => setEquipoAuditor(equipoAuditor.filter((_, i) => i !== idx))} className="text-red-500 hover:text-red-700"><Trash2 className="w-4 h-4" /></button>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                    {grupo.add.length > 0 && (
                                        <div className="flex flex-wrap gap-3 px-2 py-1.5 bg-gray-50 border-b border-gray-200 last:border-b-0">
                                            {grupo.add.map(b => (
                                                <button key={b.seccion} type="button" onClick={() => {
                                                    const designacion = b.seccion === 'AUDITOR_TECNICO'
                                                        ? `AT${equipoAuditor.filter(m => m.seccion === 'AUDITOR_TECNICO').length + 1}`
                                                        : b.designacion;
                                                    setEquipoAuditor([...equipoAuditor, { seccion: b.seccion, funcion: '', nombre: '', designacion }]);
                                                }} className="text-xs text-blue-600 hover:text-blue-800 font-medium">
                                                    <Plus className="w-3 h-3 inline mr-1" />{b.label}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
                )}

                {/* Testificaciones */}
                <div>
                    <div className={seccionCls}>{esExterna ? '4. TESTIFICACIONES A REALIZARSE' : 'TESTIFICACIONES A REALIZARSE'}</div>
                    <div className="border border-t-0 border-gray-300 rounded-b overflow-hidden">
                        <div className="hidden md:grid grid-cols-12 bg-gray-100 border-b border-gray-300 text-xs font-bold text-gray-700">
                            <div className="col-span-1 px-3 py-2">No.</div>
                            <div className="col-span-3 px-3 py-2">Método de ensayo / medida</div>
                            <div className="col-span-3 px-3 py-2">Técnica / Magnitud</div>
                            <div className="col-span-3 px-3 py-2">Matriz / Instrumento de medida</div>
                            <div className="col-span-1 px-3 py-2">Auditor / Experto</div>
                            <div className="col-span-1 px-3 py-2 text-center"></div>
                        </div>
                        {testificaciones.map((t, i) => (
                            <div key={i} className="grid grid-cols-1 md:grid-cols-12 border-b border-gray-200 last:border-b-0 gap-2 p-2 md:gap-0 md:p-0">
                                <div className="col-span-1 p-1">
                                    <input type="text" value={t.test} readOnly className={`${inputCls} bg-gray-100 text-gray-700 cursor-not-allowed`} />
                                </div>
                                <div className="col-span-3 p-1">
                                    <input type="text" value={t.metodo_ensayo} onChange={e => { const copy = [...testificaciones]; copy[i].metodo_ensayo = e.target.value; setTestificaciones(copy); }} className={inputCls} placeholder="CA7.P1" />
                                </div>
                                <div className="col-span-3 p-1">
                                    <AutoGrowTextarea value={t.metodo_magnitud} onChange={e => { const copy = [...testificaciones]; copy[i].metodo_magnitud = e.target.value; setTestificaciones(copy); }} rows={2} className={textareaCls} placeholder="Tiempo y Frecuencia: Intervalo de Tiempo" />
                                </div>
                                <div className="col-span-3 p-1">
                                    <input type="text" value={t.muestra} onChange={e => { const copy = [...testificaciones]; copy[i].muestra = e.target.value; setTestificaciones(copy); }} className={inputCls} placeholder="Cronómetro" />
                                </div>
                                <div className="col-span-1 p-1">
                                    <input type="text" value={t.evaluador} onChange={e => { const copy = [...testificaciones]; copy[i].evaluador = e.target.value; setTestificaciones(copy); }} className={inputCls} placeholder="AT1" />
                                </div>
                                <div className="col-span-1 p-1 flex items-center justify-center">
                                    <button type="button" onClick={() => setTestificaciones(renumerarTestificaciones(testificaciones.filter((_, idx) => idx !== i)))} className="text-red-500 hover:text-red-700"><Trash2 className="w-4 h-4" /></button>
                                </div>
                            </div>
                        ))}
                        <div className="p-2 text-center bg-gray-50">
                            <button type="button" onClick={() => setTestificaciones(renumerarTestificaciones([...testificaciones, { test: '', metodo_ensayo: '', metodo_magnitud: '', muestra: '', evaluador: '' }]))} className="text-xs text-blue-600 hover:text-blue-800 font-medium">
                                <Plus className="w-3 h-3 inline mr-1" />Agregar testificación
                            </button>
                        </div>
                    </div>
                </div>

                {/* Cronograma */}
                <div>
                    <div className={seccionCls}>{esExterna ? '5. HORARIO DE EVALUACIÓN (CRONOGRAMA)' : 'CRONOGRAMA DE AUDITORÍA'}</div>
                    <div className="border border-t-0 border-gray-300 rounded-b overflow-hidden">
                        <div className="hidden md:grid grid-cols-12 bg-gray-100 border-b border-gray-300 text-xs font-bold text-gray-700">
                            <div className="col-span-3 px-3 py-2">Fecha/Hora</div>
                            <div className="col-span-3 px-3 py-2">Función o actividad a evaluar</div>
                            <div className="col-span-3 px-3 py-2">Auditor</div>
                            <div className="col-span-3 px-3 py-2">Referencia normativa</div>
                        </div>
                        {cronograma.map((g, gi) => (
                            <Fragment key={gi}>
                                <div className="grid grid-cols-12 border-b border-gray-200 bg-gray-50 gap-2 p-2 md:gap-0 md:p-0">
                                    <div className="col-span-3 p-1 flex items-center justify-center">
                                        <CampoFecha
                                            value={g.fecha}
                                            onChange={e => {
                                                const copy = [...cronograma];
                                                copy[gi].fecha = e.target.value;
                                                setCronograma(copy);
                                            }}
                                            /* Nota el 'pl-10' (padding-left) para empujar el texto y compensar el ícono */
                                            className="border border-gray-300 rounded-md py-2 pr-2 pl-10 text-sm outline-none focus:ring-2 focus:ring-blue-500 w-[150px] text-center"
                                        />
                                    </div>
                                    <div className="col-span-8"></div>
                                    <div className="col-span-1 p-1 flex items-center justify-center">
                                        <button type="button" onClick={() => setCronograma(cronograma.filter((_, idx) => idx !== gi))} className="text-red-500 hover:text-red-700"><Trash2 className="w-4 h-4" /></button>
                                    </div>
                                </div>
                                {g.actividades.map((a, ai) => (
                                    <div key={ai} className="cronograma-fila grid grid-cols-1 md:grid-cols-12 border-b border-gray-200 last:border-b-0 gap-2 p-2 md:gap-0 md:p-0">
                                        <div className="col-span-3 p-1">
                                            <input type="text" value={a.hora} onChange={e => {
                                                const copy = [...cronograma];
                                                copy[gi].actividades[ai].hora = e.target.value;
                                                setCronograma(copy);
                                            }} className={inputCls} placeholder="09:00-09:30" />
                                        </div>
                                        <div className="col-span-3 p-1">
                                            <AutoGrowTextarea value={a.actividad} onChange={e => {
                                                const copy = [...cronograma];
                                                copy[gi].actividades[ai].actividad = e.target.value;
                                                setCronograma(copy);
                                            }} rows={2} className={textareaCls} placeholder="Actividad a evaluar" />
                                        </div>
                                        <div className="col-span-3 p-1">
                                            <AutoGrowTextarea value={a.evaluador} onChange={e => {
                                                const copy = [...cronograma];
                                                copy[gi].actividades[ai].evaluador = e.target.value;
                                                setCronograma(copy);
                                            }} rows={1} className={textareaCls} placeholder="AL, AG, AT..." />
                                        </div>
                                        <div className="col-span-3 p-1 flex gap-1 items-center">
                                            <AutoGrowTextarea value={a.referencia} onChange={e => {
                                                const copy = [...cronograma];
                                                copy[gi].actividades[ai].referencia = e.target.value;
                                                setCronograma(copy);
                                            }} rows={1} className={textareaCls} placeholder="8.1" />
                                            <button type="button" onClick={() => {
                                                const copy = [...cronograma];
                                                copy[gi].actividades = copy[gi].actividades.filter((_, idx) => idx !== ai);
                                                setCronograma(copy);
                                            }} className="text-red-500 hover:text-red-700 shrink-0"><Trash2 className="w-4 h-4" /></button>
                                        </div>
                                    </div>
                                ))}
                                <div className="p-2 bg-gray-50 border-b border-gray-200">
                                    <button type="button" onClick={() => {
                                        const copy = [...cronograma];
                                        copy[gi].actividades = [...copy[gi].actividades, { hora: '', actividad: '', evaluador: '', referencia: '' }];
                                        setCronograma(copy);
                                    }} className="text-xs text-blue-600 hover:text-blue-800 font-medium">
                                        <Plus className="w-3 h-3 inline mr-1" />Agregar actividad
                                    </button>
                                </div>
                            </Fragment>
                        ))}
                        <div className="p-2 text-center bg-gray-50">
                            <button type="button" onClick={() => setCronograma([...cronograma, { fecha: '', actividades: [{ hora: '', actividad: '', evaluador: '', referencia: '' }] }])} className="text-xs text-blue-600 hover:text-blue-800 font-medium">
                                <Plus className="w-3 h-3 inline mr-1" />Agregar fecha
                            </button>
                        </div>
                    </div>
                </div>

                {/* Observaciones */}
                <div>
                    <div className={seccionCls}>{esExterna ? 'NOTAS ADICIONALES' : 'OBSERVACIONES'}</div>
                    <div className="border border-t-0 border-gray-300 rounded-b p-4">
                        <AutoGrowTextarea name="observaciones" value={formData.observaciones} onChange={handleChange} rows={3} className={textareaCls} />
                    </div>
                </div>

                {/* Elaboración — Auditoría externa (SAE) */}
                {esExterna && (
                    <div>
                        <div className={seccionCls}>ELABORACIÓN DEL PLAN</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border border-t-0 border-gray-300 rounded-b p-4">
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Fecha de elaboración</label>
                                <CampoFecha name="fecha_elaboracion" value={formData.fecha_elaboracion} onChange={handleChange} className={inputCls} />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-sm font-medium text-gray-700">Elaborado por</label>
                                <SelectBuscable
                                    permitirTextoLibre
                                    value={formData.elaborado_por}
                                    onChange={v => setFormData(prev => ({ ...prev, elaborado_por: v }))}
                                    options={opcionesPersonas(personas)}
                                    placeholder="Busque o escriba el nombre..."
                                    className={inputCls}
                                />
                            </div>
                        </div>
                    </div>
                )}

                {/* Planificación */}
                <div>
                    <div className={seccionCls}>PLANIFICACIÓN</div>
                    <div className="border border-t-0 border-gray-300 rounded-b p-4">
                        <div className="flex flex-col items-start gap-2 text-sm">
                            <ListaArchivosPlan archivos={archivosActuales} onQuitar={n => setArchivosActuales(archivosActuales.filter((_, i) => i !== n))} />
                            <ListaPendientes archivos={archivosNuevos} onQuitar={n => setArchivosNuevos(archivosNuevos.filter((_, i) => i !== n))} />
                            {totalArchivos < MAX_ARCHIVOS && (
                                <label className="flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer">
                                    <Upload className="w-4 h-4" />
                                    Seleccionar archivos ({totalArchivos}/{MAX_ARCHIVOS})
                                    <input type="file" multiple accept=".pdf,.doc,.docx,.xlsx,.xls" className="hidden" onChange={e => { agregarArchivos(e.target.files); e.target.value = ''; }} />
                                </label>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex justify-end gap-3 pt-4 border-t border-gray-200">
                    <button type="button" onClick={() => navigate('/calidad/auditorias')} className="px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-700 hover:bg-gray-50 transition-colors">Cancelar</button>
                    <button type="submit" disabled={loading} className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-md shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50">
                        <Save className="w-4 h-4" /> {loading ? 'Guardando...' : (id ? 'Actualizar' : (esExterna ? 'Crear Plan de Evaluación' : 'Crear Programa de Auditoría'))}
                    </button>
                </div>
            </form>
        </div>
    );
};
