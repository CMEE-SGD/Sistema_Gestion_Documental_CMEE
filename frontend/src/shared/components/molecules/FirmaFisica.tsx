// Para quien firma a mano: se sube el documento escaneado (o su foto) y vale
// como firmado, igual que las firmas electrónicas.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Loader2, Trash2, Upload } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from './AlertModal';
import SelectorArchivo from './SelectorArchivo';

export type TipoDocumentoFirmado = 'proforma' | 'orden' | 'nota';

interface Registro {
  nombre_original: string;
  createdAt: string;
}

export function useFirmaFisica(tipo: TipoDocumentoFirmado, id: number | null | undefined) {
  return useQuery({
    enabled: !!id,
    queryKey: ['firma-fisica', tipo, id],
    queryFn: async () =>
      (await api.get<{ registro: Registro | null }>(`/firmas-fisicas/${tipo}/${id}`)).data.registro,
  });
}

const botonCls =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-60';

export default function FirmaFisica({
  tipo,
  id,
  soloLectura = false,
}: {
  tipo: TipoDocumentoFirmado;
  /** La proforma, o la orden de trabajo (también para su nota de entrega). */
  id: number;
  soloLectura?: boolean;
}) {
  const { alert, pedirMotivo } = useAlert();
  const cache = useQueryClient();
  const { data: registro } = useFirmaFisica(tipo, id);
  const [abierto, setAbierto] = useState(false);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ruta = `/firmas-fisicas/${tipo}/${id}`;

  const hacer = async (accion: () => Promise<unknown>, fallo: string) => {
    setOcupado(true);
    try {
      await accion();
      await Promise.all(
        [['firma-fisica', tipo, id], ['firmas-entrega'], ['proformas']].map((queryKey) =>
          cache.invalidateQueries({ queryKey }),
        ),
      );
      setArchivo(null);
      setAbierto(false);
    } catch (e) {
      const err = e as { response?: { data?: { message?: string } } };
      await alert({ message: err.response?.data?.message || fallo });
    } finally {
      setOcupado(false);
    }
  };

  const subir = () => {
    const fd = new FormData();
    fd.append('file', archivo!);
    return hacer(() => api.post(ruta, fd), 'No se pudo subir el documento.');
  };

  const quitar = async () => {
    const motivo = await pedirMotivo({
      title: 'Quitar documento firmado',
      message: 'El documento volverá a contar como sin firmar. Indique el motivo.',
      confirmLabel: 'Quitar',
    });
    if (motivo) await hacer(() => api.delete(ruta, { motivo }), 'No se pudo quitar el documento.');
  };

  const ver = async () => {
    // La pestaña se abre antes de descargar para que el navegador no la bloquee.
    const ventana = window.open('', '_blank');
    try {
      const res = await api.get<Blob>(`${ruta}/archivo`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      if (ventana) ventana.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      ventana?.close();
      await alert({ message: 'No se pudo abrir el documento firmado.' });
    }
  };

  if (registro === undefined) return null;

  if (registro) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-emerald-700">
          Firmado en físico: <span className="break-all">{registro.nombre_original}</span> (
          {new Date(registro.createdAt).toLocaleString('es-EC')})
        </span>
        <button type="button" className={botonCls} onClick={() => void ver()}>
          <Eye className="h-4 w-4" /> Ver
        </button>
        {!soloLectura && (
          <button type="button" className={botonCls} disabled={ocupado} onClick={() => void quitar()}>
            <Trash2 className="h-4 w-4" /> Quitar
          </button>
        )}
      </div>
    );
  }

  if (soloLectura) return null;

  if (!abierto) {
    return (
      <button type="button" className={botonCls} onClick={() => setAbierto(true)}>
        <Upload className="h-4 w-4" /> Firmaron en papel: subir documento
      </button>
    );
  }

  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <SelectorArchivo
          archivo={archivo}
          onChange={setArchivo}
          accept=".pdf,.jpg,.jpeg,.png"
          texto="Documento firmado (PDF o foto)"
          className="flex-1 basis-56"
        />
        <button type="button" className={botonCls} disabled={!archivo || ocupado} onClick={() => void subir()}>
          {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Subir
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Debe verse completo y con todas las firmas. Máximo 5 MB.
      </p>
    </div>
  );
}
