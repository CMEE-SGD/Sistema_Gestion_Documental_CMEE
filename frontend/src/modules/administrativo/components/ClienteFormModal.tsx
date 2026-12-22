import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from '../../../shared/components/molecules/AlertModal';
import { PROVINCIAS_ECUADOR } from '../../../shared/data/provincias';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ClienteFormState {
  nombre: string;
  ruc: string;
  representante: string;
  direccion: string;
  provincia: string;
  ciudad: string;
  telefono: string;
  email: string;
  tipo: 'CIVIL' | 'MILITAR';
}

export interface ClienteInstitucionalCreado {
  id: number;
  nombre: string;
  ruc: string | null;
  representante: string;
  direccion: string;
  provincia?: string | null;
  ciudad?: string | null;
  telefono: string;
  email: string | null;
  tipo: 'CIVIL' | 'MILITAR';
  activo: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onSuccess?: (cliente: ClienteInstitucionalCreado) => void;
  /** Si se provee, el modal edita este cliente en vez de crear uno nuevo. */
  cliente?: ClienteInstitucionalCreado | null;
}

const EMPTY_FORM: ClienteFormState = {
  nombre: '',
  ruc: '',
  representante: '',
  direccion: '',
  provincia: '',
  ciudad: '',
  telefono: '',
  email: '',
  tipo: 'CIVIL',
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ClienteFormModal({ open, onClose, onSuccess, cliente }: Props) {
  const queryClient = useQueryClient();
  const { pedirMotivo } = useAlert();
  const esEdicion = !!cliente;

  const [form, setForm] = useState<ClienteFormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setForm(
      cliente
        ? {
            nombre: cliente.nombre,
            ruc: cliente.ruc ?? '',
            representante: cliente.representante,
            direccion: cliente.direccion,
            provincia: cliente.provincia ?? '',
            ciudad: cliente.ciudad ?? '',
            telefono: cliente.telefono,
            email: cliente.email ?? '',
            tipo: cliente.tipo ?? 'CIVIL',
          }
        : EMPTY_FORM,
    );
    setErrors({});
  }, [open, cliente]);

  const mutation = useMutation({
    mutationFn: async ({
      data,
      motivo,
    }: {
      data: ClienteFormState;
      motivo?: string;
    }) => {
      const payload = {
        nombre: data.nombre.trim(),
        ruc: data.ruc.trim() || undefined,
        representante: data.representante.trim(),
        direccion: data.direccion.trim(),
        provincia: data.provincia || undefined,
        ciudad: data.ciudad.trim() || undefined,
        telefono: data.telefono.trim(),
        email: data.email.trim() || undefined,
        tipo: data.tipo,
      };
      const res = esEdicion
        ? await api.patch<ClienteInstitucionalCreado>(
            `/clientes-institucionales/${cliente!.id}`,
            payload,
            { motivo },
          )
        : await api.post<ClienteInstitucionalCreado>(
            '/clientes-institucionales',
            payload,
          );
      return res.data;
    },
    onSuccess: (clienteGuardado) => {
      queryClient.invalidateQueries({ queryKey: ['clientes-institucionales'] });
      setForm(EMPTY_FORM);
      setErrors({});
      onSuccess?.(clienteGuardado);
      onClose();
    },
  });

  if (!open) return null;

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >,
  ) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const validate = (): boolean => {
    const errs: Record<string, string> = {};

    if (!form.nombre.trim()) errs.nombre = 'El nombre es obligatorio';
    if (!form.representante.trim())
      errs.representante = 'El representante es obligatorio';
    if (!form.direccion.trim()) errs.direccion = 'La dirección es obligatoria';
    if (!form.telefono.trim()) errs.telefono = 'El teléfono es obligatorio';
    // RF-14: RUC/cédula y correo obligatorios.
    if (!form.ruc.trim()) errs.ruc = 'El RUC o la cédula es obligatorio';
    else if (!/^\d{10}(\d{3})?$/.test(form.ruc.trim()))
      errs.ruc = 'El RUC debe tener 13 dígitos o la cédula 10, solo números';
    if (!form.email.trim()) errs.email = 'El correo electrónico es obligatorio';
    else if (!/^\S+@\S+\.\S+$/.test(form.email.trim()))
      errs.email = 'El correo electrónico no tiene un formato válido';

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    // Solo al EDITAR un cliente existente se pide el motivo (después de
    // validar); crear uno nuevo no es un cambio sobre un recurso.
    if (esEdicion) {
      const motivo = await pedirMotivo({
        title: 'Guardar cambios',
        message: `Va a modificar al cliente "${cliente!.nombre}".`,
        confirmLabel: 'Guardar',
      });
      if (!motivo) return;
      mutation.mutate({ data: form, motivo });
      return;
    }
    mutation.mutate({ data: form });
  };

  const handleClose = () => {
    setForm(EMPTY_FORM);
    setErrors({});
    mutation.reset();
    onClose();
  };

  const inputClass = (field: string) =>
    `block w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
      errors[field] ? 'border-destructive' : 'border-input'
    }`;

  const apiErrorMessage =
    mutation.isError &&
    ((mutation.error as { response?: { data?: { message?: string } } })
      ?.response?.data?.message ?? 'Error al guardar el cliente');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 py-4 backdrop-blur-sm">
      <div className="relative mx-4 flex w-full max-w-2xl flex-col rounded-xl border border-border bg-popover text-popover-foreground shadow-lg">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="text-lg font-semibold">
            {esEdicion ? 'Editar Cliente' : 'Nuevo Cliente'}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={mutation.isPending}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit}>
          <div className="space-y-4 p-6">
            {apiErrorMessage && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {apiErrorMessage}
              </div>
            )}

            {/* Nombre — fila completa */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-foreground">
                Nombre / Razón Social <span className="text-destructive">*</span>
              </label>
              <input
                type="text"
                name="nombre"
                placeholder="Ej: Empresa Nacional de Metrología S.A."
                value={form.nombre}
                onChange={handleChange}
                className={inputClass('nombre')}
              />
              {errors.nombre && (
                <p className="mt-1 text-xs text-destructive">{errors.nombre}</p>
              )}
            </div>

            {/* Tipo de cliente: los militares no pagan ni se facturan */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-foreground">
                Tipo de cliente <span className="text-destructive">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ['CIVIL', 'Civil', 'Se cobra y se factura'],
                  ['MILITAR', 'Militar', 'Sin costo: no se cobra ni se factura'],
                ] as const).map(([valor, titulo, ayuda]) => (
                  <button
                    key={valor}
                    type="button"
                    onClick={() => setForm({ ...form, tipo: valor })}
                    className={`rounded-lg border-2 px-3 py-2 text-left text-sm transition-colors ${
                      form.tipo === valor
                        ? 'border-primary bg-primary/5 text-foreground'
                        : 'border-border text-muted-foreground hover:border-primary/40'
                    }`}
                  >
                    <span className="block font-medium">{titulo}</span>
                    <span className="block text-xs">{ayuda}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* RUC / Teléfono */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">
                  RUC o cédula <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  name="ruc"
                  placeholder="Ej: 1790012345001"
                  value={form.ruc}
                  onChange={handleChange}
                  className={inputClass('ruc')}
                />
                {errors.ruc && (
                  <p className="mt-1 text-xs text-destructive">{errors.ruc}</p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">
                  Teléfono <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  name="telefono"
                  placeholder="Ej: 022345678"
                  value={form.telefono}
                  onChange={handleChange}
                  className={inputClass('telefono')}
                />
                {errors.telefono && (
                  <p className="mt-1 text-xs text-destructive">
                    {errors.telefono}
                  </p>
                )}
              </div>
            </div>

            {/* Representante / Email */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">
                  Representante <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  name="representante"
                  placeholder="Ej: Juan Pérez"
                  value={form.representante}
                  onChange={handleChange}
                  className={inputClass('representante')}
                />
                {errors.representante && (
                  <p className="mt-1 text-xs text-destructive">
                    {errors.representante}
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">
                  Correo Electrónico <span className="text-destructive">*</span>
                </label>
                <input
                  type="email"
                  name="email"
                  placeholder="Ej: contacto@empresa.com"
                  value={form.email}
                  onChange={handleChange}
                  className={inputClass('email')}
                />
                {errors.email && (
                  <p className="mt-1 text-xs text-destructive">{errors.email}</p>
                )}
              </div>
            </div>

            {/* Dirección — fila completa */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-foreground">
                Dirección <span className="text-destructive">*</span>
              </label>
              <input
                type="text"
                name="direccion"
                placeholder="Ej: Av. Amazonas N32-15 y Av. Atahualpa"
                value={form.direccion}
                onChange={handleChange}
                className={inputClass('direccion')}
              />
              {errors.direccion && (
                <p className="mt-1 text-xs text-destructive">
                  {errors.direccion}
                </p>
              )}
            </div>

            {/* Provincia / Ciudad — ubican al cliente en el mapa de calor */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">
                  Provincia
                </label>
                <select
                  name="provincia"
                  value={form.provincia}
                  onChange={handleChange}
                  className={inputClass('provincia')}
                >
                  <option value="">Sin especificar</option>
                  {PROVINCIAS_ECUADOR.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-foreground">
                  Ciudad
                </label>
                <input
                  type="text"
                  name="ciudad"
                  placeholder="Ej: Quito"
                  value={form.ciudad}
                  onChange={handleChange}
                  className={inputClass('ciudad')}
                />
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 rounded-b-xl border-t border-border bg-muted/30 p-4">
            <button
              type="button"
              onClick={handleClose}
              disabled={mutation.isPending}
              className="inline-flex items-center justify-center rounded-md bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary/80 disabled:pointer-events-none disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-5 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Guardando…
                </>
              ) : esEdicion ? (
                'Guardar Cambios'
              ) : (
                'Guardar Cliente'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
