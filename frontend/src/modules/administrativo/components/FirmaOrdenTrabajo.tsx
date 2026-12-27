// Firmas de la orden de trabajo: primero quien recibe en el CMEE (aquí, con su
// .p12) y después el cliente, desde un enlace personal. La clave no sale del
// navegador: se firma aquí y solo se sube el PDF.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, FileSignature, Link2, Loader2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import SelectorArchivo from '../../../shared/components/molecules/SelectorArchivo';
import FirmaFisica, { useFirmaFisica } from '../../../shared/components/molecules/FirmaFisica';
import BotonEnviarCorreo from '../../../shared/components/molecules/BotonEnviarCorreo';
import { datosOrdenTrabajoPdf, generarOrdenTrabajoPdf } from '../../../shared/utils/ordenTrabajoPdf';
import type { PosicionFirma } from '../../../shared/components/organisms/SelectorPosicionFirma';

export interface FirmaOrden {
  rol: 'CMEE' | 'CLIENTE';
  certificado_titular: string;
  createdAt: string;
}

export function useFirmasOrden(ordenId: number | undefined) {
  return useQuery({
    enabled: ordenId != null,
    queryKey: ['orden-firmas', ordenId],
    queryFn: async () =>
      (
        await api.get<{ firmas: FirmaOrden[]; codigo_verificacion: string }>(
          `/recepcion-equipos/orden/${ordenId}/firmas`,
        )
      ).data,
  });
}

export async function descargarPdfFirmado(ordenId: number) {
  const res = await api.get(`/recepcion-equipos/orden/${ordenId}/pdf-firmado`, {
    responseType: 'arraybuffer',
  });
  return new Uint8Array(res.data as ArrayBuffer);
}

const botonCls =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-60';

export default function FirmaOrdenTrabajo({
  orden,
  soloLectura = false,
}: {
  orden: Parameters<typeof datosOrdenTrabajoPdf>[0] & { id: number };
  /** Muestra quién firmó, sin botones para firmar ni enviar. */
  soloLectura?: boolean;
}) {
  const { alert } = useAlert();
  const cache = useQueryClient();
  const { data: estado } = useFirmasOrden(orden.id);
  const firmas = estado?.firmas;
  const [p12, setP12] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [enlace, setEnlace] = useState('');
  const [copiado, setCopiado] = useState(false);
  const { data: fisica } = useFirmaFisica('orden', orden.id);

  if (!estado || !firmas) return null;
  const cmee = firmas.find((f) => f.rol === 'CMEE');
  const cliente = firmas.find((f) => f.rol === 'CLIENTE');

  const mensaje = (e: unknown, porDefecto: string) => {
    const err = e as { response?: { data?: { message?: string } }; message?: string };
    return err.response?.data?.message || err.message || porDefecto;
  };

  const firmar = async () => {
    if (!p12 || !clave) return;
    setOcupado(true);
    try {
      let posicion: PosicionFirma | undefined;
      const datos = datosOrdenTrabajoPdf(orden);
      const pdf = await generarOrdenTrabajoPdf(datos, (p) => (posicion = p.CMEE));
      const { firmarPdfConP12 } = await import('../../../shared/utils/firmarPdf');
      const firmado = await firmarPdfConP12(pdf, p12, clave, `Orden ${datos.numero} - Recibe CMEE`, {
        posicion: posicion!,
        // Solo el sello de quien recibe lleva el QR del centro.
        qrUrl: `${window.location.origin}/verificar-orden/${estado!.codigo_verificacion}`,
      });
      const fd = new FormData();
      fd.append('file', new Blob([firmado as BlobPart], { type: 'application/pdf' }), `${datos.numero}.pdf`);
      await api.post(`/recepcion-equipos/orden/${orden.id}/firmar`, fd);
      await cache.invalidateQueries({ queryKey: ['orden-firmas', orden.id] });
      setP12(null);
    } catch (e) {
      await alert({ message: mensaje(e, 'No se pudo firmar la orden.') });
    } finally {
      setClave('');
      setOcupado(false);
    }
  };

  const generarEnlace = async () => {
    setOcupado(true);
    try {
      const res = await api.post<{ token: string }>(`/recepcion-equipos/orden/${orden.id}/enlace-firma`);
      setEnlace(`${window.location.origin}/firmar-orden/${res.data.token}`);
      setCopiado(false);
    } catch (e) {
      await alert({ message: mensaje(e, 'No se pudo generar el enlace.') });
    } finally {
      setOcupado(false);
    }
  };

  const linea = (titulo: string, f?: FirmaOrden) => (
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
    <div className="space-y-2 rounded-md border border-border bg-muted/20 p-4 text-sm print:hidden">
      <p className="flex items-center gap-2 font-semibold">
        <FileSignature className="h-4 w-4" /> Firma de la orden de trabajo
      </p>
      <ul>
        {linea('Recibe conforme (CMEE)', cmee)}
        {linea('Entrega conforme (cliente)', cliente)}
      </ul>

      <FirmaFisica tipo="orden" id={orden.id} soloLectura={soloLectura} />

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
            Firmar como quien recibe
          </button>
        </div>
      )}

      {!soloLectura && (cmee || fisica) && (
        <BotonEnviarCorreo
          documento="orden"
          id={orden.id}
          etiqueta={cliente || fisica ? 'Enviar orden firmada por correo' : 'Enviar enlace de firma por correo'}
        />
      )}

      {!soloLectura && !fisica && cmee && !cliente && (
        <div className="space-y-2">
          <button type="button" className={botonCls} disabled={ocupado} onClick={() => void generarEnlace()}>
            {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
            Generar enlace para el cliente
          </button>
          {enlace && (
            <div className="space-y-1">
              <div className="flex gap-2">
                <input readOnly value={enlace} onFocus={(e) => e.target.select()} className="w-full rounded-md border border-input bg-background px-3 py-1.5" />
                <button
                  type="button"
                  className={botonCls}
                  onClick={() => void navigator.clipboard?.writeText(enlace).then(() => setCopiado(true))}
                >
                  <Copy className="h-4 w-4" /> {copiado ? 'Copiado' : 'Copiar'}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                Envíelo al cliente. Vale 7 días, se usa una sola vez y pide la cédula de quien entrega. Al generar
                otro, este deja de funcionar.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
