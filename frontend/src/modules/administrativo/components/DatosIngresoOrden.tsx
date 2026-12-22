// Datos del formato AC1.2.F1-3 que se llenan al recibir los equipos: forma de
// ingreso, empresa y guía, tiempo estimado de entrega, y quién entrega (cliente)
// y quién recibe (CMEE). Se usan para imprimir la orden de trabajo y son
// opcionales. Lo comparten el alta y la edición de la orden.

import { validarCedula } from '../../../shared/utils/utils';

export interface DatosIngreso {
  forma_ingreso: '' | 'DIRECTO' | 'COURIER';
  ingreso_empresa: string;
  ingreso_guia: string;
  tiempo_entrega_estimado: string;
  firma_cliente_nombre: string;
  firma_cliente_ci: string;
  firma_cmee_nombre: string;
  firma_cmee_ci: string;
}

export const datosIngresoVacios = (): DatosIngreso => ({
  forma_ingreso: '',
  ingreso_empresa: '',
  ingreso_guia: '',
  tiempo_entrega_estimado: '',
  firma_cliente_nombre: '',
  firma_cliente_ci: '',
  firma_cmee_nombre: '',
  firma_cmee_ci: '',
});

/** Para enviar al servidor: vacío → null, así dejar un campo en blanco lo borra. */
export const datosIngresoPayload = (d: DatosIngreso) => ({
  forma_ingreso: d.forma_ingreso || null,
  ingreso_empresa: d.ingreso_empresa.trim() || null,
  ingreso_guia: d.ingreso_guia.trim() || null,
  tiempo_entrega_estimado: d.tiempo_entrega_estimado.trim() || null,
  firma_cliente_nombre: d.firma_cliente_nombre.trim() || null,
  firma_cliente_ci: d.firma_cliente_ci.trim() || null,
  firma_cmee_nombre: d.firma_cmee_nombre.trim() || null,
  firma_cmee_ci: d.firma_cmee_ci.trim() || null,
});

/** Misma regla que en personas: 10 dígitos deben ser una cédula válida. */
export const cedulaErronea = (ci: string) => /^\d{10}$/.test(ci.trim()) && !validarCedula(ci.trim());

const inputCls =
  'block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const labelCls = 'mb-1.5 block text-sm font-medium text-foreground';

export default function DatosIngresoOrden({
  valor,
  onChange,
}: {
  valor: DatosIngreso;
  onChange: (campo: keyof DatosIngreso, v: string) => void;
}) {
  const campo = (c: keyof DatosIngreso) => ({
    id: `ingreso-${c}`,
    name: c,
    value: valor[c],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange(c, e.target.value),
  });
  return (
    <div className="mt-4 space-y-4 rounded-md border border-border bg-muted/20 p-4">
      <p className="text-xs text-muted-foreground">
        Datos para la orden de trabajo impresa (formato AC1.2.F1-3). Son opcionales.
      </p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div>
          <label htmlFor="ingreso-forma_ingreso" className={labelCls}>Forma de ingreso</label>
          <select {...campo('forma_ingreso')} className={inputCls}>
            <option value="">— Sin indicar —</option>
            <option value="DIRECTO">Directo</option>
            <option value="COURIER">Courier</option>
          </select>
        </div>
        <div>
          <label htmlFor="ingreso-ingreso_empresa" className={labelCls}>Empresa (transporte)</label>
          <input type="text" placeholder="Ej: Servientrega" maxLength={150} {...campo('ingreso_empresa')} className={inputCls} />
        </div>
        <div>
          <label htmlFor="ingreso-ingreso_guia" className={labelCls}>Guía #</label>
          <input type="text" maxLength={100} {...campo('ingreso_guia')} className={inputCls} />
        </div>
        <div>
          <label htmlFor="ingreso-tiempo_entrega_estimado" className={labelCls}>Tiempo estimado de entrega</label>
          <input type="text" placeholder="Ej: 6 días laborables" maxLength={100} {...campo('tiempo_entrega_estimado')} className={inputCls} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div>
          <label htmlFor="ingreso-firma_cliente_nombre" className={labelCls}>Entrega (cliente): nombre</label>
          <input type="text" maxLength={150} {...campo('firma_cliente_nombre')} className={inputCls} />
        </div>
        <div>
          <label htmlFor="ingreso-firma_cliente_ci" className={labelCls}>Entrega (cliente): C.I.</label>
          <input type="text" maxLength={20} {...campo('firma_cliente_ci')} className={inputCls} />
          {cedulaErronea(valor.firma_cliente_ci) && <p className="mt-1 text-xs text-destructive">La cédula no es válida.</p>}
        </div>
        <div>
          <label htmlFor="ingreso-firma_cmee_nombre" className={labelCls}>Recibe (CMEE): nombre</label>
          <input type="text" placeholder="Vacío: quien registra la orden" maxLength={150} {...campo('firma_cmee_nombre')} className={inputCls} />
        </div>
        <div>
          <label htmlFor="ingreso-firma_cmee_ci" className={labelCls}>Recibe (CMEE): C.I.</label>
          <input type="text" maxLength={20} {...campo('firma_cmee_ci')} className={inputCls} />
          {cedulaErronea(valor.firma_cmee_ci) && <p className="mt-1 text-xs text-destructive">La cédula no es válida.</p>}
        </div>
      </div>
    </div>
  );
}

/** Selector "General / Específico" del requerimiento de calibración de un equipo. */
export function SelectTipoRequerimiento({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <select
      aria-label="Tipo de requerimiento"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="mb-1 block w-full rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
    >
      <option value="">Tipo: sin indicar</option>
      <option value="GENERAL">General</option>
      <option value="ESPECIFICO">Específico</option>
    </select>
  );
}
