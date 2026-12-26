import { useEffect, useState } from 'react';
import { Loader2, PenLine } from 'lucide-react';
import api from '../../../core/api/axios';
import { Modal } from '../../../shared/components/molecules/Modal';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { useToast } from '../../../shared/components/molecules/Toast';
import SelectorArchivo from '../../../shared/components/molecules/SelectorArchivo';
import { btnPrimarioCls, btnSecundarioCls, inputCls, labelCls } from '../inventarioUtils';
import { RolFirmaActa, urlVerificacionActa } from '../actas';
import { POSICION_SELLO } from '../actaEntregaPdf';

/**
 * Firma electrónica de un acta de entrega (consumibles o bienes). El archivo
 * .p12 y la contraseña no salen del navegador: se firma aquí y solo se sube el
 * PDF ya firmado.
 */
export default function FirmarEntregaModal({
  codigo,
  codigoVerificacion,
  rol,
  /** Devuelve el documento a firmar: el recién generado o el ya firmado. */
  obtenerDocumento,
  urlFirmar,
  mensajeExito,
  onFirmado,
  onClose,
}: {
  codigo: string;
  codigoVerificacion: string;
  rol: RolFirmaActa;
  obtenerDocumento: () => Promise<Uint8Array>;
  urlFirmar: string;
  mensajeExito: string;
  onFirmado: () => void;
  onClose: () => void;
}) {
  const { alert } = useAlert();
  const { toast } = useToast();
  const [documento, setDocumento] = useState<Uint8Array | null>(null);
  const [vistaUrl, setVistaUrl] = useState<string | null>(null);
  const [p12, setP12] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [firmando, setFirmando] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');

  useEffect(() => {
    let url: string | null = null;
    let vigente = true;
    (async () => {
      try {
        const bytes = await obtenerDocumento();
        if (!vigente) return;
        url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
        setDocumento(bytes);
        setVistaUrl(url);
      } catch {
        if (vigente) setErrorCarga('No se pudo preparar el documento.');
      }
    })();
    return () => {
      vigente = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [urlFirmar]);

  const firmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!documento || !p12 || !clave || firmando) return;
    setFirmando(true);
    try {
      // Se carga solo al firmar: las librerías de firma son pesadas.
      const { firmarPdfConP12 } = await import('../../../shared/utils/firmarPdf');
      const firmado = await firmarPdfConP12(documento, p12, clave, `Acta ${codigo} — ${rol}`, {
        posicion: POSICION_SELLO[rol],
        qrUrl: urlVerificacionActa(codigoVerificacion),
      });
      const datos = new FormData();
      datos.append('file', new Blob([firmado as BlobPart], { type: 'application/pdf' }), `${codigo}.pdf`);
      await api.post(urlFirmar, datos);
      toast({ message: mensajeExito });
      onFirmado();
      onClose();
    } catch (err: unknown) {
      const e2 = err as { response?: { data?: { message?: string } }; message?: string };
      await alert({ message: e2.response?.data?.message || e2.message || 'No se pudo firmar el acta.' });
    } finally {
      setFirmando(false);
      setClave('');
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Firmar acta ${codigo}`}>
      <form onSubmit={firmar} className="space-y-4">
        <p className="text-sm text-slate-600">Revise el documento antes de firmar.</p>
        {errorCarga ? (
          <p className="text-sm text-red-600">{errorCarga}</p>
        ) : vistaUrl ? (
          <>
            <iframe src={vistaUrl} title={`Acta ${codigo}`} className="h-80 w-full rounded-md border border-slate-200" />
            <a href={vistaUrl} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline">
              Abrir el documento en otra pestaña
            </a>
          </>
        ) : (
          <div className="flex h-24 items-center justify-center text-slate-400">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Preparando documento…
          </div>
        )}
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
            <label className={labelCls} htmlFor="acta-clave">Contraseña del certificado *</label>
            <input id="acta-clave" type="password" autoComplete="off" className={inputCls} value={clave} onChange={(e) => setClave(e.target.value)} required />
          </div>
        </div>
        <p className="text-xs text-slate-400">El certificado y la contraseña no se envían al servidor.</p>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecundarioCls}>Cancelar</button>
          <button type="submit" disabled={!documento || !p12 || !clave || firmando} className={btnPrimarioCls}>
            {firmando ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenLine className="h-4 w-4" />}
            Firmar
          </button>
        </div>
      </form>
    </Modal>
  );
}
