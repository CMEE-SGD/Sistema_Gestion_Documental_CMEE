// RF-14: avisa, sin bloquear, que a la ficha del cliente le faltan datos.
export default function AvisoDatosCliente({ faltan }: { faltan: string[] }) {
  if (faltan.length === 0) return null;
  return (
    <p
      role="status"
      className="mt-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800"
    >
      A la ficha del cliente le falta: {faltan.join(', ')}. Complétela en Administrativo →
      Clientes.
    </p>
  );
}
