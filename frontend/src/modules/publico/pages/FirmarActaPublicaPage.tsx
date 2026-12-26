// Página pública (sin sesión) donde firma un acta de inventario quien no tiene
// acceso al módulo. Se abre con un enlace personal y pide la cédula. El .p12 y
// su contraseña no salen del navegador: se firma aquí y solo se sube el PDF.
// Usa fetch y no el cliente axios para no enviar ni afectar ninguna sesión.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Loader2, PenLine } from 'lucide-react';
import { logoCentro } from '../../../assets';
import SelectorArchivo from '../../../shared/components/molecules/SelectorArchivo';
import { Acta, PASOS_ACTA, RolFirmaActa, nombreCompleto, urlVerificacionActa } from '../../inventario/actas';
import { POSICION_SELLO, generarActaPdf } from '../../inventario/actaEntregaPdf';
import { Prestamo, generarActaPrestamoPdf } from '../../inventario/bienes';
import { btnPrimarioCls, inputCls, labelCls } from '../../inventario/inventarioUtils';

const API_BASE = (import.meta as any).env.VITE_API_URL;

type Consulta =
  | { tipo: 'ACTA'; rol: RolFirmaActa; documento: Acta }
  | { tipo: 'PRESTAMO'; rol: RolFirmaActa; documento: Prestamo };

async function pedir(ruta: string, opciones: RequestInit) {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/publico/firma/${ruta}`, { method: 'POST', ...opciones });
  } catch {
    throw new Error('No hay conexión con el sistema. Intente nuevamente.');
  }
  if (!res.ok) {
    const cuerpo = await res.json().catch(() => null);
    const m = cuerpo?.message;
    throw new Error((Array.isArray(m) ? m.join('. ') : m) || 'No se pudo completar la operación.');
  }
  return res;
}

const conCedula = (cedula: string): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ cedula }),
});

export default function FirmarActaPublicaPage() {
  const { token = '' } = useParams();
  const [cedula, setCedula] = useState('');
  const [consulta, setConsulta] = useState<Consulta | null>(null);
  const [documento, setDocumento] = useState<Uint8Array | null>(null);
  const [vistaUrl, setVistaUrl] = useState('');
  const [p12, setP12] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [firmado, setFirmado] = useState(false);

  useEffect(() => () => { if (vistaUrl) URL.revokeObjectURL(vistaUrl); }, [vistaUrl]);

  const ingresar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setError('');
    try {
      const datos: Consulta = await (await pedir(`${token}/documento`, conCedula(cedula))).json();
      // La primera firma se hace sobre el acta recién generada; las demás,
      // sobre el archivo ya firmado que guarda el sistema.
      let bytes: Uint8Array;
      if (datos.documento.firmas.length > 0) {
        bytes = new Uint8Array(await (await pedir(`${token}/pdf`, conCedula(cedula))).arrayBuffer());
      } else {
        bytes = datos.tipo === 'ACTA' ? await generarActaPdf(datos.documento) : await generarActaPrestamoPdf(datos.documento);
      }
      setConsulta(datos);
      setDocumento(bytes);
      setVistaUrl(URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' })));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setOcupado(false);
    }
  };

  const firmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consulta || !documento || !p12 || !clave || ocupado) return;
    setOcupado(true);
    setError('');
    try {
      const { firmarPdfConP12 } = await import('../../../shared/utils/firmarPdf');
      const codigo = consulta.documento.codigo;
      const pdf = await firmarPdfConP12(documento, p12, clave, `Acta ${codigo} — ${consulta.rol}`, {
        posicion: POSICION_SELLO[consulta.rol],
        qrUrl: urlVerificacionActa(consulta.documento.codigo_verificacion),
      });
      const datos = new FormData();
      datos.append('cedula', cedula);
      datos.append('file', new Blob([pdf as BlobPart], { type: 'application/pdf' }), `${codigo}.pdf`);
      await pedir(`${token}/firmar`, { body: datos });
      // Copia firmada para quien acaba de firmar.
      setVistaUrl(URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' })));
      setFirmado(true);
    } catch (err) {
      setError((err as Error).message || 'No se pudo firmar el acta.');
    } finally {
      setOcupado(false);
      setClave('');
    }
  };

  const paso = consulta && PASOS_ACTA.find((p) => p.rol === consulta.rol);

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-8">
      <div className="mx-auto w-full max-w-3xl space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <img src={logoCentro} alt="Centro de Metrología del Ejército" className="h-12 w-auto" />
          <div>
            <h1 className="text-lg font-bold text-slate-800">Firma de acta de entrega-recepción</h1>
            <p className="text-xs text-slate-500">Centro de Metrología del Ejército</p>
          </div>
        </div>

        {error && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {firmado ? (
          <div className="space-y-3 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
            <p className="font-semibold text-slate-800">Su firma quedó registrada.</p>
            <a href={vistaUrl} download={`${consulta?.documento.codigo}.pdf`} className="text-sm text-blue-600 hover:underline">
              Descargar mi copia del acta
            </a>
            <p className="text-xs text-slate-400">Ya puede cerrar esta página. El enlace no vuelve a funcionar.</p>
          </div>
        ) : !consulta ? (
          <form onSubmit={ingresar} className="mx-auto max-w-sm space-y-3">
            <div>
              <label className={labelCls} htmlFor="pub-cedula">Su número de cédula *</label>
              <input id="pub-cedula" className={inputCls} inputMode="numeric" autoComplete="off" maxLength={20} value={cedula} onChange={(e) => setCedula(e.target.value)} required />
            </div>
            <button type="submit" disabled={ocupado || !cedula.trim()} className={`${btnPrimarioCls} w-full justify-center`}>
              {ocupado && <Loader2 className="h-4 w-4 animate-spin" />} Ver el acta
            </button>
          </form>
        ) : (
          <form onSubmit={firmar} className="space-y-4">
            <p className="text-sm text-slate-600">
              <strong>{paso && nombreCompleto(consulta.documento[paso.campo])}</strong>, usted firma el acta{' '}
              <strong>{consulta.documento.codigo}</strong> como <strong>«{paso?.titulo}»</strong>. Revise el documento antes de firmar.
            </p>
            <iframe src={vistaUrl} title={`Acta ${consulta.documento.codigo}`} className="h-96 w-full rounded-md border border-slate-200" />
            <a href={vistaUrl} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline">
              Abrir el documento en otra pestaña
            </a>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <span className={labelCls}>Certificado (.p12) *</span>
                <SelectorArchivo
                  archivo={p12}
                  onChange={setP12}
                  accept=".p12,.pfx"
                  texto="Elegir certificado"
                  className="mt-1"
                  required
                />
              </div>
              <div>
                <label className={labelCls} htmlFor="pub-clave">Contraseña del certificado *</label>
                <input id="pub-clave" type="password" autoComplete="off" className={inputCls} value={clave} onChange={(e) => setClave(e.target.value)} required />
              </div>
            </div>
            <p className="text-xs text-slate-400">El certificado y la contraseña no se envían al servidor.</p>
            <div className="flex justify-end">
              <button type="submit" disabled={!p12 || !clave || ocupado} className={btnPrimarioCls}>
                {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />} Firmar
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
