import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileSignature, Loader2, Upload, X, XCircle, Eye, EyeOff } from 'lucide-react';
import { cn } from '../../../shared/utils/utils';
import { FirmaPdfError } from '../../../shared/utils/FirmaPdfError';
import {
  MENSAJE_PDF_CIFRADO_Y_FIRMADO,
  pdfEstaCifrado,
  pdfTieneFirmaDigital,
} from '../../../shared/utils/firma-pdf/pdfEstaCifrado';
import ErrorBoundary from '../../../shared/components/molecules/ErrorBoundary';
import { useToast } from '../../../shared/components/molecules/Toast';
import type { PosicionFirma } from '../../../shared/components/organisms/SelectorPosicionFirma';

// Carga diferida: pdfjs-dist (~350KB + worker) solo se descarga cuando
// alguien realmente abre el paso de "elegir posición de firma".
const SelectorPosicionFirma = lazy(
  () => import('../../../shared/components/organisms/SelectorPosicionFirma'),
);

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** ID del EquipoRecepcion — se usa para el camino de rechazo (transición de estado normal). */
  recepcionId: number | null;
  /** ID del Certificado cuyo PDF hay que descargar, firmar y volver a subir. */
  certificadoId: number | null;
  /** Técnico, Jefe y Director firman el mismo PDF (reporte + certificado
   * combinados en un solo documento) — este valor solo decide qué etiqueta
   * usa la descarga/subida en el backend, no cambia qué archivo se firma. */
  tipoDocumento: 'reporte' | 'certificado';
  tituloAccion: string;
  onSuccess: () => void;
}

type Accion = 'FIRMAR' | 'RECHAZAR';
type Paso = 'idle' | 'firmando' | 'subiendo';

const API_BASE = import.meta.env.VITE_API_URL;

const PASO_LABEL: Record<Paso, string> = {
  idle: '',
  firmando: 'Firmando con su certificado…',
  subiendo: 'Subiendo documento firmado…',
};

export default function FirmarDigitalModal({
  isOpen,
  onClose,
  recepcionId,
  certificadoId,
  tipoDocumento,
  tituloAccion,
  onSuccess,
}: Props) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [accion, setAccion] = useState<Accion | null>(null);
  const [pdfDescargado, setPdfDescargado] = useState<Uint8Array | null>(null);
  const [cargandoPdf, setCargandoPdf] = useState(false);
  // El PDF venía cifrado (protegido con restricciones): se le quita al firmar.
  const [avisoCifrado, setAvisoCifrado] = useState(false);
  const [posicionFirma, setPosicionFirma] = useState<PosicionFirma | null>(null);
  // Código público del certificado — si se consigue, el sello incluye un QR
  // que apunta a /verificar/:codigo. Es un extra visual: si esta petición
  // falla, se firma igual, solo que sin QR (ver el catch silencioso abajo).
  const [codigoVerificacion, setCodigoVerificacion] = useState<string | null>(null);
  // Firmas ya puestas en la etapa actual, sin enviar a la siguiente.
  const [firmasPuestas, setFirmasPuestas] = useState(0);
  const { toast } = useToast();
  const [p12File, setP12File] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [verPassword, setVerPassword] = useState(false);
  const [tamanoSello, setTamanoSello] = useState<{ ancho: number; alto: number } | null>(null);
  const [observaciones, setObservaciones] = useState('');
  const [paso, setPaso] = useState<Paso>('idle');
  const [error, setError] = useState<string | null>(null);

  const enviando = paso !== 'idle';

  // Recalcula el tamaño real del recuadro de vista previa: usa el nombre del
  // certificado si ya se pudo leer (archivo + contraseña correctos) o el
  // texto de respaldo que usará la firma real si todavía no, e incluye el QR
  // cuando hay código de verificación disponible — igual que al firmar de verdad.
  useEffect(() => {
    if (accion !== 'FIRMAR') return;
    let cancelado = false;
    (async () => {
      let nombre: string | null = null;
      if (p12File && password.length > 0) {
        try {
          const { extraerTitularCertificado } = await import(
            '../../../shared/utils/firmarPdf'
          );
          const buffer = Buffer.from(new Uint8Array(await p12File.arrayBuffer()));
          nombre = extraerTitularCertificado(buffer, password);
        } catch {
          nombre = null;
        }
      }
      if (cancelado) return;
      try {
        const { construirAparienciaSello } = await import(
          '../../../shared/utils/firma-pdf/crearAparienciaSello'
        );
        const qrUrl = codigoVerificacion
          ? `${window.location.origin}/verificar/${codigoVerificacion}`
          : undefined;
        const { ancho, alto } = construirAparienciaSello({
          etiqueta: 'Firmado electrónicamente por:',
          nombre: nombre ?? 'Titular del certificado',
          qrUrl,
        });
        if (!cancelado) setTamanoSello({ ancho, alto });
      } catch {
        if (!cancelado) setTamanoSello(null);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [accion, p12File, password, codigoVerificacion]);

  // Al elegir "Firmar digitalmente" se descarga el PDF actual una sola vez,
  // para poder mostrarlo y que el usuario elija dónde va el sello.
  useEffect(() => {
    if (accion !== 'FIRMAR' || pdfDescargado || !certificadoId) return;
    let cancelado = false;
    setCargandoPdf(true);
    setError(null);
    (async () => {
      const token = localStorage.getItem('token');
      try {
        const res = await fetch(
          `${API_BASE}/certificados/download/${certificadoId}?tipo=${tipoDocumento}`,
          // Siempre la versión actual: tras una firma el documento cambia.
          { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' },
        );
        if (!res.ok) throw new Error('No se pudo descargar el documento a firmar.');
        const bytes = new Uint8Array(await res.arrayBuffer());
        // Un PDF cifrado se firma quitándole el cifrado (ver descifrarPdf.ts).
        // Solo se frena aquí el que ya trae una firma: no se puede reescribir
        // sin invalidarla, y es mejor avisar ya que después de pedir el .p12.
        const cifrado = pdfEstaCifrado(bytes);
        if (cifrado && pdfTieneFirmaDigital(bytes)) {
          throw new Error(MENSAJE_PDF_CIFRADO_Y_FIRMADO);
        }
        if (!cancelado) {
          setAvisoCifrado(cifrado);
          setPdfDescargado(bytes);
        }
      } catch (err) {
        if (!cancelado) {
          setError(err instanceof Error ? err.message : 'No se pudo descargar el documento.');
        }
      } finally {
        if (!cancelado) setCargandoPdf(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [accion, certificadoId, pdfDescargado, tipoDocumento]);

  // Efecto aparte (con su propia bandera de cancelación): si viviera en el
  // mismo efecto que la descarga del PDF, el `setPdfDescargado` de arriba
  // dispara un re-render que reinicia ESE efecto — y su limpieza marca
  // `cancelado = true` antes de que esta petición alcance a resolver, así
  // que el código de verificación nunca llegaba a guardarse (bug real: el
  // sello salía siempre sin QR). No bloquea la firma si falla.
  useEffect(() => {
    if (!isOpen || codigoVerificacion || !certificadoId) return;
    let cancelado = false;
    (async () => {
      const token = localStorage.getItem('token');
      try {
        const res = await fetch(`${API_BASE}/certificados/${certificadoId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelado) {
            setCodigoVerificacion(data.codigo_verificacion ?? null);
            setFirmasPuestas(data.firmas_en_etapa ?? 0);
          }
        }
      } catch {
        // silencioso a propósito — ver comentario arriba
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [isOpen, certificadoId, codigoVerificacion]);

  const resetYcerrar = () => {
    setAccion(null);
    setPdfDescargado(null);
    setCargandoPdf(false);
    setAvisoCifrado(false);
    setPosicionFirma(null);
    setCodigoVerificacion(null);
    setFirmasPuestas(0);
    setP12File(null);
    setPassword('');
    setTamanoSello(null);
    setObservaciones('');
    setPaso('idle');
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    onClose();
  };

  const handleRechazar = async () => {
    if (!recepcionId) return;
    const token = localStorage.getItem('token');
    const res = await fetch(
      `${API_BASE}/recepcion-equipos/${recepcionId}/transicion-estado`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          accion: 'RECHAZAR',
          observaciones: observaciones.trim(),
        }),
      },
    );
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(err?.message || `Error HTTP ${res.status}`);
    }
  };

  const handleFirmar = async (seguir: boolean) => {
    if (!certificadoId || !pdfDescargado || !p12File || !posicionFirma) return;
    const token = localStorage.getItem('token');

    setPaso('firmando');
    // Carga diferida: las librerías de firma (~350KB) solo se descargan
    // cuando alguien realmente va a firmar, no en el bundle principal.
    const { firmarPdfConP12 } = await import('../../../shared/utils/firmarPdf');
    const qrUrl = codigoVerificacion
      ? `${window.location.origin}/verificar/${codigoVerificacion}`
      : undefined;
    const pdfFirmado = await firmarPdfConP12(
      pdfDescargado,
      p12File,
      password,
      tituloAccion,
      { posicion: posicionFirma, qrUrl },
    );

    setPaso('subiendo');
    const formData = new FormData();
    formData.append(
      'file',
      new Blob([pdfFirmado], { type: 'application/pdf' }),
      `${tipoDocumento}_firmado.pdf`,
    );
    formData.append('seguir', String(seguir));
    const resSubida = await fetch(
      `${API_BASE}/certificados/${certificadoId}/firmar`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      },
    );
    if (!resSubida.ok) {
      const err = await resSubida.json().catch(() => null);
      throw new Error(err?.message || `Error HTTP ${resSubida.status}`);
    }
    return (await resSubida.json()) as { completa: boolean; firmas_en_etapa: number };
  };

  const terminarSinMasFirmas = async () => {
    setError(null);
    setPaso('subiendo');
    try {
      const res = await fetch(`${API_BASE}/certificados/${certificadoId}/terminar-firmas`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.message || `Error HTTP ${res.status}`);
      }
      queryClient.invalidateQueries({ queryKey: ['bandeja-trabajo'] });
      onSuccess();
      resetYcerrar();
    } catch (err) {
      setPaso('idle');
      setError(err instanceof Error ? err.message : 'Ocurrió un error inesperado.');
    }
  };

  const ejecutar = async (seguir: boolean) => {
    setError(null);

    try {
      if (accion === 'RECHAZAR') {
        setPaso('subiendo');
        await handleRechazar();
      } else if (accion === 'FIRMAR') {
        const firmado = await handleFirmar(seguir);
        // "Firmar y agregar otra": se queda abierto con el documento ya
        // firmado, para poner la siguiente sin volver a cargar el .p12.
        if (firmado && !firmado.completa) {
          setFirmasPuestas(firmado.firmas_en_etapa);
          setPdfDescargado(null);
          setPosicionFirma(null);
          setPaso('idle');
          queryClient.invalidateQueries({ queryKey: ['bandeja-trabajo'] });
          toast({ message: 'Firma registrada. Coloque la siguiente.' });
          return;
        }
      } else {
        return;
      }
      queryClient.invalidateQueries({ queryKey: ['bandeja-trabajo'] });
      onSuccess();
      resetYcerrar();
    } catch (err) {
      setPaso('idle');
      setError(
        err instanceof FirmaPdfError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Ocurrió un error inesperado.',
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void ejecutar(false);
  };

  if (!isOpen || !recepcionId) return null;

  const puedeFirmar =
    accion === 'FIRMAR' && p12File && password.length > 0 && !!posicionFirma;
  const puedeRechazar = accion === 'RECHAZAR' && observaciones.trim().length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm bg-black/40 p-4">
      <div
        className={cn(
          'bg-popover text-popover-foreground border border-border rounded-xl shadow-lg w-full relative flex flex-col max-h-[90vh]',
          accion === 'FIRMAR' && pdfDescargado ? 'max-w-2xl' : 'max-w-lg',
        )}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <h2 className="text-lg font-semibold">{tituloAccion}</h2>
          <button
            type="button"
            onClick={resetYcerrar}
            disabled={enviando}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col overflow-hidden">
          <div className="p-6 space-y-4 overflow-y-auto">
            <p className="text-sm text-muted-foreground">
              Va a firmar el <strong>documento</strong> (reporte y
              certificado combinados) con su certificado personal (.p12). El
              archivo y la contraseña no se envían al servidor — la firma se
              calcula en este navegador.
            </p>

            {firmasPuestas > 0 && accion !== 'RECHAZAR' && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-foreground"
              >
                <span>
                  En esta etapa ya hay{' '}
                  <strong>
                    {firmasPuestas === 1 ? '1 firma' : `${firmasPuestas} firmas`}
                  </strong>
                  . Puede poner otra o terminar.
                </span>
                <button
                  type="button"
                  onClick={terminarSinMasFirmas}
                  disabled={enviando}
                  className="rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50"
                >
                  Terminar sin más firmas
                </button>
              </div>
            )}

            <div>
              <label className="mb-2 block text-sm font-medium text-foreground">
                Decisión
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setAccion('FIRMAR')}
                  disabled={enviando}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-lg border-2 p-4 text-sm font-medium transition-colors',
                    accion === 'FIRMAR'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400'
                      : 'border-border text-muted-foreground hover:border-emerald-300 hover:bg-emerald-50/50',
                  )}
                >
                  <FileSignature className="h-5 w-5" />
                  Firmar digitalmente
                </button>
                <button
                  type="button"
                  onClick={() => setAccion('RECHAZAR')}
                  disabled={enviando}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-lg border-2 p-4 text-sm font-medium transition-colors',
                    accion === 'RECHAZAR'
                      ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/20 dark:text-red-400'
                      : 'border-border text-muted-foreground hover:border-red-300 hover:bg-red-50/50',
                  )}
                >
                  <XCircle className="h-5 w-5" />
                  Rechazar
                </button>
              </div>
            </div>

            {accion === 'FIRMAR' && (
              <div className="space-y-4">
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="p12-file"
                      className="mb-1.5 block text-sm font-medium text-foreground"
                    >
                      Certificado (.p12) <span className="text-destructive">*</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={enviando}
                        className="inline-flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground transition-colors hover:bg-accent disabled:opacity-50"
                      >
                        <Upload className="h-4 w-4" />
                        Seleccionar archivo
                      </button>
                      <span className="truncate text-sm text-muted-foreground">
                        {p12File?.name ?? 'Ningún archivo seleccionado'}
                      </span>
                    </div>
                    <input
                      ref={fileInputRef}
                      id="p12-file"
                      type="file"
                      accept=".p12,.pfx"
                      className="hidden"
                      onChange={(e) => setP12File(e.target.files?.[0] ?? null)}
                      disabled={enviando}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="p12-password"
                      className="mb-1.5 block text-sm font-medium text-foreground"
                    >
                      Contraseña del certificado{' '}
                      <span className="text-destructive">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="p12-password"
                        type={verPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        disabled={enviando}
                        className="block w-full rounded-md border border-input bg-background px-3 py-2 pr-10 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      />
                      <button
                        type="button"
                        onClick={() => setVerPassword((v) => !v)}
                        title={
                          verPassword
                            ? 'Ocultar contraseña'
                            : 'Mostrar contraseña'
                        }
                        disabled={enviando}
                        className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {verPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {avisoCifrado && (
                  <div
                    role="status"
                    className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
                  >
                    Este PDF viene protegido (cifrado con restricciones). Se le
                    quitará esa protección automáticamente al firmarlo, para
                    poder colocar el sello; la firma digital protege el
                    documento contra cambios.
                  </div>
                )}

                {cargandoPdf ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground border-t border-border pt-4">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Descargando documento…
                  </div>
                ) : pdfDescargado ? (
                  <div className="border-t border-border pt-4">
                    <ErrorBoundary>
                      <Suspense
                        fallback={
                          <div className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Cargando visor de PDF…
                          </div>
                        }
                      >
                        <SelectorPosicionFirma
                          pdfBytes={pdfDescargado}
                          posicionActual={posicionFirma}
                          onSeleccionar={setPosicionFirma}
                          tamanoSello={tamanoSello}
                        />
                      </Suspense>
                    </ErrorBoundary>
                  </div>
                ) : null}
              </div>
            )}

            {accion === 'RECHAZAR' && (
              <div>
                <label
                  htmlFor="observaciones-rechazo"
                  className="mb-1.5 block text-sm font-medium text-foreground"
                >
                  Observaciones <span className="text-destructive">*</span>
                </label>
                <textarea
                  id="observaciones-rechazo"
                  rows={4}
                  placeholder="Indique el motivo del rechazo..."
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  disabled={enviando}
                  className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring placeholder:text-muted-foreground resize-none disabled:opacity-50"
                />
              </div>
            )}

            {error && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 rounded-b-xl bg-muted/30 p-4 border-t border-border shrink-0">
            <button
              type="button"
              onClick={resetYcerrar}
              disabled={enviando}
              className="inline-flex items-center justify-center rounded-md bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary/80 disabled:opacity-50"
            >
              Cancelar
            </button>
            {accion === 'FIRMAR' && (
              <button
                type="button"
                onClick={() => void ejecutar(true)}
                disabled={enviando || !puedeFirmar}
                className="inline-flex items-center justify-center rounded-md border border-emerald-600 px-4 py-2 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-50 disabled:pointer-events-none disabled:opacity-50 dark:text-emerald-400 dark:hover:bg-emerald-950/20"
              >
                Firmar y agregar otra
              </button>
            )}
            <button
              type="submit"
              disabled={enviando || !(puedeFirmar || puedeRechazar)}
              className={cn(
                'inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors disabled:pointer-events-none disabled:opacity-50',
                accion === 'FIRMAR'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : accion === 'RECHAZAR'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-primary',
              )}
            >
              {enviando ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {PASO_LABEL[paso]}
                </>
              ) : accion === 'FIRMAR' ? (
                <>
                  <FileSignature className="h-4 w-4" />
                  Firmar y terminar
                </>
              ) : accion === 'RECHAZAR' ? (
                <>
                  <XCircle className="h-4 w-4" />
                  Rechazar
                </>
              ) : (
                'Confirmar'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
