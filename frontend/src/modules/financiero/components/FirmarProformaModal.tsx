// Firma electrónica de la proforma. La firma se calcula en este navegador con
// el .p12 del firmante (ni el archivo ni la clave viajan al servidor). El
// firmante ve el PDF y elige dónde va su sello, con el QR del centro; se le
// propone el hueco que le corresponde en el formato.

import { Suspense, lazy, useEffect, useState } from 'react';
import { FileSignature, Loader2, X } from 'lucide-react';
import api from '../../../core/api/axios';
import {
  generarProformaPdf,
  type ProformaPdfDatos,
  type RolFirmaProforma,
} from '../../../shared/utils/proformaPdf';
import { inputCls, labelCls } from '../pages/financieroUtils';
import type { PosicionFirma } from '../../../shared/components/organisms/SelectorPosicionFirma';

const SelectorPosicionFirma = lazy(
  () => import('../../../shared/components/organisms/SelectorPosicionFirma'),
);

export const ROL_FIRMA_LABEL: Record<RolFirmaProforma, string> = {
  SERVICIO_CLIENTE: 'Servicio al Cliente',
  JEFE_SEC: 'Jefe del SEC y REM',
};

export default function FirmarProformaModal({
  proformaId,
  version,
  rol,
  codigoVerificacion,
  firmante,
  yaFirmada,
  datos,
  onClose,
  onFirmada,
}: {
  proformaId: number;
  /** updatedAt de la proforma: el servidor rechaza la firma si cambió. */
  version: string;
  rol: RolFirmaProforma;
  codigoVerificacion: string;
  firmante: string;
  /** Si ya hay una firma, se firma sobre ese PDF y no sobre uno nuevo. */
  yaFirmada: boolean;
  datos: ProformaPdfDatos;
  onClose: () => void;
  onFirmada: () => Promise<unknown>;
}) {
  const [p12, setP12] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [firmando, setFirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [documento, setDocumento] = useState<Uint8Array | null>(null);
  const [posicion, setPosicion] = useState<PosicionFirma | null>(null);
  const [tamanoSello, setTamanoSello] = useState<{ ancho: number; alto: number } | null>(null);
  const qrUrl = `${window.location.origin}/verificar-proforma/${codigoVerificacion}`;

  // Se prepara una sola vez, al abrir: el PDF a firmar y la posición propuesta.
  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        let propuesta: PosicionFirma | undefined;
        // Se arma aunque ya esté firmada: de aquí sale la posición propuesta.
        let pdf = await generarProformaPdf(datos, (p) => (propuesta = p[rol]));
        if (yaFirmada) {
          const res = await api.get(`/facturacion/proformas/${proformaId}/pdf-firmado`, {
            responseType: 'arraybuffer',
          });
          pdf = new Uint8Array(res.data as ArrayBuffer);
        }
        const { construirAparienciaSello } = await import(
          '../../../shared/utils/firma-pdf/crearAparienciaSello'
        );
        const sello = construirAparienciaSello({
          etiqueta: 'Firmado electrónicamente por:',
          nombre: firmante,
          qrUrl,
        });
        if (cancelado) return;
        const ancho = (propuesta!.alto * sello.ancho) / sello.alto;
        setTamanoSello({ ancho: sello.ancho, alto: sello.alto });
        setPosicion({ ...propuesta!, ancho, x: propuesta!.x + (propuesta!.ancho - ancho) / 2 });
        setDocumento(pdf);
      } catch {
        if (!cancelado) setError('No se pudo preparar el PDF para firmar.');
      }
    })();
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const firmar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p12 || !clave || !documento || !posicion) return;
    setFirmando(true);
    setError(null);
    try {
      const { firmarPdfConP12 } = await import('../../../shared/utils/firmarPdf');
      const firmado = await firmarPdfConP12(
        documento,
        p12,
        clave,
        `Proforma ${datos.numero} - ${ROL_FIRMA_LABEL[rol]}`,
        { posicion, qrUrl },
      );
      const fd = new FormData();
      fd.append('rol', rol);
      fd.append('version', version);
      fd.append(
        'file',
        new Blob([firmado as BlobPart], { type: 'application/pdf' }),
        `${datos.numero}.pdf`,
      );
      await api.post(`/facturacion/proformas/${proformaId}/firmar`, fd);
      await onFirmada();
      onClose();
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { message?: string } }; message?: string };
      setError(
        apiErr.response?.data?.message || apiErr.message || 'No se pudo firmar la proforma.',
      );
      setFirmando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
      <form
        onSubmit={(e) => void firmar(e)}
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-white shadow-lg"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <FileSignature className="h-4 w-4" /> Firmar como {ROL_FIRMA_LABEL[rol]}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={firmando}
            aria-label="Cerrar"
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 p-5">
          <p className="text-sm text-muted-foreground">
            Debe usar el certificado de <strong>{firmante}</strong>. El archivo y la
            contraseña no salen de este computador.
          </p>
          <div>
            <label className={labelCls} htmlFor="proforma-p12">
              Certificado (.p12)
            </label>
            <input
              id="proforma-p12"
              type="file"
              accept=".p12,.pfx"
              disabled={firmando}
              onChange={(e) => setP12(e.target.files?.[0] ?? null)}
              className="block w-full text-sm"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="proforma-clave">
              Contraseña del certificado
            </label>
            <input
              id="proforma-clave"
              type="password"
              autoComplete="off"
              value={clave}
              disabled={firmando}
              onChange={(e) => setClave(e.target.value)}
              className={`${inputCls} w-full`}
            />
          </div>
          {documento ? (
            <Suspense fallback={<p className="text-sm text-muted-foreground">Cargando visor…</p>}>
              <SelectorPosicionFirma
                pdfBytes={documento}
                posicionActual={posicion}
                onSeleccionar={setPosicion}
                tamanoSello={tamanoSello}
              />
            </Suspense>
          ) : (
            !error && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Preparando el documento…
              </p>
            )
          )}
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={firmando}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-muted-foreground hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={firmando || !p12 || !clave || !documento || !posicion}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {firmando ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileSignature className="h-4 w-4" />
              )}
              Firmar
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
