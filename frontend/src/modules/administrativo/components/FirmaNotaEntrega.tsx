// Firmas de la nota de entrega: primero quien entrega en el CMEE (aquí, con su
// .p12) y después el cliente, desde un enlace personal. La clave no sale del
// navegador: se firma aquí y solo se sube el PDF.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, FileSignature, Link2, Loader2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import SelectorArchivo from '../../../shared/components/molecules/SelectorArchivo';
import FirmaFisica, { useFirmaFisica } from '../../../shared/components/molecules/FirmaFisica';
import {
  generarNotaEntregaPdf,
  mostrarPdf,
  prepararVentanaPdf,
  type NotaEntregaPdfDatos,
} from '../../../shared/utils/notaEntregaPdf';
import type { PosicionFirma } from '../../../shared/components/organisms/SelectorPosicionFirma';

interface Firma {
  rol: 'CMEE' | 'CLIENTE';
  certificado_titular: string;
  createdAt: string;
}

export function useFirmasNota(ordenId: number | null, activo: boolean) {
  return useQuery({
    enabled: activo && !!ordenId,
    queryKey: ['nota-firmas', ordenId],
    queryFn: async () =>
      (
        await api.get<{ firmas: Firma[]; codigo_verificacion: string | null }>(
          `/recepcion-equipos/orden/${ordenId}/nota-entrega/firmas`,
        )
      ).data,
  });
}

/** El PDF con las firmas puestas (la última contiene las anteriores). */
export async function descargarNotaFirmada(ordenId: number) {
  const res = await api.get(`/recepcion-equipos/orden/${ordenId}/nota-entrega/pdf-firmado`, {
    responseType: 'arraybuffer',
  });
  return new Uint8Array(res.data as ArrayBuffer);
}

const botonCls =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-60';

export default function FirmaNotaEntrega({
  ordenId,
  nota,
  soloLectura = false,
}: {
  ordenId: number;
  nota: NotaEntregaPdfDatos;
  /** Muestra quién firmó y deja ver el PDF, sin firmar ni generar enlaces. */
  soloLectura?: boolean;
}) {
  const { alert } = useAlert();
  const cache = useQueryClient();
  const { data: estado } = useFirmasNota(ordenId, true);
  const [p12, setP12] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [enlace, setEnlace] = useState('');
  const [copiado, setCopiado] = useState(false);
  const { data: fisica } = useFirmaFisica('nota', ordenId);

  if (!estado) return null;
  const cmee = estado.firmas.find((f) => f.rol === 'CMEE');
  const cliente = estado.firmas.find((f) => f.rol === 'CLIENTE');

  const mensaje = (e: unknown, porDefecto: string) => {
    const err = e as { response?: { data?: { message?: string } }; message?: string };
    return err.response?.data?.message || err.message || porDefecto;
  };

  const firmar = async () => {
    if (!p12 || !clave) return;
    setOcupado(true);
    try {
      let posicion: PosicionFirma | undefined;
      const pdf = await generarNotaEntregaPdf(nota, (p) => (posicion = p.CMEE));
      const { firmarPdfConP12 } = await import('../../../shared/utils/firmarPdf');
      const firmado = await firmarPdfConP12(pdf, p12, clave, `Nota ${nota.numero} - Entrega CMEE`, {
        posicion: posicion!,
        qrUrl: `${window.location.origin}/verificar-orden/${estado.codigo_verificacion}`,
      });
      const fd = new FormData();
      fd.append('file', new Blob([firmado as BlobPart], { type: 'application/pdf' }), `${nota.numero}.pdf`);
      await api.post(`/recepcion-equipos/orden/${ordenId}/nota-entrega/firmar`, fd);
      await cache.invalidateQueries({ queryKey: ['nota-firmas', ordenId] });
      setP12(null);
    } catch (e) {
      await alert({ message: mensaje(e, 'No se pudo firmar la nota.') });
    } finally {
      setClave('');
      setOcupado(false);
    }
  };

  const generarEnlace = async () => {
    setOcupado(true);
    try {
      const res = await api.post<{ token: string }>(
        `/recepcion-equipos/orden/${ordenId}/nota-entrega/enlace-firma`,
      );
      setEnlace(`${window.location.origin}/firmar-nota/${res.data.token}`);
      setCopiado(false);
    } catch (e) {
      await alert({ message: mensaje(e, 'No se pudo generar el enlace.') });
    } finally {
      setOcupado(false);
    }
  };

  const verFirmado = async () => {
    const ventana = prepararVentanaPdf();
    try {
      mostrarPdf(await descargarNotaFirmada(ordenId), `nota-de-entrega-${nota.numero}.pdf`, ventana);
    } catch (e) {
      ventana?.close();
      await alert({ message: mensaje(e, 'No se pudo abrir la nota firmada.') });
    }
  };

  const linea = (titulo: string, f?: Firma) => (
    <li>
      {titulo}:{' '}
      {f ? (
        <span className="text-emerald-700">
          firmado por {f.certificado_titular} ({new Date(f.createdAt).toLocaleString('es-EC')})
        </span>
      ) : fisica ? (
        <span className="text-emerald-700">en el documento en físico</span>
      ) : (
        <span className="text-amber-700">pendiente</span>
      )}
    </li>
  );

  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/20 p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold">
        <FileSignature className="h-4 w-4" /> Firma de la nota de entrega
      </p>
      <ul>
        {linea('Entrega conforme (CMEE)', cmee)}
        {linea('Conforme (cliente)', cliente)}
      </ul>

      <FirmaFisica tipo="nota" id={ordenId} soloLectura={soloLectura} />

      {!soloLectura && !fisica && !cmee && (
        <div className="flex flex-wrap items-center gap-2">
          <SelectorArchivo archivo={p12} onChange={setP12} accept=".p12,.pfx" texto="Elegir certificado (.p12)" className="flex-1 basis-56" />
          <input
            type="password"
            autoComplete="off"
            placeholder="Contraseña del certificado"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            className="min-w-0 flex-1 basis-56 rounded-md border border-input bg-background px-3 py-2"
          />
          <button type="button" className={botonCls} disabled={!p12 || !clave || ocupado} onClick={() => void firmar()}>
            {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSignature className="h-4 w-4" />}
            Firmar como quien entrega
          </button>
        </div>
      )}

      {cmee && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={botonCls} onClick={() => void verFirmado()}>
            <Eye className="h-4 w-4" /> Ver nota firmada
          </button>
          {!soloLectura && !fisica && !cliente && (
            <button type="button" className={botonCls} disabled={ocupado} onClick={() => void generarEnlace()}>
              {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
              Generar enlace para el cliente
            </button>
          )}
        </div>
      )}

      {!fisica && cmee && !cliente && enlace && (
        <div className="space-y-1">
          <div className="flex gap-2">
            <input readOnly value={enlace} aria-label="Enlace de firma" onFocus={(e) => e.target.select()} className="w-full rounded-md border border-input bg-background px-3 py-1.5" />
            <button
              type="button"
              className={botonCls}
              onClick={() => void navigator.clipboard?.writeText(enlace).then(() => setCopiado(true))}
            >
              <Copy className="h-4 w-4" /> {copiado ? 'Copiado' : 'Copiar'}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Envíelo al cliente. Vale 7 días, se usa una sola vez y pide la cédula de quien recibe. Al generar
            otro, este deja de funcionar.
          </p>
        </div>
      )}
    </div>
  );
}
