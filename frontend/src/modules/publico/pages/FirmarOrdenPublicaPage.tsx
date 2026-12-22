// Página pública (sin sesión) donde el cliente firma la orden de trabajo. Usa
// fetch y no el cliente axios para no enviar ni afectar ninguna sesión.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Loader2, PenLine } from 'lucide-react';
import { logoCentro } from '../../../assets';
import { datosOrdenTrabajoPdf, generarOrdenTrabajoPdf } from '../../../shared/utils/ordenTrabajoPdf';
import type { PosicionFirma } from '../../../shared/components/organisms/SelectorPosicionFirma';
import { btnPrimarioCls, inputCls, labelCls } from '../../inventario/inventarioUtils';

const API_BASE = (import.meta as any).env.VITE_API_URL;

async function pedir(ruta: string, opciones: RequestInit) {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/publico/firma-orden/${ruta}`, { method: 'POST', ...opciones });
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

export default function FirmarOrdenPublicaPage() {
  const { token = '' } = useParams();
  const [cedula, setCedula] = useState('');
  const [orden, setOrden] = useState<{ numero: string; firmante: string } | null>(null);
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

  const verPdf = (bytes: Uint8Array) =>
    setVistaUrl(URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' })));

  const ingresar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setError('');
    try {
      const datos = await (await pedir(`${token}/documento`, conCedula(cedula))).json();
      const bytes = new Uint8Array(await (await pedir(`${token}/pdf`, conCedula(cedula))).arrayBuffer());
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
        pdf = await firmarPdfConP12(documento, p12!, clave, `Orden ${orden.numero} - Entrega cliente`, {
          posicion: await posicionSelloCliente(),
        });
      } else {
        pdf = new Uint8Array(await externo!.arrayBuffer());
      }
      const datos = new FormData();
      datos.append('cedula', cedula);
      datos.append('file', new Blob([pdf as BlobPart], { type: 'application/pdf' }), `${orden.numero}.pdf`);
      await pedir(`${token}/firmar`, { body: datos });
      verPdf(pdf);
      setFirmado(true);
    } catch (err) {
      setError((err as Error).message || 'No se pudo firmar la orden.');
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
            <h1 className="text-lg font-bold text-slate-800">Firma de orden de trabajo</h1>
            <p className="text-xs text-slate-500">Centro de Metrología del Ejército</p>
          </div>
        </div>

        {error && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {firmado ? (
          <div className="space-y-3 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <p className="font-semibold text-slate-800">Su firma quedó registrada.</p>
            <a href={vistaUrl} download={`${orden?.numero}.pdf`} className="text-sm text-blue-600 hover:underline">
              Descargar mi copia de la orden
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
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Ver la orden
            </button>
          </form>
        ) : (
          <form onSubmit={firmar} className="space-y-4">
            <p className="text-sm text-slate-600">
              <strong>{orden.firmante}</strong>, usted firma la orden <strong>{orden.numero}</strong> como quien
              entrega los equipos. Revise el documento y sus condiciones antes de firmar.
            </p>
            <iframe src={vistaUrl} title={`Orden ${orden.numero}`} className="h-96 w-full rounded-md border border-slate-200" />
            <a href={vistaUrl} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline">
              Abrir el documento en otra pestaña
            </a>
            <fieldset className="flex flex-wrap gap-4 text-sm text-slate-700">
              <legend className={labelCls}>¿Cómo va a firmar?</legend>
              <label className="flex items-center gap-2">
                <input type="radio" name="modo" checked={modo === 'aqui'} onChange={() => { setModo('aqui'); setError(''); }} />
                Aquí, con mi archivo .p12
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="modo" checked={modo === 'subir'} onChange={() => { setModo('subir'); setError(''); }} />
                Con otro programa y subo el PDF firmado
              </label>
            </fieldset>

            {modo === 'aqui' ? (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className={labelCls} htmlFor="pub-p12">Certificado (.p12) *</label>
                    <input id="pub-p12" type="file" accept=".p12,.pfx" className={inputCls} onChange={(e) => setP12(e.target.files?.[0] ?? null)} />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="pub-clave">Contraseña del certificado *</label>
                    <input id="pub-clave" type="password" autoComplete="off" className={inputCls} value={clave} onChange={(e) => setClave(e.target.value)} />
                  </div>
                </div>
                <p className="text-xs text-slate-400">El certificado y la contraseña no se envían al servidor.</p>
              </>
            ) : (
              <div className="space-y-3 text-sm text-slate-600">
                <ol className="list-decimal space-y-1 pl-5">
                  <li>
                    <a href={vistaUrl} download={`${orden.numero}.pdf`} className="text-blue-600 hover:underline">
                      Descargue la orden
                    </a>
                    .
                  </li>
                  <li>
                    Fírmela con su programa de firma (token, firma en la nube, FirmaEC u otro), en el recuadro
                    «Entrega conforme cliente». No la imprima ni la guarde como un PDF nuevo.
                  </li>
                  <li>Suba aquí el archivo firmado.</li>
                </ol>
                <div>
                  <label className={labelCls} htmlFor="pub-pdf">PDF firmado *</label>
                  <input id="pub-pdf" type="file" accept=".pdf,application/pdf" className={inputCls} onChange={(e) => setExterno(e.target.files?.[0] ?? null)} />
                </div>
              </div>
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
