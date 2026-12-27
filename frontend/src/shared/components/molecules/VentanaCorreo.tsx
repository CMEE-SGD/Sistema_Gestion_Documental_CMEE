// Muestra el correo ya redactado para revisarlo y ajustarlo antes de enviarlo.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link2, Loader2, Mail, Paperclip, X } from 'lucide-react';

export interface VistaCorreo {
  para: string;
  asunto: string;
  mensaje: string;
  /** `id` solo en los certificados, que son los que se pueden renombrar. */
  adjuntos: { id: number | null; nombre: string }[];
  /** Texto del enlace que se agrega al enviar, si lleva uno. */
  enlace: string | null;
  /** Certificados de la orden que no entran, con el motivo. */
  omitidos: string[];
}

export interface TextoCorreo {
  asunto: string;
  mensaje: string;
  adjuntos?: { id: number; nombre: string }[];
}

/** El nombre sin la extensión, que no se puede cambiar. */
const partes = (nombre: string) => {
  const punto = nombre.lastIndexOf('.');
  return punto > 0 ? [nombre.slice(0, punto), nombre.slice(punto)] : [nombre, ''];
};

const labelCls = 'block text-xs font-semibold uppercase tracking-wide text-muted-foreground';
const campoCls =
  'mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60';

export default function VentanaCorreo({
  vista,
  onCerrar,
  onEnviar,
}: {
  vista: VistaCorreo;
  onCerrar: () => void;
  /** Devuelve el motivo si no se pudo enviar. */
  onEnviar: (texto: TextoCorreo) => Promise<string | null>;
}) {
  const [asunto, setAsunto] = useState(vista.asunto);
  const [mensaje, setMensaje] = useState(vista.mensaje);
  const renombrables = vista.adjuntos.filter((a) => a.id !== null);
  const [nombres, setNombres] = useState<Record<number, string>>(() =>
    Object.fromEntries(renombrables.map((a) => [a.id!, partes(a.nombre)[0]])),
  );
  const sinNombre = renombrables.some((a) => !nombres[a.id!].trim());
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setEnviando(true);
    setError(null);
    const motivo = await onEnviar({
      asunto,
      mensaje,
      adjuntos: renombrables.length
        ? renombrables.map((a) => ({ id: a.id!, nombre: nombres[a.id!] }))
        : undefined,
    });
    if (motivo) {
      setError(motivo);
      setEnviando(false);
    }
  };

  // Va al final del documento, pero React le pasa los clics y teclas a la fila o
  // ventana que tiene el botón: se detienen aquí.
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <form
        onSubmit={(e) => void enviar(e)}
        role="dialog"
        aria-label="Enviar por correo"
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-white text-left shadow-lg"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Mail className="h-4 w-4" /> Enviar por correo
          </h3>
          <button
            type="button"
            onClick={onCerrar}
            disabled={enviando}
            aria-label="Cerrar"
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 p-5">
          <div>
            <span className={labelCls}>Para</span>
            <p className="mt-1 break-all text-sm font-medium">{vista.para}</p>
          </div>
          <label className="block">
            <span className={labelCls}>Asunto</span>
            <input
              className={campoCls}
              value={asunto}
              maxLength={200}
              required
              disabled={enviando}
              onChange={(e) => setAsunto(e.target.value)}
            />
          </label>
          <label className="block">
            <span className={labelCls}>Mensaje</span>
            <textarea
              className={`${campoCls} resize-y`}
              rows={8}
              value={mensaje}
              maxLength={5000}
              required
              disabled={enviando}
              onChange={(e) => setMensaje(e.target.value)}
            />
          </label>
          {renombrables.length > 0 && (
            <p className={labelCls}>
              {renombrables.length > 1 ? `Nombres de los ${renombrables.length} archivos` : 'Nombre del archivo'}
            </p>
          )}
          <ul className="space-y-1 text-sm text-muted-foreground">
            {vista.adjuntos.map((a) => (
              <li key={a.id ?? a.nombre} className="flex items-center gap-2">
                <Paperclip className="h-4 w-4 shrink-0" />
                {a.id === null ? (
                  <span className="break-all">{a.nombre}</span>
                ) : (
                  <>
                    <input
                      aria-label={`Nombre del archivo ${a.nombre}`}
                      className={`${campoCls} !mt-0 text-foreground`}
                      value={nombres[a.id]}
                      maxLength={140}
                      required
                      disabled={enviando}
                      onChange={(e) => setNombres((n) => ({ ...n, [a.id!]: e.target.value }))}
                    />
                    <span className="shrink-0">{partes(a.nombre)[1]}</span>
                  </>
                )}
              </li>
            ))}
            {vista.enlace && (
              <li className="flex items-center gap-2">
                <Link2 className="h-4 w-4 shrink-0" />
                Debajo del mensaje va el enlace «{vista.enlace}».
              </li>
            )}
          </ul>
          {vista.omitidos.length > 0 && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p className="font-semibold">No entran en este envío:</p>
              <ul className="list-disc pl-5">
                {vista.omitidos.map((motivo, i) => (
                  <li key={i}>{motivo}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Los cambios valen solo para este envío. Al final se agrega el pie del Centro.
          </p>
          {error && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={onCerrar}
            disabled={enviando}
            className="rounded-md border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-60"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando || !asunto.trim() || !mensaje.trim() || sinNombre}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            Enviar
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
