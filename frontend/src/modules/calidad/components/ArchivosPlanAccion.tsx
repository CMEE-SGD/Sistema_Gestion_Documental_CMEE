import { Trash2 } from 'lucide-react';
import { buildFileUrl } from '../../../shared/utils/backendUrl';

/** Máximo por corrección, acción correctiva o planificación de auditoría. */
export const MAX_ARCHIVOS = 10;

export interface ArchivoPlan {
  archivo: string;
  archivo_nombre?: string;
}

/** Archivos de un plan o de una de sus filas; antes se guardaba uno solo. */
export const archivosDePlan = (origen: any): ArchivoPlan[] => {
  if (Array.isArray(origen?.archivos)) return origen.archivos;
  return origen?.archivo ? [{ archivo: origen.archivo, archivo_nombre: origen.archivo_nombre }] : [];
};

export const archivosDeAuditoria = (auditoria: any): ArchivoPlan[] => {
  if (Array.isArray(auditoria?.archivos_planificacion)) return auditoria.archivos_planificacion;
  const unico: string | undefined = auditoria?.archivo_planificacion;
  return unico ? [{ archivo: unico, archivo_nombre: unico.split('/').pop() }] : [];
};

export function ListaArchivosPlan({ archivos, onQuitar }: { archivos: ArchivoPlan[]; onQuitar?: (indice: number) => void }) {
  if (archivos.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {archivos.map((a, i) => (
        <li key={a.archivo} className="flex items-center gap-2">
          <a href={buildFileUrl(a.archivo) ?? undefined} target="_blank" rel="noreferrer" className="text-blue-600 hover:text-blue-800 underline break-all">
            {a.archivo_nombre || `Documento ${i + 1}`}
          </a>
          {onQuitar && (
            <button type="button" onClick={() => onQuitar(i)} title="Quitar archivo" className="text-red-500 hover:text-red-700 shrink-0">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Archivos elegidos que todavía no se guardan. */
export function ListaPendientes({ archivos, onQuitar }: { archivos: File[]; onQuitar: (indice: number) => void }) {
  return (
    <>
      {archivos.map((f, i) => (
        <div key={`${f.name}-${i}`} className="flex items-center gap-2 text-gray-600">
          <span className="break-all">{f.name} <span className="text-gray-400">(sin guardar)</span></span>
          <button type="button" onClick={() => onQuitar(i)} title="Quitar archivo" className="text-red-500 hover:text-red-700 shrink-0">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </>
  );
}

/** Archivos de una corrección o acción correctiva, en modo lectura. */
export function ArchivoFila({ fila }: { fila: any }) {
  const archivos = archivosDePlan(fila);
  return archivos.length ? <ListaArchivosPlan archivos={archivos} /> : <span className="text-gray-400">-</span>;
}
