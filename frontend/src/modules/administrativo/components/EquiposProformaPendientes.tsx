// Botones para volver a poner en la orden los equipos cotizados que no están.
import { Plus } from 'lucide-react';
import type { ItemPendiente } from './equiposProforma';

export default function EquiposProformaPendientes({
  items,
  libres,
  onAgregar,
}: {
  items: ItemPendiente[];
  /** Unidades de un ítem que todavía se pueden agregar. */
  libres: (item: ItemPendiente) => number;
  onAgregar: (item: ItemPendiente) => void;
}) {
  const faltan = items.filter((i) => libres(i) > 0);
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span>
        {faltan.length
          ? 'En la proforma y sin agregar:'
          : 'Están todos los equipos de la proforma. Uno extra necesita una proforma adicional.'}
      </span>
      {faltan.map((i) => (
        <button
          key={i.orden}
          type="button"
          onClick={() => onAgregar(i)}
          className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-2.5 py-1 hover:border-primary hover:text-primary"
        >
          <Plus className="h-3.5 w-3.5" /> {i.descripcion} ({libres(i)})
        </button>
      ))}
    </div>
  );
}
