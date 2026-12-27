// Envía un documento al correo registrado del cliente (RF-03) y muestra cuándo
// se envió por última vez.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Mail } from 'lucide-react';
import api from '../../../core/api/axios';
import { useAlert } from './AlertModal';
import { useToast } from './Toast';
import VentanaCorreo, { type TextoCorreo, type VistaCorreo } from './VentanaCorreo';

interface Envio {
  documento: string;
  destinatario: string;
  createdAt: string;
}

interface Props {
  /** En `certificados` (todos los de una orden) el id es el de la orden. */
  documento: 'proforma' | 'orden' | 'certificado' | 'certificados' | 'factura';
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
  // Cada certificado queda en su propio historial.
  certificados: [],
  factura: ['FACTURA'],
};

const botonCls =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent disabled:opacity-60';

export default function BotonEnviarCorreo({ documento, id, etiqueta = 'Enviar por correo', compacto, className }: Props) {
  const { alert } = useAlert();
  const { toast } = useToast();
  const cache = useQueryClient();
  const [cargando, setCargando] = useState(false);
  const [vista, setVista] = useState<VistaCorreo | null>(null);

  const { data: ultimo } = useQuery({
    enabled: !compacto && HISTORIAL[documento].length > 0,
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

  // Primero se muestra el correo redactado; se envía desde esa ventana.
  const revisar = async () => {
    setCargando(true);
    try {
      // Sin redirigir a /403: se avisa aquí mismo.
      const res = await api.get<VistaCorreo & { message?: string }>(`/correo/${documento}/${id}/vista`, {
        validateStatus: () => true,
      });
      if (res.status >= 400) {
        await alert({ message: res.data?.message || 'No se pudo preparar el correo.' });
        return;
      }
      setVista(res.data);
    } catch {
      await alert({ message: 'No se pudo preparar el correo. Revise su conexión.' });
    } finally {
      setCargando(false);
    }
  };

  const enviar = async (texto: TextoCorreo) => {
    try {
      const res = await api.post<Envio & { message?: string | string[] }>(`/correo/${documento}/${id}`, texto, {
        validateStatus: () => true,
      });
      if (res.status >= 400) {
        return [res.data?.message ?? 'No se pudo enviar el correo.'].flat().join(' ');
      }
      setVista(null);
      toast({ message: `Enviado a ${res.data.destinatario}.` });
      await cache.invalidateQueries({ queryKey: ['envios-correo', documento, id] });
      return null;
    } catch {
      return 'No se pudo enviar el correo. Revise su conexión.';
    }
  };

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className ?? ''}`}>
      <button
        type="button"
        className={compacto ? `${botonCls} !px-2 !py-1.5` : botonCls}
        disabled={cargando}
        title="Enviar al correo del cliente"
        aria-label={etiqueta}
        onClick={(e) => {
          e.stopPropagation();
          void revisar();
        }}
      >
        {cargando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
        {!compacto && etiqueta}
      </button>
      {ultimo && (
        <span className="text-xs text-muted-foreground">
          Último envío: {new Date(ultimo.createdAt).toLocaleString('sv-SE').slice(0, 16)} a {ultimo.destinatario}
        </span>
      )}
      {vista && <VentanaCorreo vista={vista} onCerrar={() => setVista(null)} onEnviar={enviar} />}
    </span>
  );
}
