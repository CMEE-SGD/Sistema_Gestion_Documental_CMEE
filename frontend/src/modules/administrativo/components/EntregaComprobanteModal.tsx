import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  X,
  Loader2,
  CheckCircle,
  XCircle,
  Upload,
  FileText,
  ExternalLink,
  ClipboardList,
  Printer,
} from 'lucide-react';
import { cn } from '../../../shared/utils/utils';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import SelectorArchivo from '../../../shared/components/molecules/SelectorArchivo';
import { useToast } from '../../../shared/components/molecules/Toast';
import {
  generarNotaEntregaPdf,
  mostrarPdf,
  prepararVentanaPdf,
  type NotaEntregaPdfDatos,
} from '../../../shared/utils/notaEntregaPdf';
import NotaEntregaModal, { useNotaEntrega } from './NotaEntregaModal';
import { descargarNotaFirmada, useFirmasNota } from './FirmaNotaEntrega';
import AvisoDatosCliente from '../../../shared/components/atoms/AvisoDatosCliente';
import FirmasEntrega, { useFirmasEntrega } from './FirmasEntrega';

interface ComprobanteActual {
  ruta?: string | null;
  nombre?: string | null;
  monto?: number | string | null;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Equipo que se está entregando (id de la recepción). */
  recepcionId: number | null;
  /** Orden a la que pertenece el equipo (el comprobante es por orden). */
  ordenId: number | null;
  ordenFisica?: string;
  comprobanteActual?: ComprobanteActual | null;
  /** Cliente militar: no se cobra ni se factura (la orden queda sin costo). */
  clienteMilitar?: boolean;
  onSuccess: () => void;
}

type CondicionPago = 'CONTADO' | 'CREDITO';

const API_BASE = (import.meta as any).env.VITE_API_URL;

export default function EntregaComprobanteModal({
  isOpen,
  onClose,
  recepcionId,
  ordenId,
  ordenFisica,
  comprobanteActual,
  clienteMilitar = false,
  onSuccess,
}: Props) {
  const queryClient = useQueryClient();
  const { alert } = useAlert();
  const { toast } = useToast();

  const [accion, setAccion] = useState<'APROBAR' | 'RECHAZAR' | null>(null);
  const [observaciones, setObservaciones] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [monto, setMonto] = useState<string>(
    comprobanteActual?.monto != null ? String(comprobanteActual.monto) : '',
  );

  // Condición de pago al entregar: paga al retirar (contado) o después (crédito).
  // Los clientes militares no pagan: la orden queda sin costo.
  const [condicion, setCondicion] = useState<CondicionPago>('CONTADO');
  // Pago pendiente: el Director aprueba el plazo antes de que la orden finalice.
  // Desde 60 días se adjuntan además la solicitud escrita y la orden de compra.
  const [plazo, setPlazo] = useState(30);
  const [solicitud, setSolicitud] = useState<File | null>(null);
  const [ordenCompra, setOrdenCompra] = useState<File | null>(null);
  const [ordenCompraNumero, setOrdenCompraNumero] = useState('');

  const tieneComprobante = !!comprobanteActual?.ruta;
  const montoValido = Number(monto) > 0;
  const pideComprobante = !clienteMilitar && condicion === 'CONTADO';
  const pagoPendiente = !clienteMilitar && condicion === 'CREDITO';

  // Nota de entrega (formato AC1.2.F2-1): obligatoria para entregar. Se llena
  // en una ventana aparte y se imprime para la firma del cliente.
  const [notaAbierta, setNotaAbierta] = useState(false);
  const { data: notaInfo, isLoading: cargandoNota } = useNotaEntrega(
    ordenId,
    isOpen && accion === 'APROBAR',
  );
  const notaGuardada = !!notaInfo?.nota;
  const { data: firmasNota } = useFirmasNota(ordenId, isOpen && accion === 'APROBAR');
  const notaFirmada = !!firmasNota?.firmas.length;
  // Para entregar, la proforma, la orden y la nota deben estar firmadas.
  const { data: documentos } = useFirmasEntrega(ordenId, isOpen && accion === 'APROBAR');
  const faltanFirmas = !documentos || documentos.some((d) => d.faltan.length > 0);
  const creditoAprobado = notaInfo?.credito_aprobado ?? null;
  const solicitudPendiente = notaInfo?.solicitud_pendiente ?? null;
  const solicitudRechazada = notaInfo?.solicitud_rechazada ?? null;
  const necesitaAutorizacion = pagoPendiente && (creditoAprobado ?? 0) < plazo;
  const pideAdjuntos = necesitaAutorizacion && plazo > 30;
  const faltaPago =
    (pideComprobante && ((!file && !tieneComprobante) || !montoValido)) ||
    (necesitaAutorizacion && solicitudPendiente != null) ||
    (pideAdjuntos && (!solicitud || !ordenCompra));

  const imprimirNota = async () => {
    if (!notaInfo?.nota) return;
    const ventana = prepararVentanaPdf();
    try {
      const bytes = notaFirmada
        ? await descargarNotaFirmada(ordenId!)
        : await generarNotaEntregaPdf(notaInfo.nota as unknown as NotaEntregaPdfDatos);
      mostrarPdf(bytes, `nota-de-entrega-${notaInfo.nota.numero}.pdf`, ventana);
    } catch {
      ventana?.close();
      await alert({ message: 'No se pudo generar el PDF de la nota de entrega.' });
    }
  };

  // El modal permanece montado (solo alterna isOpen), así que reiniciamos el
  // formulario cada vez que se abre para una orden/equipo distinto.
  useEffect(() => {
    if (isOpen) {
      setAccion(null);
      setObservaciones('');
      setNotaAbierta(false);
      setFile(null);
      setMonto(
        comprobanteActual?.monto != null ? String(comprobanteActual.monto) : '',
      );
      setCondicion('CONTADO');
      setPlazo(30);
      setSolicitud(null);
      setOrdenCompra(null);
      setOrdenCompraNumero('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, recepcionId]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!ordenId || !accion) return;
      const token = localStorage.getItem('token');

      // 1) Si se entrega, primero se sube/actualiza el comprobante + monto
      //    (la entrega es por orden, así que el comprobante también).
      if (accion === 'APROBAR') {
        if (!notaGuardada) {
          throw { message: 'Llene la nota de entrega antes de entregar la orden.' };
        }
      }
      if (accion === 'APROBAR' && pideComprobante) {
        if (!file && !tieneComprobante) {
          throw { message: 'Adjunte la foto o PDF del comprobante de pago.' };
        }
        if (!montoValido) {
          throw { message: 'Ingrese un monto válido (mayor a 0).' };
        }
        const form = new FormData();
        if (file) form.append('comprobante', file);
        form.append('monto', monto);
        const upRes = await fetch(
          `${API_BASE}/recepcion-equipos/orden/${ordenId}/comprobante`,
          {
            method: 'PATCH',
            headers: { Authorization: `Bearer ${token}` },
            body: form,
          },
        );
        if (!upRes.ok) {
          const err = await upRes.json().catch(() => null);
          throw err ?? { message: `Error HTTP ${upRes.status}` };
        }
      }

      // Pago pendiente sin aprobar: no se entrega todavía, se pide al Director.
      if (accion === 'APROBAR' && necesitaAutorizacion) {
        const form = new FormData();
        form.append('orden_trabajo_id', String(ordenId));
        form.append('plazo_dias', String(plazo));
        if (ordenCompraNumero.trim()) form.append('orden_compra_numero', ordenCompraNumero.trim());
        if (pideAdjuntos) {
          form.append('solicitud', solicitud!);
          form.append('orden_compra', ordenCompra!);
        }
        const resSol = await fetch(`${API_BASE}/facturacion/creditos/entrega`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        });
        if (!resSol.ok) {
          const err = await resSol.json().catch(() => null);
          throw err ?? { message: `Error HTTP ${resSol.status}` };
        }
        return { solicitada: true };
      }

      // 2) Entrega (o rechazo) de la ORDEN COMPLETA: finaliza o devuelve todos
      //    los equipos de una vez en el endpoint a nivel orden. El backend
      //    exige que todos estén en "Listo para entrega" antes de entregar.
      const res = await fetch(
        `${API_BASE}/recepcion-equipos/orden/${ordenId}/entregar`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            accion,
            observaciones: observaciones.trim() || undefined,
            ...(accion === 'APROBAR' && !clienteMilitar
              ? {
                  condicion_pago: condicion,
                  ...(condicion === 'CREDITO'
                    ? { plazo_dias: plazo }
                    : {}),
                }
              : {}),
          }),
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw err ?? { message: `Error HTTP ${res.status}` };
      }
      return res.json();
    },
    onSuccess: (res: { solicitada?: boolean } | undefined) => {
      queryClient.invalidateQueries({ queryKey: ['bandeja-trabajo'] });
      queryClient.invalidateQueries({ queryKey: ['nota-entrega', ordenId] });
      toast({
        message: res?.solicitada
          ? 'Enviado al Director. La orden pasará a finalizada con pago pendiente cuando apruebe el plazo.'
          : accion !== 'APROBAR'
            ? 'Orden devuelta a revisión del Director.'
            : clienteMilitar
              ? 'Orden entregada sin costo (cliente militar). No se factura.'
              : condicion === 'CREDITO'
                ? 'Orden entregada con pago pendiente. Se notificó a Financiero para facturar.'
                : 'Orden entregada. Se notificó a Financiero para facturar.',
      });
      onSuccess();
      onClose();
    },
    onError: async (err: unknown) => {
      const apiErr = err as any;
      console.error('Error en entrega:', apiErr);
      await alert({
        message: apiErr?.message || 'Error al registrar la entrega',
      });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accion) return;
    if (accion === 'RECHAZAR' && !observaciones.trim()) return;
    if (accion === 'APROBAR' && !notaGuardada) return;
    if (accion === 'APROBAR' && (faltaPago || faltanFirmas)) return;
    mutation.mutate();
  };

  if (!isOpen || !ordenId) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm bg-black/40">
      <div className="bg-popover text-popover-foreground border border-border rounded-xl shadow-lg w-full max-w-lg relative mx-4 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="text-lg font-semibold">
            Entrega de la orden
            {ordenFisica ? (
              <span className="ml-1 text-muted-foreground">#{ordenFisica}</span>
            ) : null}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="p-6 space-y-4">
            <p className="text-sm text-muted-foreground">
              El receptor de la orden debe llenar la nota de entrega e indicar
              cómo paga el cliente: al retirar (con comprobante) o después
              (pago pendiente, que aprueba antes el Director). Los clientes
              militares no pagan y su orden no se factura.
            </p>

            {/* Decisión */}
            <div>
              <label className="mb-2 block text-sm font-medium text-foreground">
                Decisión
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setAccion('APROBAR')}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-lg border-2 p-4 text-sm font-medium transition-colors',
                    accion === 'APROBAR'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400'
                      : 'border-border text-muted-foreground hover:border-emerald-300 hover:bg-emerald-50/50',
                  )}
                >
                  <CheckCircle className="h-5 w-5" />
                  Marcar Entregado
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccion('RECHAZAR');
                    setObservaciones('');
                  }}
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

            {/* Comprobante + monto (solo al entregar) */}
            {accion === 'APROBAR' && (
              <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-4">
                {/* Nota de entrega */}
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-foreground">
                    Nota de entrega <span className="text-destructive">*</span>
                  </label>
                  {cargandoNota ? (
                    <p className="text-sm text-muted-foreground">Consultando…</p>
                  ) : notaGuardada ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <CheckCircle className="h-4 w-4 text-emerald-600" />
                      <span>
                        Nota N.º <strong>{notaInfo?.nota?.numero}</strong> guardada
                        {documentos?.some((d) => d.tipo === 'NOTA' && d.fisico)
                          ? ' y firmada en físico.'
                          : notaFirmada
                          ? firmasNota!.firmas.length > 1
                            ? ' y firmada por ambas partes.'
                            : ' y firmada por el CMEE.'
                          : ', sin firmas.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setNotaAbierta(true)}
                        className="rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
                      >
                        Ver / editar / firmar
                      </button>
                      <button
                        type="button"
                        onClick={imprimirNota}
                        className="inline-flex items-center gap-1 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
                      >
                        <Printer className="h-3.5 w-3.5" /> Imprimir
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-sm text-amber-700">Falta llenar la nota de entrega.</p>
                      <button
                        type="button"
                        onClick={() => setNotaAbierta(true)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                      >
                        <ClipboardList className="h-4 w-4" /> Llenar nota de entrega
                      </button>
                    </div>
                  )}
                </div>

                <FirmasEntrega documentos={documentos} />

                <AvisoDatosCliente faltan={notaInfo?.datos_faltantes ?? []} />

                {solicitudPendiente != null && (
                  <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    Pago pendiente a {solicitudPendiente} días <strong>esperando al Director</strong>.
                    La orden pasará a finalizada cuando lo apruebe.
                  </p>
                )}
                {solicitudRechazada && (
                  <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
                    El Director rechazó el pago pendiente a {solicitudRechazada.plazo_dias} días
                    {solicitudRechazada.observacion ? `: ${solicitudRechazada.observacion}` : ''}.
                    Cambie el método de pago.
                  </p>
                )}

                {clienteMilitar ? (
                  <div className="rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                    <strong>Cliente militar: sin costo.</strong> No se pide
                    comprobante ni monto y la orden no se factura.
                  </div>
                ) : (
                <>
                <div>
                  <label className="mb-2 block text-sm font-medium text-foreground">
                    Pago del cliente <span className="text-destructive">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      ['CONTADO', 'Pagado al retirar', 'Con comprobante'],
                      ['CREDITO', 'Pago pendiente', 'Paga después'],
                    ] as const).map(([valor, titulo, ayuda]) => (
                      <button
                        key={valor}
                        type="button"
                        onClick={() => setCondicion(valor)}
                        className={cn(
                          'rounded-lg border-2 px-3 py-2 text-left text-sm transition-colors',
                          condicion === valor
                            ? 'border-primary bg-primary/5 text-foreground'
                            : 'border-border text-muted-foreground hover:border-primary/40',
                        )}
                      >
                        <span className="block font-medium">{titulo}</span>
                        <span className="block text-xs">{ayuda}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {condicion === 'CREDITO' ? (
                  <div>
                    <label htmlFor="plazo-pago" className="mb-1.5 block text-sm font-medium text-foreground">
                      Plazo de pago <span className="text-destructive">*</span>
                    </label>
                    <select
                      id="plazo-pago"
                      value={plazo}
                      onChange={(e) => setPlazo(Number(e.target.value))}
                      className="mb-3 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm"
                    >
                      {[30, 60, 90, 120].map((d) => (
                        <option key={d} value={d}>
                          {d} días
                        </option>
                      ))}
                    </select>
                    {!cargandoNota &&
                      (!necesitaAutorizacion ? (
                        <p className="mb-3 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                          Plazo a {creditoAprobado} días ya aprobado por el Director.
                        </p>
                      ) : solicitudPendiente != null ? null : (
                        <div className="mb-3 space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                          <p>
                            Al marcar como entregado se avisa al Director. La orden pasa a finalizada
                            con pago pendiente cuando apruebe el plazo.
                          </p>
                          {pideAdjuntos && (
                            <>
                              <SelectorArchivo archivo={solicitud} onChange={setSolicitud} accept=".pdf,.jpg,.jpeg,.png" texto="Solicitud escrita del cliente *" />
                              <SelectorArchivo archivo={ordenCompra} onChange={setOrdenCompra} accept=".pdf,.jpg,.jpeg,.png" texto="Orden de compra *" />
                              <input
                                type="text"
                                maxLength={100}
                                placeholder="N.º de orden de compra (opcional)"
                                aria-label="Número de orden de compra"
                                value={ordenCompraNumero}
                                onChange={(e) => setOrdenCompraNumero(e.target.value)}
                                className="block w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground"
                              />
                            </>
                          )}
                        </div>
                      ))}
                    <label
                      htmlFor="monto-sin-iva"
                      className="mb-1.5 block text-sm font-medium text-foreground"
                    >
                      Monto sin IVA (USD)
                    </label>
                    <input
                      id="monto-sin-iva"
                      type="text"
                      disabled
                      placeholder="No se ingresa con pago pendiente"
                      className="block w-full cursor-not-allowed rounded-md border border-input bg-muted px-3 py-2 text-sm text-muted-foreground"
                    />
                    <p className="mt-1 text-xs text-muted-foreground">
                      La orden se archiva como "Pago pendiente". El comprobante se
                      sube después desde Archivadas, con "Registrar pago".
                    </p>
                  </div>
                ) : (
                <>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-foreground">
                    Comprobante (foto o PDF){' '}
                    {!tieneComprobante && (
                      <span className="text-destructive">*</span>
                    )}
                  </label>

                  {tieneComprobante && (
                    <div className="mb-2 flex items-center gap-2 text-sm">
                      <FileText className="h-4 w-4 text-primary" />
                      <a
                        href={comprobanteActual?.ruta ?? '#'}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        {comprobanteActual?.nombre || 'Ver comprobante actual'}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}

                  <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-input bg-background px-3 py-2 text-sm text-muted-foreground hover:border-primary/50">
                    <Upload className="h-4 w-4" />
                    {file
                      ? file.name
                      : tieneComprobante
                        ? 'Reemplazar comprobante (opcional)'
                        : 'Seleccionar foto o PDF'}
                    <input
                      type="file"
                      accept="application/pdf,image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>

                <div>
                  <label
                    htmlFor="monto-entrega"
                    className="mb-1.5 block text-sm font-medium text-foreground"
                  >
                    Monto (USD) <span className="text-destructive">*</span>
                  </label>
                  <input
                    id="monto-entrega"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={monto}
                    onChange={(e) => setMonto(e.target.value)}
                    className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring placeholder:text-muted-foreground"
                  />
                  {!montoValido && monto !== '' && (
                    <p className="mt-1 text-xs text-destructive">
                      Ingrese un monto mayor a 0.
                    </p>
                  )}
                </div>
                </>
                )}
                </>
                )}
              </div>
            )}

            {/* Observaciones */}
            {accion === 'RECHAZAR' && (
              <div>
                <label
                  htmlFor="observaciones-entrega"
                  className="mb-1.5 block text-sm font-medium text-foreground"
                >
                  Observaciones <span className="text-destructive">*</span>
                </label>
                <textarea
                  id="observaciones-entrega"
                  rows={4}
                  placeholder="Indique el motivo del rechazo..."
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring placeholder:text-muted-foreground resize-none"
                />
                {!observaciones.trim() && (
                  <p className="mt-1 text-xs text-destructive">
                    Las observaciones son obligatorias al rechazar
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 rounded-b-xl bg-muted/30 p-4 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-md bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary/80"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                !accion ||
                mutation.isPending ||
                (accion === 'APROBAR' && !notaGuardada) ||
                (accion === 'APROBAR' && (faltaPago || faltanFirmas))
              }
              className={cn(
                'inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors disabled:pointer-events-none disabled:opacity-50',
                accion === 'APROBAR'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : accion === 'RECHAZAR'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-primary',
              )}
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Procesando...
                </>
              ) : accion === 'APROBAR' ? (
                <>
                  <CheckCircle className="h-4 w-4" />
                  Marcar Entregado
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

      <NotaEntregaModal
        isOpen={notaAbierta}
        onClose={() => {
          setNotaAbierta(false);
          queryClient.invalidateQueries({ queryKey: ['firmas-entrega', ordenId] });
        }}
        ordenId={ordenId}
        ordenFisica={ordenFisica}
      />
    </div>
  );
}
