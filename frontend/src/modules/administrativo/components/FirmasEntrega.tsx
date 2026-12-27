// Lo que debe estar firmado antes de entregar la orden, y desde dónde subir el
// escaneado de lo que se firmó en papel.
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle } from 'lucide-react';
import api from '../../../core/api/axios';
import FirmaFisica, { type TipoDocumentoFirmado } from '../../../shared/components/molecules/FirmaFisica';

export interface DocumentoEntrega {
  tipo: 'PROFORMA' | 'ORDEN' | 'NOTA';
  id: number;
  nombre: string;
  fisico: boolean;
  faltan: string[];
}

export function useFirmasEntrega(ordenId: number | null, activo: boolean) {
  return useQuery({
    enabled: activo && !!ordenId,
    queryKey: ['firmas-entrega', ordenId],
    // Se firma desde otras ventanas y enlaces: siempre se vuelve a consultar.
    staleTime: 0,
    refetchInterval: 15_000,
    queryFn: async () =>
      (await api.get<DocumentoEntrega[]>(`/firmas-fisicas/orden/${ordenId}/entrega`)).data,
  });
}

export default function FirmasEntrega({ documentos }: { documentos: DocumentoEntrega[] | undefined }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-foreground">
        Firmas <span className="text-destructive">*</span>
      </p>
      {!documentos ? (
        <p className="text-sm text-muted-foreground">Consultando…</p>
      ) : (
        <ul className="space-y-2">
          {documentos.map((d) => (
            <li key={d.tipo} className="space-y-1.5 text-sm">
              <p className="flex items-start gap-2">
                {d.faltan.length ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : (
                  <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                )}
                <span>
                  <strong>{d.nombre}</strong>
                  {d.faltan.length > 0 && (
                    <span className="text-amber-700">: falta {d.faltan.join(' y ')}.</span>
                  )}
                  {!d.faltan.length && !d.fisico && ' firmada.'}
                </span>
              </p>
              {(d.fisico || d.faltan.length > 0) && (
                <div className="pl-6">
                  <FirmaFisica tipo={d.tipo.toLowerCase() as TipoDocumentoFirmado} id={d.id} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
