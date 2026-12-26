// Página pública (sin sesión) donde el cliente firma la orden de trabajo o la
// nota de entrega. Usa fetch y no el cliente axios para no enviar ni afectar
// ninguna sesión.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Download, Loader2, PenLine } from 'lucide-react';
import SelectorArchivo from '../../../shared/components/molecules/SelectorArchivo';
import { logoCentro } from '../../../assets';
import { datosOrdenTrabajoPdf, generarOrdenTrabajoPdf } from '../../../shared/utils/ordenTrabajoPdf';
import { generarNotaEntregaPdf, type NotaEntregaPdfDatos } from '../../../shared/utils/notaEntregaPdf';
import type { PosicionFirma } from '../../../shared/components/organisms/SelectorPosicionFirma';
import { btnPrimarioCls, inputCls, labelCls } from '../../inventario/inventarioUtils';

const API_BASE = (import.meta as any).env.VITE_API_URL;

const DOCUMENTOS = {
  orden: {
    api: 'firma-orden',
    titulo: 'Firma de orden de trabajo',
    nombre: 'orden',
    motivo: 'Orden',
    accion: 'Entrega cliente',
    papel: 'como quien entrega los equipos',
    recuadro: 'Entrega conforme cliente',
  },
  nota: {
    api: 'firma-nota',
    titulo: 'Firma de nota de entrega',
    nombre: 'nota de entrega',
    motivo: 'Nota',
    accion: 'Recibe cliente',
    papel: 'como quien recibe los equipos',
    recuadro: 'Conforme cliente',
  },
} as const;

async function pedir(api: string, ruta: string, opciones: RequestInit) {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/publico/${api}/${ruta}`, { method: 'POST', ...opciones });
  } catch {
    throw new Error('No hay conexión con el sistema. Intente nuevamente.');
  }
  if (!res.ok) {
    const m = (await res.json().catch(() => null))?.message;
    throw new Error((Array.isArray(m) ? m.join('. ') : m) || 'No se pudo completar la operación.');
  }
  return res;
}

const conCedula = (cedula: string): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ cedula }),
});

/** El sitio del sello depende solo del formato, no de los datos de la orden. */
async function posicionSelloCliente(): Promise<PosicionFirma> {
  let posicion: PosicionFirma | undefined;
  await generarOrdenTrabajoPdf(
    datosOrdenTrabajoPdf({ orden_trabajo_fisica: '', fecha_ingreso: '', equipos: [] }),
    (p) => (posicion = p.CLIENTE),
  );
  return posicion!;
}

/** El de la nota depende de cuántos equipos tiene: se calcula con sus datos. */
async function posicionSelloNota(nota: NotaEntregaPdfDatos): Promise<PosicionFirma> {
  let posicion: PosicionFirma | undefined;
  await generarNotaEntregaPdf(nota, (p) => (posicion = p.CLIENTE));
  return posicion!;
}

export default function FirmarOrdenPublicaPage({ tipo = 'orden' }: { tipo?: 'orden' | 'nota' }) {
  const doc = DOCUMENTOS[tipo];
  const { token = '' } = useParams();
  const [cedula, setCedula] = useState('');
  const [orden, setOrden] = useState<{ numero: string; firmante: string; nota?: NotaEntregaPdfDatos } | null>(null);
  const [documento, setDocumento] = useState<Uint8Array | null>(null);
  const [vistaUrl, setVistaUrl] = useState('');
  // Dos formas de firmar: aquí con el .p12, o con otro programa (token, firma
  // en la nube, FirmaEC) y subiendo el PDF. El servidor verifica igual ambas.
  const [modo, setModo] = useState<'aqui' | 'subir'>('aqui');
  const [externo, setExterno] = useState<File | null>(null);
  const [p12, setP12] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [firmado, setFirmado] = useState(false);

  useEffect(() => () => { if (vistaUrl) URL.revokeObjectURL(vistaUrl); }, [vistaUrl]);

  // Si el archivo se suelta fuera del recuadro, el navegador lo abriría y se
  // perdería la página con la cédula ya ingresada.
  useEffect(() => {
    const evitar = (e: DragEvent) => e.preventDefault();
    window.addEventListener('dragover', evitar);
    window.addEventListener('drop', evitar);
    return () => {
      window.removeEventListener('dragover', evitar);
      window.removeEventListener('drop', evitar);
    };
  }, []);

  const verPdf = (bytes: Uint8Array) =>
    setVistaUrl(URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' })));

  const ingresar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setError('');
    try {
      const datos = await (await pedir(doc.api, `${token}/documento`, conCedula(cedula))).json();
      const bytes = new Uint8Array(await (await pedir(doc.api, `${token}/pdf`, conCedula(cedula))).arrayBuffer());
      setOrden(datos);
      setDocumento(bytes);
      verPdf(bytes);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const listo = modo === 'aqui' ? !!p12 && !!clave : !!externo;

  const firmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orden || !documento || !listo || ocupado) return;
    setOcupado(true);
    setError('');
    try {
      let pdf: Uint8Array;
      if (modo === 'aqui') {
        const { firmarPdfConP12 } = await import('../../../shared/utils/firmarPdf');
        pdf = await firmarPdfConP12(documento, p12!, clave, `${doc.motivo} ${orden.numero} - ${doc.accion}`, {
          posicion: orden.nota ? await posicionSelloNota(orden.nota) : await posicionSelloCliente(),
        });
      } else {
        pdf = new Uint8Array(await externo!.arrayBuffer());
      }
      const datos = new FormData();
      datos.append('cedula', cedula);
      datos.append('file', new Blob([pdf as BlobPart], { type: 'application/pdf' }), `${orden.numero}.pdf`);
      await pedir(doc.api, `${token}/firmar`, { body: datos });
      verPdf(pdf);
      setFirmado(true);
    } catch (err) {
      setError((err as Error).message || 'No se pudo firmar el documento.');
    } finally {
      setOcupado(false);
      setClave('');
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-8">
      <div className="mx-auto w-full max-w-3xl space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <img src={logoCentro} alt="Centro de Metrología del Ejército" className="h-12 w-auto" />
          <div>
            <h1 className="text-lg font-bold text-slate-800">{doc.titulo}</h1>
            <p className="text-xs text-slate-500">Centro de Metrología del Ejército</p>
          </div>
        </div>

        {error && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {firmado ? (
          <div className="space-y-3 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <p className="font-semibold text-slate-800">Su firma quedó registrada.</p>
            <a href={vistaUrl} download={`${orden?.numero}.pdf`} className="text-sm text-blue-600 hover:underline">
              Descargar mi copia
            </a>
            <p className="text-xs text-slate-400">Ya puede cerrar esta página. El enlace no vuelve a funcionar.</p>
          </div>
        ) : !orden ? (
          <form onSubmit={ingresar} className="mx-auto max-w-sm space-y-3">
            <div>
              <label className={labelCls} htmlFor="pub-cedula">Su número de cédula *</label>
              <input id="pub-cedula" className={inputCls} inputMode="numeric" autoComplete="off" maxLength={20} value={cedula} onChange={(e) => setCedula(e.target.value)} required />
            </div>
            <button type="submit" disabled={ocupado || !cedula.trim()} className={`${btnPrimarioCls} w-full justify-center`}>
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Ver la {doc.nombre}
            </button>
          </form>
        ) : (
          <form onSubmit={firmar} className="space-y-4">
            <p className="text-sm text-slate-600">
              <strong>{orden.firmante}</strong>, usted firma la {doc.nombre} <strong>{orden.numero}</strong>{' '}
              {doc.papel}. Revise el documento y sus condiciones antes de firmar.
            </p>
            <iframe src={vistaUrl} title={`${doc.motivo} ${orden.numero}`} className="h-96 w-full rounded-md border border-slate-200" />
            <a href={vistaUrl} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline">
              Abrir el documento en otra pestaña
            </a>
            <fieldset>
              <legend className={labelCls}>¿Cómo va a firmar?</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {([
                  ['aqui', 'Aquí mismo', 'Con su archivo de firma .p12'],
                  ['subir', 'Con otro programa', 'FirmaEC, token o firma en la nube'],
                ] as const).map(([valor, titulo, ayuda]) => (
                  <label
                    key={valor}
                    className={`cursor-pointer rounded-lg border-2 p-3 text-sm transition-colors focus-within:ring-2 focus-within:ring-blue-500 ${
                      modo === valor ? 'border-blue-600 bg-blue-50' : 'border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    <input type="radio" name="modo" className="sr-only" checked={modo === valor} onChange={() => { setModo(valor); setError(''); }} />
                    <span className="block font-semibold text-slate-800">{titulo}</span>
                    <span className="block text-xs text-slate-500">{ayuda}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {modo === 'aqui' ? (
              <>
                <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
                  <div>
                    <span className={labelCls}>Certificado (.p12) *</span>
                    <SelectorArchivo archivo={p12} onChange={setP12} accept=".p12,.pfx" texto="Elegir mi certificado" />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="pub-clave">Contraseña del certificado *</label>
                    <input id="pub-clave" type="password" autoComplete="off" className={inputCls} value={clave} onChange={(e) => setClave(e.target.value)} />
                  </div>
                </div>
                <p className="text-xs text-slate-400">El certificado y la contraseña no se envían al servidor.</p>
              </>
            ) : (
              <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm text-slate-600">
                {[
                  <>
                    <p className="font-semibold text-slate-800">Descargue la {doc.nombre}</p>
                    <a
                      href={vistaUrl}
                      download={`${orden.numero}.pdf`}
                      className="mt-2 inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-4 w-4" /> Descargar PDF
                    </a>
                  </>,
                  <>
                    <p className="font-semibold text-slate-800">Fírmela con su programa de firma</p>
                    <p>
                      Ponga la firma en el recuadro <strong>«{doc.recuadro}»</strong>. No la imprima ni la guarde
                      como un PDF nuevo.
                    </p>
                  </>,
                  <>
                    <p className="mb-2 font-semibold text-slate-800">Suba aquí el archivo firmado</p>
                    <SelectorArchivo archivo={externo} onChange={setExterno} accept=".pdf,application/pdf" texto="Elegir el PDF firmado" className="[&>label]:py-5" />
                  </>,
                ].map((paso, i) => (
                  <li key={i} className="flex gap-3 p-4">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">{paso}</div>
                  </li>
                ))}
              </ol>
            )}
            <div className="flex justify-end">
              <button type="submit" disabled={!listo || ocupado} className={btnPrimarioCls}>
                {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />}
                {modo === 'aqui' ? 'Firmar' : 'Enviar documento firmado'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
