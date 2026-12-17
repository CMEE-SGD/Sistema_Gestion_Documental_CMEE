import { buildFileUrl } from '../../../shared/utils/backendUrl';

export const MAX_ARCHIVOS_PLAN = 15;

export interface ArchivoPlan {
  archivo: string;
  archivo_nombre?: string;
}

/** Documentos de un plan de acción; los planes antiguos guardaban uno solo. */
export const archivosDePlan = (plan: any): ArchivoPlan[] => {
  if (Array.isArray(plan?.archivos)) return plan.archivos;
  return plan?.archivo ? [{ archivo: plan.archivo, archivo_nombre: plan.archivo_nombre }] : [];
};

/** Documentos sueltos de planes guardados antes de adjuntar por fila. */
export function ListaArchivosPlan({ archivos }: { archivos: ArchivoPlan[] }) {
  if (archivos.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1">
      {archivos.map((a, i) => (
        <li key={a.archivo} className="flex items-center gap-2">
          <a href={buildFileUrl(a.archivo) ?? undefined} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:text-blue-800 underline break-all">
            {a.archivo_nombre || `Documento ${i + 1}`}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Enlace al archivo de una corrección o acción correctiva. */
export function ArchivoFila({ fila }: { fila: { archivo?: string; archivo_nombre?: string } }) {
  if (!fila.archivo) return <span className="text-gray-400">-</span>;
  return (
    <a href={buildFileUrl(fila.archivo) ?? undefined} target="_blank" rel="noreferrer" className="text-blue-600 hover:text-blue-800 underline break-all">
      {fila.archivo_nombre || 'Ver archivo'}
    </a>
  );
}
