// Recuadro para elegir un archivo, con un clic o arrastrándolo encima. El input
// nativo queda oculto a la vista (no al teclado) y el recuadro muestra el nombre
// de lo elegido.
import { useState } from 'react';
import { FileCheck2, Upload } from 'lucide-react';
import { cn } from '../../utils/utils';

interface Props {
  archivo: File | null;
  onChange: (archivo: File | null) => void;
  accept: string;
  /** Lo que se lee mientras no hay archivo. */
  texto: string;
  className?: string;
  disabled?: boolean;
  /** Para formularios que validan antes de enviar. */
  required?: boolean;
}

/** Al arrastrar, el navegador no aplica `accept`: se comprueba aquí. */
function admitido(archivo: File, accept: string) {
  return accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .some((t) => (t.startsWith('.') ? archivo.name.toLowerCase().endsWith(t) : archivo.type === t));
}

export default function SelectorArchivo({
  archivo,
  onChange,
  accept,
  texto,
  className,
  disabled,
  required,
}: Props) {
  const [encima, setEncima] = useState(false);
  const [rechazado, setRechazado] = useState(false);
  const extensiones = accept.split(',').filter((t) => t.startsWith('.')).join(', ');

  const soltar = (e: React.DragEvent) => {
    e.preventDefault();
    setEncima(false);
    const soltado = e.dataTransfer.files[0];
    if (!soltado || disabled) return;
    const sirve = admitido(soltado, accept);
    setRechazado(!sirve);
    if (sirve) onChange(soltado);
  };

  return (
    <div className={cn('min-w-0', className)}>
      <label
        title={archivo?.name}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setEncima(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false);
        }}
        onDrop={soltar}
        className={cn(
          'flex h-full min-w-0 cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-dashed border-primary/40 bg-primary/5 px-3 py-2 text-sm font-medium text-primary transition-colors hover:border-primary hover:bg-primary/10 focus-within:ring-2 focus-within:ring-ring',
          archivo && 'border-solid border-emerald-500 bg-emerald-50 text-emerald-800 hover:border-emerald-600 hover:bg-emerald-50',
          encima && 'border-primary bg-primary/15',
          disabled && 'pointer-events-none opacity-60',
        )}
      >
        {archivo && !encima ? (
          <FileCheck2 className="h-4 w-4 shrink-0 text-emerald-600" />
        ) : (
          <Upload className="h-4 w-4 shrink-0" />
        )}
        <span className="truncate">
          {encima ? (
            'Suelte el archivo aquí'
          ) : archivo ? (
            archivo.name
          ) : (
            <>
              {texto} <span className="font-normal opacity-70">o arrástrelo aquí</span>
            </>
          )}
        </span>
        <input
          type="file"
          accept={accept}
          aria-label={texto}
          className="sr-only"
          disabled={disabled}
          // El archivo pudo llegar arrastrado: el input puede estar vacío.
          required={required && !archivo}
          // Así vuelve a avisar aunque se elija el mismo de antes.
          onClick={(e) => {
            e.currentTarget.value = '';
          }}
          onChange={(e) => {
            setRechazado(false);
            onChange(e.target.files?.[0] ?? null);
          }}
        />
      </label>
      {rechazado && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          Ese archivo no sirve aquí. Debe ser {extensiones}.
        </p>
      )}
    </div>
  );
}
