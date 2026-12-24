// Fotos del estado en que ingresa un equipo (RF-16). Se suben al elegirlas; la
// orden guarda después sus ids.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, Loader2, X } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';

export interface FotoEquipo {
  id: number;
  archivo: string;
  nombre_original: string;
}

const LADO_MAXIMO = 1600;

export const urlFoto = (f: FotoEquipo) =>
  `${(import.meta.env.VITE_API_URL ?? '').replace(/\/api\/?$/, '')}/uploads/recepcion/fotos/${f.archivo}`;

export function useMinimoFotos(): number {
  const { data } = useQuery({
    queryKey: ['fotos-equipo-configuracion'],
    queryFn: async () =>
      (await api.get<{ minimo: number }>('/recepcion-equipos/fotos/configuracion')).data,
    staleTime: 5 * 60 * 1000,
  });
  return data?.minimo ?? 1;
}

/** Las fotos de un teléfono pesan varios MB: se reducen antes de subirlas. */
async function reducir(file: File): Promise<Blob> {
  const imagen = await createImageBitmap(file);
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  const ctx = lienzo.getContext('2d')!;
  ctx.fillStyle = '#fff'; // los PNG transparentes no deben quedar en negro
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  imagen.close();
  return new Promise((ok, mal) =>
    lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo leer la imagen'))), 'image/jpeg', 0.8),
  );
}

export default function FotosEquipo({
  fotos,
  onAdd,
  onRemove,
}: {
  fotos: FotoEquipo[];
  onAdd: (foto: FotoEquipo) => void;
  onRemove: (id: number) => void;
}) {
  const { alert } = useAlert();
  const [subiendo, setSubiendo] = useState(false);

  const subir = async (archivos: File[]) => {
    setSubiendo(true);
    try {
      for (const file of archivos) {
        const fd = new FormData();
        fd.append('file', await reducir(file), file.name);
        onAdd((await api.post<FotoEquipo>('/recepcion-equipos/fotos', fd)).data);
      }
    } catch (e) {
      const err = e as { response?: { data?: { message?: string } } };
      await alert({ message: err.response?.data?.message || 'No se pudo subir la foto. Use una imagen JPG o PNG.' });
    } finally {
      setSubiendo(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {fotos.map((f) => (
        <span key={f.id} className="relative">
          <a href={urlFoto(f)} target="_blank" rel="noreferrer" title={f.nombre_original}>
            <img src={urlFoto(f)} alt={f.nombre_original} className="h-10 w-10 rounded border border-border object-cover" />
          </a>
          <button
            type="button"
            onClick={() => onRemove(f.id)}
            title="Quitar foto"
            className="absolute -right-1 -top-1 rounded-full bg-destructive p-0.5 text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <label
        title="Agregar fotos del equipo"
        className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded border border-dashed border-input text-muted-foreground hover:border-primary hover:text-primary"
      >
        {subiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
        <input
          type="file"
          accept="image/*"
          multiple
          disabled={subiendo}
          className="sr-only"
          onChange={(e) => {
            const archivos = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (archivos.length) void subir(archivos);
          }}
        />
      </label>
    </div>
  );
}
