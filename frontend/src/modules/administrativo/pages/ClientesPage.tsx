import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, Inbox, Pencil, Plus, Power, PowerOff } from 'lucide-react';
import { cn } from '../../../shared/utils/utils';
import api from '../../../core/api/axios';
import { Button } from '../../../shared/components/atoms/button';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import ClienteFormModal from '../components/ClienteFormModal';
import { datosFaltantes } from '../../../shared/utils/datosCliente';

// ---------------------------------------------------------------------------
// Types — reflejan los campos del documento físico oficial del laboratorio
// ---------------------------------------------------------------------------

interface ClienteInstitucional {
  id: number;
  nombre: string;
  ruc: string | null;
  representante: string;
  direccion: string;
  telefono: string;
  email: string | null;
  tipo: 'CIVIL' | 'MILITAR';
  activo: boolean;
}

// ---------------------------------------------------------------------------
// Data fetching
// ---------------------------------------------------------------------------

function useClientesInstitucionales() {
  return useQuery<ClienteInstitucional[]>({
    queryKey: ['clientes-institucionales'],
    queryFn: async () => {
      const res = await api.get<ClienteInstitucional[]>(
        '/clientes-institucionales',
      );
      return res.data;
    },
    retry: 1,
  });
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function TH({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <th
      className={cn(
        'px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground',
        className,
      )}
    >
      {children}
    </th>
  );
}

function TableSkeleton({ cols }: { cols: number }) {
  return (
    <>
      {Array.from({ length: 5 }).map((_, i) => (
        <tr key={i}>
          {Array.from({ length: cols }).map((_, j) => (
            <td key={j} className="px-6 py-4">
              <div className="h-4 w-full max-w-[120px] animate-pulse rounded bg-muted-foreground/10" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function EmptyState({ cols }: { cols: number }) {
  return (
    <tr>
      <td colSpan={cols}>
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted/30">
            <Inbox className="h-8 w-8 text-muted-foreground/60" />
          </div>
          <h3 className="text-base font-semibold text-foreground">
            No hay clientes registrados
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Registre un nuevo cliente para poder generar órdenes de trabajo.
          </p>
        </div>
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Page component
// ---------------------------------------------------------------------------

const COLS = 7;

export default function ClientesPage() {
  const { data: clientes, isLoading, isError, error } =
    useClientesInstitucionales();
  const queryClient = useQueryClient();
  const { pedirMotivo, alert } = useAlert();

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [clienteEditando, setClienteEditando] =
    useState<ClienteInstitucional | null>(null);

  const toggleActivoMutation = useMutation({
    mutationFn: async ({
      cliente,
      motivo,
    }: {
      cliente: ClienteInstitucional;
      motivo: string;
    }) => {
      const res = await api.patch<ClienteInstitucional>(
        `/clientes-institucionales/${cliente.id}`,
        { activo: !cliente.activo },
        { motivo },
      );
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clientes-institucionales'] });
    },
    onError: () => {
      alert({ message: 'No se pudo actualizar el estado del cliente.' });
    },
  });

  const handleEditar = (cliente: ClienteInstitucional) => {
    setClienteEditando(cliente);
    setIsFormOpen(true);
  };

  const handleNuevo = () => {
    setClienteEditando(null);
    setIsFormOpen(true);
  };

  const handleToggleActivo = async (cliente: ClienteInstitucional) => {
    // Activar o desactivar modifica al cliente: en ambos sentidos se pide el
    // motivo (antes solo se confirmaba al desactivar).
    const motivo = await pedirMotivo(
      cliente.activo
        ? {
            title: 'Desactivar cliente',
            message: `¿Desactivar a "${cliente.nombre}"? Ya no aparecerá disponible para generar nuevas órdenes de trabajo.`,
            confirmLabel: 'Desactivar',
          }
        : {
            title: 'Activar cliente',
            message: `¿Activar a "${cliente.nombre}"?`,
            confirmLabel: 'Activar',
          },
    );
    if (!motivo) return;
    toggleActivoMutation.mutate({ cliente, motivo });
  };

  return (
    <div className="space-y-6 p-6">
      {/* ------------------------------------------------------------------ */}
      {/* Header */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
            <Building2 className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Clientes Corporativos
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Unidades e instituciones habilitadas para generar órdenes de
              trabajo
            </p>
          </div>
        </div>

        <Button onClick={handleNuevo}>
          <Plus className="h-4 w-4" />
          Nuevo Cliente
        </Button>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Error banner */}
      {/* ------------------------------------------------------------------ */}
      {isError && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {error instanceof Error
            ? error.message
            : 'No se pudieron cargar los clientes. Intente nuevamente.'}
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Table card */}
      {/* ------------------------------------------------------------------ */}
      <div className="overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <TH>Nombre</TH>
                <TH>Tipo</TH>
                <TH>RUC</TH>
                <TH>Representante</TH>
                <TH>Teléfono</TH>
                <TH className="text-center">Estado</TH>
                <TH className="text-center">Acciones</TH>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <TableSkeleton cols={COLS} />
              ) : clientes && clientes.length > 0 ? (
                clientes.map((cliente) => (
                  <tr
                    key={cliente.id}
                    className="border-b border-border transition-colors hover:bg-muted/50"
                  >
                    <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-foreground">
                      {cliente.nombre}
                      {datosFaltantes(cliente).length > 0 && (
                        <span
                          className="ml-2 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                          title={`Falta: ${datosFaltantes(cliente).join(', ')}. No se le pueden crear órdenes hasta completarlos`}
                        >
                          Datos incompletos
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                          cliente.tipo === 'MILITAR'
                            ? 'border-slate-300 bg-slate-100 text-slate-700'
                            : 'border-sky-200 bg-sky-50 text-sky-700',
                        )}
                      >
                        {cliente.tipo === 'MILITAR' ? 'Militar' : 'Civil'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-foreground">
                      {cliente.ruc || (
                        <span className="italic text-muted-foreground/60">
                          —
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-foreground">
                      {cliente.representante}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-foreground">
                      {cliente.telefono}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-center">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          cliente.activo
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'
                            : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
                        )}
                      >
                        {cliente.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditar(cliente)}
                          title="Editar cliente"
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActivo(cliente)}
                          disabled={toggleActivoMutation.isPending}
                          title={cliente.activo ? 'Desactivar cliente' : 'Reactivar cliente'}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50',
                            cliente.activo
                              ? 'border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-300',
                          )}
                        >
                          {cliente.activo ? (
                            <PowerOff className="h-3.5 w-3.5" />
                          ) : (
                            <Power className="h-3.5 w-3.5" />
                          )}
                          {cliente.activo ? 'Desactivar' : 'Reactivar'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <EmptyState cols={COLS} />
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Modal — Nuevo Cliente */}
      {/* ------------------------------------------------------------------ */}
      <ClienteFormModal
        open={isFormOpen}
        cliente={clienteEditando}
        onClose={() => {
          setIsFormOpen(false);
          setClienteEditando(null);
        }}
      />
    </div>
  );
}
