// Envía un documento al correo registrado del cliente (RF-03) y muestra cuándo
// se envió por última vez.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Mail } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from './AlertModal';
import { useToast } from './Toast';

interface Envio {
  documento: string;
  destinatario: string;
  createdAt: string;
}

interface Props {
  documento: 'proforma' | 'orden' | 'certificado' | 'factura';
  id: number;
  etiqueta?: string;
  /** Solo el icono y sin historial, para las tablas. */
  compacto?: boolean;
  className?: string;
}

const HISTORIAL = {
  proforma: ['PROFORMA'],
  orden: ['ORDEN', 'FIRMA_ORDEN'],
  certificado: ['CERTIFICADO'],
  factura: ['FACTURA'],
};

const botonCls =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent disabled:opacity-60';

export default function BotonEnviarCorreo({ documento, id, etiqueta = 'Enviar por correo', compacto, className }: Props) {
  const { alert, confirm } = useAlert();
  const { toast } = useToast();
  const cache = useQueryClient();
  const [enviando, setEnviando] = useState(false);

  const { data: ultimo } = useQuery({
    enabled: !compacto,
    queryKey: ['envios-correo', documento, id],
    queryFn: async () => {
      const listas = await Promise.all(
        HISTORIAL[documento].map((t) => api.get<Envio[]>(`/correo/historial/${t}/${id}`, { validateStatus: () => true })),
      );
      return (
        listas
          .flatMap((r) => (r.status === 200 ? r.data : []))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
      );
    },
  });

  const enviar = async () => {
    const acepta = await confirm({
      title: 'Enviar por correo',
      message: 'Se enviará al correo registrado del cliente. ¿Continuar?',
    });
    if (!acepta) return;
    setEnviando(true);
    try {
      // Sin redirigir a /403: se avisa aquí mismo.
      const res = await api.post<Envio & { message?: string }>(`/correo/${documento}/${id}`, {}, { validateStatus: () => true });
      if (res.status >= 400) {
        await alert({ message: res.data?.message || 'No se pudo enviar el correo.' });
        return;
      }
      toast({ message: `Enviado a ${res.data.destinatario}.` });
      await cache.invalidateQueries({ queryKey: ['envios-correo', documento, id] });
    } catch {
      await alert({ message: 'No se pudo enviar el correo. Revise su conexión.' });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className ?? ''}`}>
      <button
        type="button"
        className={compacto ? `${botonCls} !px-2 !py-1.5` : botonCls}
        disabled={enviando}
        title="Enviar al correo del cliente"
        aria-label={etiqueta}
        onClick={(e) => {
          e.stopPropagation();
          void enviar();
        }}
      >
        {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
        {!compacto && etiqueta}
      </button>
      {ultimo && (
        <span className="text-xs text-muted-foreground">
          Último envío: {new Date(ultimo.createdAt).toLocaleString('sv-SE').slice(0, 16)} a {ultimo.destinatario}
        </span>
      )}
    </span>
  );
}
