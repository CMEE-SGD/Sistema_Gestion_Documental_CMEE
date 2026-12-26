// Lo que el Director revisa antes de aprobar un plazo: el valor de la orden
// (el de su proforma) y la orden completa.
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import api from '../../../core/api/axios';
import VistaDetalleOrden, {
  type OrdenTrabajoDetalle,
} from '../../administrativo/components/VistaDetalleOrden';
import { fmtMoneda } from '../pages/financieroUtils';

export interface ProformaValor {
  numero: string;
  monto: string;
  subtotal: string | null;
  iva: string | null;
  iva_porcentaje: string | null;
  items: { id: number; cantidad: number; descripcion: string; precio_unitario: string }[];
  _count: { ordenes_trabajo: number };
}

/** La orden no guarda un valor propio: es el total de su proforma (RF-22). */
export function ValorOrden({ proforma }: { proforma: ProformaValor | null }) {
  if (!proforma) {
    return (
      <p className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
        La orden no tiene proforma, así que no hay un valor registrado.
      </p>
    );
  }
  const otras = proforma._count.ordenes_trabajo - 1;

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-sm">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">
        Valor de la orden · Proforma {proforma.numero}
      </h3>
      {proforma.items.length > 0 && (
        <table className="mb-3 w-full border-collapse bg-white">
          <thead>
            <tr className="border-b border-slate-300 text-left text-xs uppercase text-slate-500">
              <th className="px-2 py-1">Cant.</th>
              <th className="px-2 py-1">Descripción</th>
              <th className="px-2 py-1 text-right">P. unitario</th>
              <th className="px-2 py-1 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {proforma.items.map((i) => (
              <tr key={i.id} className="border-b border-slate-200 align-top">
                <td className="px-2 py-1">{i.cantidad}</td>
                <td className="whitespace-pre-wrap px-2 py-1">{i.descripcion}</td>
                <td className="px-2 py-1 text-right">{fmtMoneda(i.precio_unitario)}</td>
                <td className="px-2 py-1 text-right">{fmtMoneda(i.cantidad * Number(i.precio_unitario))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="ml-auto grid w-fit grid-cols-[auto_auto] gap-x-8 gap-y-1 text-right">
        {proforma.subtotal != null && (
          <>
            <dt className="text-slate-500">Subtotal</dt>
            <dd>{fmtMoneda(proforma.subtotal)}</dd>
          </>
        )}
        {proforma.iva != null && (
          <>
            <dt className="text-slate-500">IVA{proforma.iva_porcentaje ? ` ${Number(proforma.iva_porcentaje)}%` : ''}</dt>
            <dd>{fmtMoneda(proforma.iva)}</dd>
          </>
        )}
        <dt className="font-semibold">Total</dt>
        <dd className="text-base font-bold">{fmtMoneda(proforma.monto)}</dd>
      </dl>
      {otras > 0 && (
        <p className="mt-2 text-xs text-amber-700">
          Esta proforma cubre además {otras} {otras === 1 ? 'orden' : 'órdenes'}: el total es de todas juntas.
        </p>
      )}
    </div>
  );
}

export default function DetalleOrdenCredito({
  ordenId,
  proforma,
  onClose,
}: {
  ordenId: number;
  proforma: ProformaValor | null;
  onClose: () => void;
}) {
  const { data: orden, isError } = useQuery<OrdenTrabajoDetalle>({
    queryKey: ['orden-detalle-credito', ordenId],
    queryFn: async () => (await api.get(`/recepcion-equipos/${ordenId}`)).data,
  });

  if (!orden) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
        <div className="rounded-lg bg-white p-6 text-sm shadow-lg">
          {isError ? 'No se pudo cargar la orden. Haga clic para cerrar.' : <Loader2 className="h-6 w-6 animate-spin" />}
        </div>
      </div>
    );
  }

  return (
    <VistaDetalleOrden orden={orden} onClose={onClose} antes={<ValorOrden proforma={proforma} />} soloLectura />
  );
}
