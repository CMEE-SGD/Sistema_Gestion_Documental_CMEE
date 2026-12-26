// RF-21: un equipo extra pedido en sitio lleva su propia proforma y su propia
// orden, enlazadas a la orden original para facturarlas juntas.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FilePlus2 } from 'lucide-react';
import api from '../../../core/api/axios';
import { esUsuarioAdministrador, tienePermiso } from '../../../shared/utils/auth';

export interface AdicionalesDeOrden {
  /** La orden donde empezó el trabajo. */
  raiz: { id: number; orden_trabajo_fisica: string; cliente_id: number };
  /** La original, solo cuando la orden consultada es una adicional. */
  original: { id: number; orden_trabajo_fisica: string } | null;
  proformas: {
    id: number;
    numero: string;
    ordenes_trabajo: { id: number; orden_trabajo_fisica: string }[];
  }[];
}

export default function ProformasAdicionales({
  ordenId,
  soloLectura,
}: {
  ordenId: number;
  soloLectura?: boolean;
}) {
  const { data } = useQuery({
    queryKey: ['ordenes-adicionales', ordenId],
    queryFn: async () =>
      (await api.get<AdicionalesDeOrden>(`/facturacion/ordenes/${ordenId}/adicionales`)).data,
    retry: false,
  });
  const puedeCrear =
    !soloLectura &&
    (esUsuarioAdministrador() ||
      tienePermiso('Gestion Financiera', 4) ||
      tienePermiso('Recepcion Equipos', 4));

  if (!data || (!puedeCrear && !data.original && data.proformas.length === 0)) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-300 px-3 py-2 text-sm">
      <div>
        {data.original && (
          <p className="font-semibold text-amber-800">
            Orden adicional de la OT #{data.original.orden_trabajo_fisica}
          </p>
        )}
        {data.proformas.length === 0 ? (
          <p className="text-muted-foreground">¿El cliente pidió un equipo extra en sitio?</p>
        ) : (
          <ul>
            {data.proformas.map((p) => (
              <li key={p.id}>
                Proforma adicional{' '}
                <Link
                  to={`/administrativo/proformas?proforma=${p.id}`}
                  className="font-semibold text-primary hover:underline"
                >
                  {p.numero}
                </Link>
                {p.ordenes_trabajo.length > 0
                  ? ` · ${p.ordenes_trabajo.map((o) => `OT #${o.orden_trabajo_fisica}`).join(', ')}`
                  : ' · falta crear su orden de trabajo'}
              </li>
            ))}
          </ul>
        )}
      </div>
      {puedeCrear && (
        <Link
          to={`/administrativo/proformas?adicional=${ordenId}`}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium hover:bg-slate-50"
        >
          <FilePlus2 className="h-4 w-4" /> Proforma adicional
        </Link>
      )}
    </div>
  );
}
