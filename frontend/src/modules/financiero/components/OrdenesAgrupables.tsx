// RF-21: órdenes del mismo cliente que se pueden cobrar en la misma factura.

export interface OrdenAgrupable {
  id: number;
  orden_trabajo_fisica: string;
  monto_comprobante: number | string | null;
  equipos: { id: number; equipo_descripcion: string }[];
  /** Es del mismo trabajo que la orden que se factura. */
  adicional: boolean;
  /** Es la orden donde empezó ese trabajo. */
  original: boolean;
  /** Lo que falta facturar de su proforma; null si no tiene. */
  valor: number | null;
}

export default function OrdenesAgrupables({
  ordenes,
  elegidas,
  onChange,
}: {
  ordenes: OrdenAgrupable[];
  elegidas: number[];
  onChange: (ids: number[]) => void;
}) {
  if (ordenes.length === 0) return null;
  // Primero las del mismo trabajo.
  const lista = [...ordenes].sort((a, b) => Number(b.adicional) - Number(a.adicional));
  return (
    <fieldset className="rounded-md border border-slate-300 px-3 py-2">
      <legend className="px-1 text-xs font-semibold text-slate-600">
        Cobrar en esta misma factura
      </legend>
      <div className="max-h-32 space-y-1 overflow-y-auto">
        {lista.map((o) => (
          <label key={o.id} className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={elegidas.includes(o.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked ? [...elegidas, o.id] : elegidas.filter((id) => id !== o.id),
                )
              }
            />
            <span className="font-medium">Orden #{o.orden_trabajo_fisica}</span>
            {o.adicional && (
              <span className="rounded border border-amber-300 bg-amber-100 px-1.5 text-xs text-amber-800">
                {o.original ? 'Original' : 'Adicional'}
              </span>
            )}
            <span className="text-xs text-muted-foreground">
              {o.equipos.length} equipo(s)
              {o.valor !== null && ` · USD ${o.valor.toFixed(2)} por facturar`}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
