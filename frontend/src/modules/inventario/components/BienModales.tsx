// Formularios de los bienes: alta/edición, préstamo, devolución e informe.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { Modal } from '../../../shared/components/molecules/Modal';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import { btnPrimarioCls, btnSecundarioCls, inputCls, labelCls } from '../inventarioUtils';
import { Firmante, opcionFirmante, puedeSerElegido } from '../actas';
import { Bien, DICTAMEN_LABEL, Prestamo } from '../bienes';
import { SelectBuscable } from '../../../shared/components/molecules/SelectBuscable';
import SelectorArchivo from '../../../shared/components/molecules/SelectorArchivo';

const CONSULTAS = ['inventario-bienes', 'inventario-bien', 'inventario-prestamos', 'inventario-prestamo', 'inventario-actas-firmantes'];

export const useRefrescarBienes = () => {
  const queryClient = useQueryClient();
  return () => CONSULTAS.forEach((k) => void queryClient.invalidateQueries({ queryKey: [k] }));
};

export const mensajeApi = (err: unknown, porDefecto: string): string => {
  const e = err as { response?: { data?: { message?: string | string[] } }; message?: string };
  const m = e.response?.data?.message;
  return Array.isArray(m) ? m.join('. ') : m || e.message || porDefecto;
};

/** Envío con aviso de error, mensaje de éxito y refresco de las listas. */
function useEnvio(onClose: () => void) {
  const { alert } = useAlert();
  const { toast } = useToast();
  const refrescar = useRefrescarBienes();
  const [enviando, setEnviando] = useState(false);
  const enviar = async (accion: () => Promise<unknown>, exito: string) => {
    if (enviando) return;
    setEnviando(true);
    try {
      await accion();
      toast({ message: exito });
      refrescar();
      onClose();
    } catch (err) {
      await alert({ message: mensajeApi(err, 'No se pudo completar la operación.') });
    } finally {
      setEnviando(false);
    }
  };
  return { enviando, enviar };
}

function Botones({ enviando, texto, onClose }: { enviando: boolean; texto: string; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button type="button" onClick={onClose} className={btnSecundarioCls}>Cancelar</button>
      <button type="submit" disabled={enviando} className={btnPrimarioCls}>
        {enviando && <Loader2 className="h-4 w-4 animate-spin" />}
        {texto}
      </button>
    </div>
  );
}

const useFirmantes = () =>
  useQuery<Firmante[]>({
    queryKey: ['inventario-actas-firmantes'],
    queryFn: async () => (await api.get('/inventario/actas/firmantes')).data,
  });

function SelectorPersona({ id, titulo, valor, personas, onChange }: {
  id: string; titulo: string; valor: string; personas: Firmante[]; onChange: (v: string) => void;
}) {
  return (
    <div>
      <label className={labelCls} htmlFor={id}>{titulo} *</label>
      <SelectBuscable
        id={id}
        required
        value={valor}
        onChange={onChange}
        options={personas.map((p) => ({ value: String(p.id), label: opcionFirmante(p), disabled: !puedeSerElegido(p) }))}
        placeholder="Escriba para buscar…"
        className={inputCls}
      />
    </div>
  );
}

const CAMPOS_BIEN = [
  ['nombre', 'Nombre', 200],
  ['marca', 'Marca', 100],
  ['modelo', 'Modelo', 100],
  ['numero_serie', 'Número de serie (S/N si no tiene)', 100],
  ['ubicacion', 'Ubicación en bodega', 150],
] as const;

export function BienFormModal({ bien, onClose }: { bien?: Bien | null; onClose: () => void }) {
  const { pedirMotivo } = useAlert();
  const { enviando, enviar } = useEnvio(onClose);
  const [form, setForm] = useState<Record<string, string>>({
    nombre: bien?.nombre ?? '', marca: bien?.marca ?? '', modelo: bien?.modelo ?? '',
    numero_serie: bien?.numero_serie ?? '', ubicacion: bien?.ubicacion ?? '', descripcion: bien?.descripcion ?? '',
  });
  const cambiar = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  // Vista previa del código que asignará el sistema.
  const { data: previsto } = useQuery<{ codigo: string }>({
    queryKey: ['inventario-siguiente-codigo-bien'],
    queryFn: async () => (await api.get('/inventario/bienes/siguiente-codigo')).data,
    enabled: !bien,
    staleTime: 0,
    gcTime: 0,
  });

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bien) return enviar(() => api.post('/inventario/bienes', form), 'Bien registrado.');
    const motivo = await pedirMotivo({ title: 'Guardar cambios', message: `Va a modificar el bien "${bien.codigo}".`, confirmLabel: 'Guardar' });
    if (!motivo) return;
    return enviar(() => api.patch(`/inventario/bienes/${bien.id}`, form, { motivo }), 'Bien actualizado.');
  };

  return (
    <Modal isOpen onClose={onClose} title={bien ? `Editar bien ${bien.codigo}` : 'Nuevo bien o equipo'}>
      <form onSubmit={guardar} className="space-y-4">
        <p className="text-xs text-slate-500">Todos los campos son obligatorios (*).</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="bien-codigo">Código (automático)</label>
            <input id="bien-codigo" className={`${inputCls} bg-slate-100 text-slate-500`} value={bien?.codigo ?? previsto?.codigo ?? ''} readOnly tabIndex={-1} />
          </div>
          {CAMPOS_BIEN.map(([k, titulo, max]) => (
            <div key={k}>
              <label className={labelCls} htmlFor={`bien-${k}`}>{titulo} *</label>
              <input id={`bien-${k}`} className={inputCls} value={form[k]} maxLength={max} onChange={(e) => cambiar(k, e.target.value)} required />
            </div>
          ))}
        </div>
        <div>
          <label className={labelCls} htmlFor="bien-descripcion">Descripción *</label>
          <textarea id="bien-descripcion" rows={3} className={inputCls} value={form.descripcion} onChange={(e) => cambiar('descripcion', e.target.value)} required />
        </div>
        <Botones enviando={enviando} texto={bien ? 'Guardar cambios' : 'Registrar bien'} onClose={onClose} />
      </form>
    </Modal>
  );
}

export function PrestamoFormModal({ bien, onClose }: { bien: Bien; onClose: () => void }) {
  const { enviando, enviar } = useEnvio(onClose);
  const { data: personas = [] } = useFirmantes();
  const [f, setF] = useState({ destino: '', condicion_entrega: '', autoriza_id: '', entrega_id: '', recibe_id: '' });
  const cambiar = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  // Los tres firmantes deben ser personas distintas.
  const libres = (campo: 'autoriza_id' | 'entrega_id' | 'recibe_id') =>
    personas.filter((p) => !(['autoriza_id', 'entrega_id', 'recibe_id'] as const).some((o) => o !== campo && f[o] === String(p.id)));

  return (
    <Modal isOpen onClose={onClose} title={`Prestar ${bien.codigo} — ${bien.nombre}`}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar(
            () => api.post('/inventario/prestamos', {
              bien_id: bien.id, destino: f.destino, condicion_entrega: f.condicion_entrega,
              autoriza_id: Number(f.autoriza_id), entrega_id: Number(f.entrega_id), recibe_id: Number(f.recibe_id),
            }),
            'Acta creada. Falta la firma de quien autoriza.',
          );
        }}
      >
        <p className="text-xs text-slate-500">Préstamo sin fecha límite. Todos los campos son obligatorios (*).</p>
        <div>
          <label className={labelCls} htmlFor="pre-destino">Destino *</label>
          <input id="pre-destino" className={inputCls} maxLength={200} value={f.destino} onChange={(e) => cambiar('destino', e.target.value)} required />
        </div>
        <div>
          <label className={labelCls} htmlFor="pre-condicion">Condición en que se entrega *</label>
          <textarea id="pre-condicion" rows={3} maxLength={600} className={inputCls} value={f.condicion_entrega} onChange={(e) => cambiar('condicion_entrega', e.target.value)} placeholder="Estado físico, funcionamiento y accesorios que se entregan" required />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <SelectorPersona id="pre-aut" titulo="Autoriza" valor={f.autoriza_id} personas={libres('autoriza_id')} onChange={(v) => cambiar('autoriza_id', v)} />
          <SelectorPersona id="pre-ent" titulo="Entrega" valor={f.entrega_id} personas={libres('entrega_id')} onChange={(v) => cambiar('entrega_id', v)} />
          <SelectorPersona id="pre-rec" titulo="Recibe (custodio)" valor={f.recibe_id} personas={libres('recibe_id')} onChange={(v) => cambiar('recibe_id', v)} />
        </div>
        <Botones enviando={enviando} texto="Crear acta" onClose={onClose} />
      </form>
    </Modal>
  );
}

export function DevolucionModal({ prestamo, onClose }: { prestamo: Prestamo; onClose: () => void }) {
  const { enviando, enviar } = useEnvio(onClose);
  const { data: personas = [] } = useFirmantes();
  const [tecnico, setTecnico] = useState('');
  const [observacion, setObservacion] = useState('');
  const retenido = prestamo.estado === 'RETENIDO';

  return (
    <Modal isOpen onClose={onClose} title={retenido ? 'Enviar a nueva revisión' : 'Registrar devolución'}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar(
            () => api.post(`/inventario/prestamos/${prestamo.id}/devolucion`, { tecnico_id: Number(tecnico), observacion }),
            'Bien en revisión: falta el informe del técnico.',
          );
        }}
      >
        <SelectorPersona id="dev-tec" titulo="Técnico que revisa" valor={tecnico} personas={personas.filter((p) => p.tiene_acceso && p.id !== prestamo.recibe_id)} onChange={setTecnico} />
        <div>
          <label className={labelCls} htmlFor="dev-obs">{retenido ? 'Qué se hizo con el bien' : 'Observación al recibirlo'} *</label>
          <textarea id="dev-obs" rows={3} className={inputCls} value={observacion} onChange={(e) => setObservacion(e.target.value)} required />
        </div>
        <Botones enviando={enviando} texto="Enviar a revisión" onClose={onClose} />
      </form>
    </Modal>
  );
}

export function InformeModal({ prestamo, onClose }: { prestamo: Prestamo; onClose: () => void }) {
  const { enviando, enviar } = useEnvio(onClose);
  const [f, setF] = useState({ dictamen: '', estado_fisico: '', funcionamiento: '', accesorios_completos: '', serie_coincide: '', observaciones: '' });
  const [archivo, setArchivo] = useState<File | null>(null);
  const [p12, setP12] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const cambiar = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!archivo) return;
    void enviar(async () => {
      let pdf: Blob = archivo;
      // Con certificado se firma aquí; sin él, el PDF ya debe venir firmado.
      if (p12) {
        const { firmarPdfConP12 } = await import('../../../shared/utils/firmarPdf');
        const firmado = await firmarPdfConP12(new Uint8Array(await archivo.arrayBuffer()), p12, clave, `Informe técnico ${prestamo.codigo}`);
        pdf = new Blob([firmado as BlobPart], { type: 'application/pdf' });
      }
      const datos = new FormData();
      Object.entries(f).forEach(([k, v]) => datos.append(k, v));
      datos.append('file', pdf, archivo.name);
      await api.post(`/inventario/prestamos/${prestamo.id}/informe`, datos);
    }, 'Informe enviado. Falta que lo acepte una persona con nivel 4 o 5.');
  };

  const siNo = (k: 'accesorios_completos' | 'serie_coincide', titulo: string) => (
    <div>
      <label className={labelCls} htmlFor={k}>{titulo} *</label>
      <select id={k} className={inputCls} value={f[k]} onChange={(e) => cambiar(k, e.target.value)} required>
        <option value="">Seleccione…</option>
        <option value="true">Sí</option>
        <option value="false">No</option>
      </select>
    </div>
  );
  const area = (k: 'estado_fisico' | 'funcionamiento' | 'observaciones', titulo: string) => (
    <div>
      <label className={labelCls} htmlFor={k}>{titulo} *</label>
      <textarea id={k} rows={2} className={inputCls} value={f[k]} onChange={(e) => cambiar(k, e.target.value)} required />
    </div>
  );

  return (
    <Modal isOpen onClose={onClose} title={`Informe técnico — ${prestamo.bien.codigo}`}>
      <form onSubmit={guardar} className="space-y-4">
        <div>
          <label className={labelCls} htmlFor="inf-dictamen">Dictamen *</label>
          <select id="inf-dictamen" className={inputCls} value={f.dictamen} onChange={(e) => cambiar('dictamen', e.target.value)} required>
            <option value="">Seleccione…</option>
            {Object.entries(DICTAMEN_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {siNo('accesorios_completos', '¿Accesorios completos?')}
          {siNo('serie_coincide', '¿El número de serie coincide?')}
        </div>
        {area('estado_fisico', 'Estado físico')}
        {area('funcionamiento', 'Funcionamiento')}
        {area('observaciones', 'Observaciones')}
        <div>
          <span className={labelCls}>Informe en PDF *</span>
          <SelectorArchivo
            archivo={archivo}
            onChange={setArchivo}
            accept=".pdf,application/pdf"
            texto="Elegir el informe en PDF"
            className="mt-1 [&>label]:py-3"
            required
          />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <span className={labelCls}>Certificado (.p12) para firmarlo</span>
            <SelectorArchivo
              archivo={p12}
              onChange={setP12}
              accept=".p12,.pfx"
              texto="Elegir certificado"
              className="mt-1"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="inf-clave">Contraseña</label>
            <input id="inf-clave" type="password" autoComplete="off" className={inputCls} value={clave} onChange={(e) => setClave(e.target.value)} required={!!p12} />
          </div>
        </div>
        <p className="text-xs text-slate-400">El informe debe llevar su firma electrónica. Si el PDF ya está firmado, deje el certificado vacío.</p>
        <Botones enviando={enviando} texto="Enviar informe" onClose={onClose} />
      </form>
    </Modal>
  );
}
