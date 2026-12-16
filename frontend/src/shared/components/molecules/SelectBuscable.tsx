import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface OpcionBuscable {
  value: string;
  label: string;
  /** Se muestra pero no se puede elegir. */
  disabled?: boolean;
}

const normalizar = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

interface Props {
  options: OpcionBuscable[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  id?: string;
  disabled?: boolean;
  /** Texto de la entrada que deja el campo vacío (solo si no es obligatorio). */
  textoVacio?: string;
  /**
   * Admite escribir un valor que no está en la lista (p. ej. personal externo).
   * En este modo `value` es el texto mismo, así que las opciones deben usar
   * como `value` el texto a guardar.
   */
  permitirTextoLibre?: boolean;
}

/**
 * Lista desplegable que se filtra mientras se escribe (sin distinguir tildes
 * ni mayúsculas). Se muestra fuera del contenedor para que no la recorten los
 * paneles con `overflow-hidden`.
 */
export function SelectBuscable({
  options,
  value,
  onChange,
  placeholder = 'Seleccione…',
  className = '',
  required,
  id,
  disabled,
  textoVacio = 'Sin selección',
  permitirTextoLibre = false,
}: Props) {
  const idLista = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [consulta, setConsulta] = useState('');
  const [activo, setActivo] = useState(0);
  const [caja, setCaja] = useState({ top: 0, left: 0, width: 0 });

  const elegido = options.find((o) => o.value === value);
  const visibles = useMemo(() => {
    const q = normalizar(consulta.trim());
    return q ? options.filter((o) => normalizar(o.label).includes(q)) : options;
  }, [options, consulta]);
  // Con campo no obligatorio se ofrece una entrada para vaciarlo (con texto
  // libre basta con borrarlo).
  const conVacio = !permitirTextoLibre && !required && !consulta.trim();
  // Con texto libre no se preselecciona nada: Enter conserva lo escrito.
  const inicial = permitirTextoLibre ? -1 : 0;
  const total = visibles.length + (conVacio ? 1 : 0);

  const medir = () => {
    const r = entrada.current?.getBoundingClientRect();
    if (r) setCaja({ top: r.bottom + 2, left: r.left, width: r.width });
  };

  useEffect(() => {
    if (!abierto) return;
    medir();
    window.addEventListener('scroll', medir, true);
    window.addEventListener('resize', medir);
    return () => {
      window.removeEventListener('scroll', medir, true);
      window.removeEventListener('resize', medir);
    };
  }, [abierto]);

  const cerrar = () => {
    setAbierto(false);
    setConsulta('');
  };
  const elegir = (v: string) => {
    onChange(v);
    cerrar();
  };
  const alTeclear = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAbierto(true);
      setActivo((a) => Math.min(a + 1, total - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActivo((a) => Math.max(a - 1, inicial));
    } else if (e.key === 'Enter' && abierto) {
      e.preventDefault(); // no envía el formulario
      if (total === 0 || activo < 0) return cerrar();
      const i = conVacio ? activo - 1 : activo;
      if (i >= 0 && visibles[i]?.disabled) return;
      elegir(i < 0 ? '' : visibles[i]?.value ?? value);
    } else if (e.key === 'Escape' && abierto) {
      e.stopPropagation();
      cerrar();
    }
  };

  return (
    <>
      <input
        ref={entrada}
        id={id}
        disabled={disabled}
        type="text"
        role="combobox"
        aria-expanded={abierto}
        aria-controls={idLista}
        autoComplete="off"
        // Obligatorio hasta que haya una persona elegida: al cerrar, el texto
        // vuelve a mostrar la elegida o queda vacío.
        required={required && !value.trim()}
        value={permitirTextoLibre ? value : abierto ? consulta : elegido?.label ?? ''}
        placeholder={placeholder}
        className={className}
        onFocus={() => {
          setAbierto(true);
          setActivo(inicial);
        }}
        onChange={(e) => {
          setConsulta(e.target.value);
          if (permitirTextoLibre) onChange(e.target.value);
          setAbierto(true);
          setActivo(inicial);
        }}
        onBlur={cerrar}
        onKeyDown={alTeclear}
      />
      {abierto &&
        createPortal(
          <ul
            id={idLista}
            role="listbox"
            style={{ position: 'fixed', top: caja.top, left: caja.left, width: caja.width }}
            className="z-[100] max-h-56 overflow-auto rounded-md border border-gray-300 bg-white py-1 text-sm shadow-lg"
          >
            {conVacio && (
              <li
                role="option"
                aria-selected={!value}
                // mouseDown (no click): se resuelve antes de que el campo pierda el foco.
                onMouseDown={(e) => {
                  e.preventDefault();
                  elegir('');
                }}
                onMouseEnter={() => setActivo(0)}
                className={`cursor-pointer px-3 py-1.5 italic text-gray-400 ${activo === 0 ? 'bg-blue-50' : ''}`}
              >
                {textoVacio}
              </li>
            )}
            {visibles.map((o, i) => {
              const pos = i + (conVacio ? 1 : 0);
              return (
                <li
                  key={`${o.value}-${i}`}
                  role="option"
                  aria-selected={o.value === value}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (!o.disabled) elegir(o.value);
                  }}
                  onMouseEnter={() => setActivo(pos)}
                  className={`px-3 py-1.5 ${o.disabled ? 'cursor-not-allowed text-gray-400' : 'cursor-pointer'} ${pos === activo && !o.disabled ? 'bg-blue-50' : ''} ${o.value === value ? 'font-semibold' : ''}`}
                >
                  {o.label}
                </li>
              );
            })}
            {total === 0 && (
              <li className="px-3 py-1.5 text-gray-400">
                {permitirTextoLibre ? 'No está en la lista: se usará el nombre escrito' : 'Sin coincidencias'}
              </li>
            )}
          </ul>,
          document.body,
        )}
    </>
  );
}
